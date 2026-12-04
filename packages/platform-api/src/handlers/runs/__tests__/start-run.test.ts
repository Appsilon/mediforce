import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  InMemoryAuditRepository,
  InMemoryProcessInstanceRepository,
  InMemoryProcessRepository,
  buildProcessInstance,
  buildWorkflowDefinition,
  resetFactorySequence,
} from '@mediforce/platform-core/testing';
import { startRun } from '../start-run';
import { ForbiddenError, HandlerError, NotFoundError } from '../../../errors';
import {
  createTestScope,
  tokenCaller,
  userCaller,
} from '../../../repositories/__tests__/create-test-scope';
import { stubUserDirectory } from '../../../testing/stub-user-directory';
import { noopRunKicker } from '../../../runtime/run-kicker';

/**
 * Handler-level tests for `startRun`. The manual trigger is stubbed; engine
 * mechanics (instance creation + `instance.created`/`instance.started`
 * emission) live in `workflow-engine`'s manual-trigger tests. This file
 * covers the handler-resident bridge: WD lookup, payload validation,
 * workspace gating, post-fire entity echo, and run kick.
 */

describe('startRun handler', () => {
  let processRepo: InMemoryProcessRepository;
  let instanceRepo: InMemoryProcessInstanceRepository;
  let auditRepo: InMemoryAuditRepository;

  beforeEach(() => {
    resetFactorySequence();
    processRepo = new InMemoryProcessRepository();
    instanceRepo = new InMemoryProcessInstanceRepository();
    auditRepo = new InMemoryAuditRepository(instanceRepo);
  });

  it('fires the manual trigger and returns the created run, then kicks the runner', async () => {
    await processRepo.saveWorkflowDefinition(
      buildWorkflowDefinition({
        name: 'intake',
        namespace: 'team-alpha',
        version: 1,
      }),
    );
    await instanceRepo.create(
      buildProcessInstance({ id: 'inst-new', namespace: 'team-alpha' }),
    );

    const fireWorkflow = vi.fn().mockResolvedValue({
      instanceId: 'inst-new',
      status: 'created' as const,
    });
    const kicker = noopRunKicker();
    const scope = createTestScope({
      processRepo,
      instanceRepo,
      auditRepo,
      runKicker: kicker,
      caller: userCaller('u-1', ['team-alpha']),
    });
    Object.assign(scope.system, { manualTrigger: { fireWorkflow } });

    const result = await startRun(
      {
        namespace: 'team-alpha',
        definitionName: 'intake',
        triggerName: 'manual',
        triggeredBy: 'u-1',
      },
      scope,
    );

    expect(result.run.id).toBe('inst-new');
    expect(fireWorkflow).toHaveBeenCalledWith(
      expect.objectContaining({
        namespace: 'team-alpha',
        definitionName: 'intake',
        definitionVersion: 1,
        triggerName: 'manual',
        triggeredBy: 'u-1',
      }),
    );
    expect(fireWorkflow.mock.calls[0]?.[0]).not.toHaveProperty('tokenId');
    expect(kicker.kicks).toEqual([
      { instanceId: 'inst-new', triggeredBy: 'u-1' },
    ]);
  });

  it('records the token’s user as triggeredBy when a personal access token starts the run', async () => {
    await processRepo.saveWorkflowDefinition(
      buildWorkflowDefinition({ name: 'intake', namespace: 'team-alpha', version: 1 }),
    );
    await instanceRepo.create(buildProcessInstance({ id: 'inst-new', namespace: 'team-alpha' }));
    const fireWorkflow = vi.fn().mockResolvedValue({ instanceId: 'inst-new', status: 'created' as const });
    const kicker = noopRunKicker();
    const scope = createTestScope({
      processRepo,
      instanceRepo,
      auditRepo,
      runKicker: kicker,
      caller: tokenCaller('u-1', ['team-alpha'], 'tok-1'),
    });
    Object.assign(scope.system, { manualTrigger: { fireWorkflow } });

    await startRun(
      { namespace: 'team-alpha', definitionName: 'intake', triggerName: 'manual', triggeredBy: 'mediforce-cli' },
      scope,
    );

    expect(fireWorkflow).toHaveBeenCalledWith(expect.objectContaining({ triggeredBy: 'u-1', tokenId: 'tok-1' }));
    expect(kicker.kicks).toEqual([{ instanceId: 'inst-new', triggeredBy: 'u-1' }]);
  });

  it('fires with a declared default for an optional field the caller omitted', async () => {
    // The `default` belongs to the contract, not to the Start Run form: an API
    // start that omits the field must land on the same value the prefilled form
    // would have sent (ADR-0012).
    await processRepo.saveWorkflowDefinition(
      buildWorkflowDefinition({
        name: 'defaulted',
        namespace: 'team-alpha',
        version: 1,
        triggerInput: [
          { name: 'studyId', type: 'string', required: true },
          { name: 'region', type: 'string', required: false, default: 'global' },
        ],
      }),
    );
    await instanceRepo.create(
      buildProcessInstance({ id: 'inst-defaulted', namespace: 'team-alpha' }),
    );

    const fireWorkflow = vi.fn().mockResolvedValue({
      instanceId: 'inst-defaulted',
      status: 'created' as const,
    });
    const scope = createTestScope({
      processRepo,
      instanceRepo,
      auditRepo,
      caller: userCaller('u-1', ['team-alpha']),
    });
    Object.assign(scope.system, { manualTrigger: { fireWorkflow } });

    await startRun(
      {
        namespace: 'team-alpha',
        definitionName: 'defaulted',
        triggerName: 'manual',
        triggeredBy: 'u-1',
        payload: { studyId: 'S-1' },
      },
      scope,
    );

    expect(fireWorkflow).toHaveBeenCalledWith(
      expect.objectContaining({ payload: { studyId: 'S-1', region: 'global' } }),
    );
  });

  // An unpinned start resolves through the same shared policy as the cron
  // heartbeat and spawn (ADR-0011), so a manual firing and a cron firing of the
  // same workflow land on the same version — and therefore on the same
  // `triggerInput` contract (ADR-0012). The old `getLatestVersion` read was
  // archived-inclusive.
  describe('version resolution', () => {
    async function saveFlow(version: number, extra: Record<string, unknown> = {}): Promise<void> {
      await processRepo.saveWorkflowDefinition(
        buildWorkflowDefinition({ name: 'flow', namespace: 'team-alpha', version, ...extra }),
      );
    }

    function scopeWithTrigger(fireWorkflow: ReturnType<typeof vi.fn>) {
      const scope = createTestScope({
        processRepo,
        instanceRepo,
        auditRepo,
        caller: userCaller('u-1', ['team-alpha']),
      });
      Object.assign(scope.system, { manualTrigger: { fireWorkflow } });
      return scope;
    }

    it('skips an archived head and starts the newest live version', async () => {
      await saveFlow(1);
      await saveFlow(2, { archived: true });
      await instanceRepo.create(buildProcessInstance({ id: 'inst-live', namespace: 'team-alpha' }));
      const fireWorkflow = vi
        .fn()
        .mockResolvedValue({ instanceId: 'inst-live', status: 'created' as const });

      await startRun(
        {
          namespace: 'team-alpha',
          definitionName: 'flow',
          triggerName: 'manual',
          triggeredBy: 'u-1',
        },
        scopeWithTrigger(fireWorkflow),
      );

      expect(fireWorkflow).toHaveBeenCalledWith(
        expect.objectContaining({ definitionVersion: 1 }),
      );
    });

    it('throws NotFoundError when every version is archived', async () => {
      await saveFlow(1, { archived: true });
      const fireWorkflow = vi.fn();

      await expect(
        startRun(
          {
            namespace: 'team-alpha',
            definitionName: 'flow',
            triggerName: 'manual',
            triggeredBy: 'u-1',
          },
          scopeWithTrigger(fireWorkflow),
        ),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect(fireWorkflow).not.toHaveBeenCalled();
    });

    it('still starts an explicitly pinned archived version', async () => {
      // Pinning a version is a deliberate act — resolution is what the pin
      // replaces, so an archived pin keeps working exactly as before.
      await saveFlow(1);
      await saveFlow(2, { archived: true });
      await instanceRepo.create(
        buildProcessInstance({ id: 'inst-pinned', namespace: 'team-alpha' }),
      );
      const fireWorkflow = vi
        .fn()
        .mockResolvedValue({ instanceId: 'inst-pinned', status: 'created' as const });

      await startRun(
        {
          namespace: 'team-alpha',
          definitionName: 'flow',
          definitionVersion: 2,
          triggerName: 'manual',
          triggeredBy: 'u-1',
        },
        scopeWithTrigger(fireWorkflow),
      );

      expect(fireWorkflow).toHaveBeenCalledWith(
        expect.objectContaining({ definitionVersion: 2 }),
      );
    });
  });

  it('throws NotFoundError when the definition name is unknown', async () => {
    const fireWorkflow = vi.fn();
    const scope = createTestScope({
      processRepo,
      instanceRepo,
      auditRepo,
      caller: userCaller('u-1', ['team-alpha']),
    });
    Object.assign(scope.system, { manualTrigger: { fireWorkflow } });

    await expect(
      startRun(
        {
          namespace: 'team-alpha',
          definitionName: 'does-not-exist',
          triggerName: 'manual',
          triggeredBy: 'u-1',
        },
        scope,
      ),
    ).rejects.toBeInstanceOf(NotFoundError);

    expect(fireWorkflow).not.toHaveBeenCalled();
  });

  it('rejects payload missing a required triggerInput field as validation HandlerError (400)', async () => {
    await processRepo.saveWorkflowDefinition(
      buildWorkflowDefinition({
        name: 'with-input',
        namespace: 'team-alpha',
        version: 1,
        triggerInput: [{ name: 'x', type: 'string', required: true }],
      }),
    );

    const fireWorkflow = vi.fn();
    const scope = createTestScope({
      processRepo,
      instanceRepo,
      auditRepo,
      caller: userCaller('u-1', ['team-alpha']),
    });
    Object.assign(scope.system, { manualTrigger: { fireWorkflow } });

    const err = await startRun(
      {
        namespace: 'team-alpha',
        definitionName: 'with-input',
        triggerName: 'manual',
        triggeredBy: 'u-1',
        payload: {},
      },
      scope,
    ).catch((e) => e);

    expect(err).toBeInstanceOf(HandlerError);
    expect((err as HandlerError).code).toBe('validation');
    expect(fireWorkflow).not.toHaveBeenCalled();
  });

  it('rejects a non-empty payload when the WD declares no triggerInput', async () => {
    // The contract is total (ADR-0012): an empty/absent triggerInput means the
    // workflow takes no input, so validation runs unconditionally. The old
    // `triggerInput.length > 0` guard let this through, which is what allowed
    // each trigger to invent its own payload shape.
    await processRepo.saveWorkflowDefinition(
      buildWorkflowDefinition({ name: 'no-input', namespace: 'team-alpha', version: 1 }),
    );

    const fireWorkflow = vi.fn();
    const scope = createTestScope({
      processRepo,
      instanceRepo,
      auditRepo,
      caller: userCaller('u-1', ['team-alpha']),
    });
    Object.assign(scope.system, { manualTrigger: { fireWorkflow } });

    const err = await startRun(
      {
        namespace: 'team-alpha',
        definitionName: 'no-input',
        triggerName: 'manual',
        triggeredBy: 'u-1',
        payload: { stray: 'field' },
      },
      scope,
    ).catch((e) => e);

    expect(err).toBeInstanceOf(HandlerError);
    expect((err as HandlerError).code).toBe('validation');
    expect((err as HandlerError).details).toMatchObject([{ field: 'stray' }]);
    expect(fireWorkflow).not.toHaveBeenCalled();
  });

  it('hides a private foreign-namespace WD from a non-member caller (anti-enum 404)', async () => {
    // The authorized WD wrapper returns null for a private WD outside the
    // caller's namespaces. The handler maps that null to NotFoundError, so
    // the user-visible outcome is 404 (not 403) — consistent with ADR-0005
    // §3 anti-enum.
    await processRepo.saveWorkflowDefinition(
      buildWorkflowDefinition({
        name: 'private-intake',
        namespace: 'team-beta',
        version: 1,
        visibility: 'private',
      }),
    );

    const fireWorkflow = vi.fn();
    const scope = createTestScope({
      processRepo,
      instanceRepo,
      auditRepo,
      caller: userCaller('u-1', ['team-alpha']), // not a member of team-beta
    });
    Object.assign(scope.system, { manualTrigger: { fireWorkflow } });

    await expect(
      startRun(
        {
          namespace: 'team-beta',
          definitionName: 'private-intake',
          triggerName: 'manual',
          triggeredBy: 'u-1',
        },
        scope,
      ),
    ).rejects.toBeInstanceOf(NotFoundError);

    expect(fireWorkflow).not.toHaveBeenCalled();
  });

  it('forbids a non-member from starting a public foreign-namespace workflow', async () => {
    await processRepo.saveWorkflowDefinition(
      buildWorkflowDefinition({
        name: 'public-intake',
        namespace: 'team-beta',
        version: 1,
        visibility: 'public',
      }),
    );

    const fireWorkflow = vi.fn();
    const scope = createTestScope({
      processRepo,
      instanceRepo,
      auditRepo,
      caller: userCaller('u-1', ['team-alpha']),
    });
    Object.assign(scope.system, { manualTrigger: { fireWorkflow } });

    await expect(
      startRun(
        {
          namespace: 'team-beta',
          definitionName: 'public-intake',
          triggerName: 'manual',
          triggeredBy: 'u-1',
        },
        scope,
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);

    expect(fireWorkflow).not.toHaveBeenCalled();
  });

  /**
   * ADR-0019's `run` verb (#1253). The workflow's role list is the first
   * permission `POST /api/processes` has ever had, so the case that matters
   * most is the one where nothing is configured: every existing workflow must
   * keep starting for every member, or this ships as a deployment-wide outage.
   */
  describe('the run gate', () => {
    async function scopeFor(
      processRoles: readonly string[],
      fireWorkflow: ReturnType<typeof vi.fn>,
    ) {
      await processRepo.saveWorkflowDefinition(
        buildWorkflowDefinition({ name: 'gated', namespace: 'team-alpha', version: 1 }),
      );
      await instanceRepo.create(buildProcessInstance({ id: 'inst-gated', namespace: 'team-alpha' }));
      const scope = createTestScope({
        processRepo,
        instanceRepo,
        auditRepo,
        caller: userCaller(
          'u-1',
          ['team-alpha'],
          undefined,
          new Map([['team-alpha', new Set(processRoles)]]),
        ),
        userDirectory: stubUserDirectory(),
      });
      Object.assign(scope.system, { manualTrigger: { fireWorkflow } });
      return scope;
    }

    const start = (scope: ReturnType<typeof createTestScope>) =>
      startRun(
        {
          namespace: 'team-alpha',
          definitionName: 'gated',
          triggerName: 'manual',
          triggeredBy: 'u-1',
        },
        scope,
      );

    it('refuses a member who holds none of the workflow\'s run roles', async () => {
      const fireWorkflow = vi.fn();
      const scope = await scopeFor([], fireWorkflow);
      await processRepo.setWorkflowAccess('team-alpha', 'gated', { run: ['reviewer'], edit: [] });

      await expect(start(scope)).rejects.toBeInstanceOf(ForbiddenError);
      expect(fireWorkflow).not.toHaveBeenCalled();
    });

    it('admits a holder of one of them', async () => {
      const fireWorkflow = vi
        .fn()
        .mockResolvedValue({ instanceId: 'inst-gated', status: 'created' as const });
      const scope = await scopeFor(['reviewer'], fireWorkflow);
      await processRepo.setWorkflowAccess('team-alpha', 'gated', {
        run: ['approver', 'reviewer'],
        edit: [],
      });

      await expect(start(scope)).resolves.toMatchObject({ run: { id: 'inst-gated' } });
    });

    it('leaves a workflow with no access rows startable by any member', async () => {
      const fireWorkflow = vi
        .fn()
        .mockResolvedValue({ instanceId: 'inst-gated', status: 'created' as const });
      const scope = await scopeFor([], fireWorkflow);

      await expect(start(scope)).resolves.toMatchObject({ run: { id: 'inst-gated' } });
    });

    it('does not gate on the edit list', async () => {
      const fireWorkflow = vi
        .fn()
        .mockResolvedValue({ instanceId: 'inst-gated', status: 'created' as const });
      const scope = await scopeFor([], fireWorkflow);
      await processRepo.setWorkflowAccess('team-alpha', 'gated', { run: [], edit: ['approver'] });

      await expect(start(scope)).resolves.toMatchObject({ run: { id: 'inst-gated' } });
    });

    it('bypasses the system actor, so cron and webhook firings are unaffected', async () => {
      const fireWorkflow = vi
        .fn()
        .mockResolvedValue({ instanceId: 'inst-gated', status: 'created' as const });
      await processRepo.saveWorkflowDefinition(
        buildWorkflowDefinition({ name: 'gated', namespace: 'team-alpha', version: 1 }),
      );
      await instanceRepo.create(buildProcessInstance({ id: 'inst-gated', namespace: 'team-alpha' }));
      await processRepo.setWorkflowAccess('team-alpha', 'gated', { run: ['reviewer'], edit: [] });
      const scope = createTestScope({ processRepo, instanceRepo, auditRepo });
      Object.assign(scope.system, { manualTrigger: { fireWorkflow } });

      await expect(start(scope)).resolves.toMatchObject({ run: { id: 'inst-gated' } });
    });
  });
});
