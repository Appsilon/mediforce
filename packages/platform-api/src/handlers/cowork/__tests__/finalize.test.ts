import { describe, it, expect, beforeEach } from 'vitest';
import {
  InMemoryAuditRepository,
  InMemoryCoworkSessionRepository,
  InMemoryProcessInstanceRepository,
  InMemoryProcessRepository,
  buildCoworkSession,
  buildProcessInstance,
  buildWorkflowDefinition,
  resetFactorySequence,
} from '@mediforce/platform-core/testing';
import type { ProcessInstance } from '@mediforce/platform-core';
import type { StepActor } from '@mediforce/workflow-engine';
import { finalizeCoworkSession } from '../finalize';
import { ForbiddenError, NotFoundError, PreconditionFailedError } from '../../../errors';
import {
  createTestScope,
  tokenCaller,
  userCaller,
} from '../../../repositories/__tests__/create-test-scope';
import { noopRunKicker } from '../../../runtime/run-kicker';

interface AdvanceStepCall {
  readonly instanceId: string;
  readonly stepOutput: Record<string, unknown>;
  readonly actor: StepActor;
}

function makeEngineStub(opts: {
  instanceRepo: InMemoryProcessInstanceRepository;
  resultStepId: string;
}) {
  const calls: AdvanceStepCall[] = [];
  return {
    calls,
    async advanceStep(
      instanceId: string,
      stepOutput: Record<string, unknown>,
      actor: StepActor,
    ): Promise<ProcessInstance> {
      calls.push({ instanceId, stepOutput, actor });
      const inst = await opts.instanceRepo.getById(instanceId);
      if (!inst) throw new Error('instance disappeared');
      const next: ProcessInstance = { ...inst, currentStepId: opts.resultStepId };
      await opts.instanceRepo.update(instanceId, { currentStepId: opts.resultStepId });
      return next;
    },
  };
}

describe('finalizeCoworkSession handler', () => {
  let instanceRepo: InMemoryProcessInstanceRepository;
  let coworkSessionRepo: InMemoryCoworkSessionRepository;
  let auditRepo: InMemoryAuditRepository;
  let processRepo: InMemoryProcessRepository;

  beforeEach(async () => {
    resetFactorySequence();
    instanceRepo = new InMemoryProcessInstanceRepository();
    coworkSessionRepo = new InMemoryCoworkSessionRepository(instanceRepo);
    auditRepo = new InMemoryAuditRepository(instanceRepo);
    processRepo = new InMemoryProcessRepository();
    // The runs below pin `supply-chain-review` v1 or v3; neither restricts
    // its cowork step, so the role gate stays open for them.
    for (const version of [1, 3]) {
      await processRepo.saveWorkflowDefinition(
        buildWorkflowDefinition({
          name: 'supply-chain-review',
          version,
          namespace: 'team-alpha',
        }),
      );
    }
  });

  it('finalizes the session, emits audit, resumes the instance, advances, and kicks', async () => {
    await instanceRepo.create(
      buildProcessInstance({
        id: 'inst-a',
        namespace: 'team-alpha',
        status: 'paused',
        pauseReason: 'awaiting-cowork',
        definitionVersion: '3',
      }),
    );
    await coworkSessionRepo.create(
      buildCoworkSession({
        id: 'sess-1',
        processInstanceId: 'inst-a',
        stepId: 'draft',
        status: 'active',
      }),
    );

    const kicker = noopRunKicker();
    const scope = createTestScope({
      instanceRepo,
      coworkSessionRepo,
      auditRepo,
      processRepo,
      runKicker: kicker,
      caller: userCaller('u-1', ['team-alpha']),
    });
    const engine = makeEngineStub({ instanceRepo, resultStepId: 'review' });
    Object.assign(scope.system, { engine });

    const artifact = { title: 'Plan A', items: [1, 2, 3] };
    const result = await finalizeCoworkSession(
      { sessionId: 'sess-1', artifact },
      scope,
    );

    expect(result).toEqual({
      sessionId: 'sess-1',
      resolvedStepId: 'draft',
      processInstanceId: 'inst-a',
      nextStepId: 'review',
      status: 'running',
    });

    const finalSession = await coworkSessionRepo.getById('sess-1');
    expect(finalSession?.status).toBe('finalized');
    expect(finalSession?.artifact).toEqual(artifact);

    const updatedInstance = await instanceRepo.getById('inst-a');
    expect(updatedInstance?.status).toBe('running');
    expect(updatedInstance?.pauseReason).toBeNull();

    expect(engine.calls).toEqual([
      { instanceId: 'inst-a', stepOutput: artifact, actor: { id: 'u-1', role: 'human' } },
    ]);

    expect(kicker.kicks).toEqual([
      { instanceId: 'inst-a', triggeredBy: 'u-1' },
    ]);

    const events = await auditRepo.getByProcess('inst-a');
    expect(events).toHaveLength(1);
    const event = events[0]!;
    expect(event.action).toBe('cowork.session.finalized');
    expect(event.actorId).toBe('u-1');
    expect(event.entityType).toBe('coworkSession');
    expect(event.entityId).toBe('sess-1');
    expect(event.processInstanceId).toBe('inst-a');
    expect(event.outputSnapshot).toEqual({ artifactKeys: ['title', 'items'] });
  });

  it('hands the engine the token a finalize came through (ADR-0032)', async () => {
    await instanceRepo.create(
      buildProcessInstance({
        id: 'inst-a',
        namespace: 'team-alpha',
        status: 'paused',
        pauseReason: 'awaiting-cowork',
        definitionVersion: '3',
      }),
    );
    await coworkSessionRepo.create(
      buildCoworkSession({ id: 'sess-1', processInstanceId: 'inst-a', stepId: 'draft', status: 'active' }),
    );
    const scope = createTestScope({
      instanceRepo,
      coworkSessionRepo,
      auditRepo,
      processRepo,
      runKicker: noopRunKicker(),
      caller: tokenCaller('u-1', ['team-alpha'], 'tok-1'),
    });
    const engine = makeEngineStub({ instanceRepo, resultStepId: 'review' });
    Object.assign(scope.system, { engine });

    await finalizeCoworkSession({ sessionId: 'sess-1', artifact: { a: 1 } }, scope);

    expect(engine.calls[0]?.actor).toEqual({ id: 'u-1', role: 'human', type: 'pat', tokenId: 'tok-1' });
  });

  it('throws PreconditionFailedError when session already finalized', async () => {
    await instanceRepo.create(
      buildProcessInstance({ id: 'inst-a', namespace: 'team-alpha', status: 'paused' }),
    );
    await coworkSessionRepo.create(
      buildCoworkSession({
        id: 'sess-1',
        processInstanceId: 'inst-a',
        status: 'finalized',
      }),
    );

    const scope = createTestScope({
      instanceRepo,
      coworkSessionRepo,
      auditRepo,
      processRepo,
      caller: userCaller('u-1', ['team-alpha']),
    });
    Object.assign(scope.system, {
      engine: makeEngineStub({ instanceRepo, resultStepId: 'x' }),
    });

    await expect(
      finalizeCoworkSession({ sessionId: 'sess-1', artifact: { a: 1 } }, scope),
    ).rejects.toBeInstanceOf(PreconditionFailedError);
  });

  it('throws PreconditionFailedError when instance is not paused', async () => {
    await instanceRepo.create(
      buildProcessInstance({ id: 'inst-a', namespace: 'team-alpha', status: 'running' }),
    );
    await coworkSessionRepo.create(
      buildCoworkSession({
        id: 'sess-1',
        processInstanceId: 'inst-a',
        status: 'active',
      }),
    );

    const scope = createTestScope({
      instanceRepo,
      coworkSessionRepo,
      auditRepo,
      processRepo,
      caller: userCaller('u-1', ['team-alpha']),
    });
    Object.assign(scope.system, {
      engine: makeEngineStub({ instanceRepo, resultStepId: 'x' }),
    });

    await expect(
      finalizeCoworkSession({ sessionId: 'sess-1', artifact: { a: 1 } }, scope),
    ).rejects.toBeInstanceOf(PreconditionFailedError);
  });

  it('throws NotFoundError when the session does not exist', async () => {
    const scope = createTestScope({
      instanceRepo,
      coworkSessionRepo,
      auditRepo,
      processRepo,
      caller: userCaller('u-1', ['team-alpha']),
    });
    Object.assign(scope.system, {
      engine: makeEngineStub({ instanceRepo, resultStepId: 'x' }),
    });

    await expect(
      finalizeCoworkSession({ sessionId: 'sess-missing', artifact: {} }, scope),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('throws NotFoundError for cross-namespace caller (anti-enum)', async () => {
    await instanceRepo.create(
      buildProcessInstance({ id: 'inst-a', namespace: 'team-alpha', status: 'paused' }),
    );
    await coworkSessionRepo.create(
      buildCoworkSession({
        id: 'sess-1',
        processInstanceId: 'inst-a',
        status: 'active',
      }),
    );

    const scope = createTestScope({
      instanceRepo,
      coworkSessionRepo,
      auditRepo,
      processRepo,
      caller: userCaller('u-2', ['team-beta']),
    });
    Object.assign(scope.system, {
      engine: makeEngineStub({ instanceRepo, resultStepId: 'x' }),
    });

    await expect(
      finalizeCoworkSession({ sessionId: 'sess-1', artifact: {} }, scope),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  describe('step role gate', () => {
    const GATED_WORKFLOW = 'gated-cowork';

    beforeEach(async () => {
      await processRepo.saveWorkflowDefinition(
        buildWorkflowDefinition({
          name: GATED_WORKFLOW,
          version: 1,
          namespace: 'team-alpha',
          steps: [
            {
              id: 'draft',
              name: 'Draft',
              type: 'creation',
              executor: 'cowork',
              allowedRoles: ['author'],
            },
            { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
          ],
          transitions: [{ from: 'draft', to: 'done' }],
        }),
      );
      await instanceRepo.create(
        buildProcessInstance({
          id: 'inst-gated',
          namespace: 'team-alpha',
          status: 'paused',
          definitionName: GATED_WORKFLOW,
          definitionVersion: '1',
        }),
      );
      await coworkSessionRepo.create(
        buildCoworkSession({
          id: 'sess-gated',
          processInstanceId: 'inst-gated',
          stepId: 'draft',
          status: 'active',
        }),
      );
    });

    function scopeWithRoles(roles: ReadonlySet<string>) {
      const scope = createTestScope({
        instanceRepo,
        coworkSessionRepo,
        auditRepo,
        processRepo,
        caller: userCaller('u-1', ['team-alpha'], undefined, new Map([['team-alpha', roles]])),
      });
      const engine = makeEngineStub({ instanceRepo, resultStepId: 'done' });
      Object.assign(scope.system, { engine });
      return { scope, engine };
    }

    it('refuses a member without the step role and leaves the session active', async () => {
      const { scope, engine } = scopeWithRoles(new Set());

      await expect(
        finalizeCoworkSession({ sessionId: 'sess-gated', artifact: { a: 1 } }, scope),
      ).rejects.toBeInstanceOf(ForbiddenError);

      expect((await coworkSessionRepo.getById('sess-gated'))?.status).toBe('active');
      expect(engine.calls).toEqual([]);
    });

    it('finalizes for a holder of the step role', async () => {
      const { scope } = scopeWithRoles(new Set(['author']));

      const result = await finalizeCoworkSession(
        { sessionId: 'sess-gated', artifact: { a: 1 } },
        scope,
      );

      expect(result.resolvedStepId).toBe('draft');
      expect((await coworkSessionRepo.getById('sess-gated'))?.status).toBe('finalized');
    });
  });
});
