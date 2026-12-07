import { describe, expect, it, beforeEach } from 'vitest';
import {
  InMemoryProcessInstanceRepository,
  InMemoryProcessRepository,
  buildProcessInstance,
  buildWorkflowDefinition,
} from '@mediforce/platform-core/testing';
import { listWorkflows } from '../list-workflows';
import { createTestScope, userCaller } from '../../../repositories/__tests__/create-test-scope';

describe('listWorkflows handler', () => {
  let processRepo: InMemoryProcessRepository;

  beforeEach(() => {
    processRepo = new InMemoryProcessRepository();
  });

  it('returns { definitions: [] } when nothing is registered', async () => {
    const scope = createTestScope({ processRepo });
    const result = await listWorkflows({ includeCompletedRuns: true, includeArchived: false }, scope);
    expect(result.definitions).toEqual([]);
  });

  it('groups versions by name and resolves the latest version', async () => {
    await processRepo.saveWorkflowDefinition(
      buildWorkflowDefinition({ name: 'flow-a', version: 1 }),
    );
    await processRepo.saveWorkflowDefinition(
      buildWorkflowDefinition({ name: 'flow-a', version: 2 }),
    );
    await processRepo.saveWorkflowDefinition(
      buildWorkflowDefinition({ name: 'flow-b', version: 1 }),
    );

    const scope = createTestScope({ processRepo });
    const result = await listWorkflows({ includeCompletedRuns: true, includeArchived: false }, scope);

    expect(result.definitions).toHaveLength(2);
    const flowA = result.definitions.find((d) => d.name === 'flow-a');
    expect(flowA?.latestVersion).toBe(2);
    expect(flowA?.definition?.version).toBe(2);
  });

  it('returns latest version per name (newest version wins)', async () => {
    await processRepo.saveWorkflowDefinition(
      buildWorkflowDefinition({ name: 'flow-a', version: 1 }),
    );
    await processRepo.saveWorkflowDefinition(
      buildWorkflowDefinition({ name: 'flow-a', version: 3 }),
    );
    await processRepo.saveWorkflowDefinition(
      buildWorkflowDefinition({ name: 'flow-a', version: 2 }),
    );

    const scope = createTestScope({ processRepo });
    const result = await listWorkflows({ includeCompletedRuns: true, includeArchived: false }, scope);

    expect(result.definitions).toHaveLength(1);
    expect(result.definitions[0]?.latestVersion).toBe(3);
    expect(result.definitions[0]?.definition?.version).toBe(3);
  });

  describe('includeArchived', () => {
    beforeEach(async () => {
      await processRepo.saveWorkflowDefinition(
        buildWorkflowDefinition({ name: 'flow-active', version: 1 }),
      );
      await processRepo.saveWorkflowDefinition(
        buildWorkflowDefinition({ name: 'flow-archived', version: 1, archived: true }),
      );
    });

    it('omits archived workflows by default', async () => {
      const scope = createTestScope({ processRepo });
      const result = await listWorkflows({ includeCompletedRuns: true, includeArchived: false }, scope);

      expect(result.definitions.map((d) => d.name)).toEqual(['flow-active']);
    });

    it('includes archived workflows when asked — the destructive count the danger dialog reads', async () => {
      const scope = createTestScope({ processRepo });
      const result = await listWorkflows({ includeCompletedRuns: true, includeArchived: true }, scope);

      expect(result.definitions.map((d) => d.name).sort()).toEqual(['flow-active', 'flow-archived']);
    });

    it('marks a workflow archived only when every version is', async () => {
      await processRepo.saveWorkflowDefinition(
        buildWorkflowDefinition({ name: 'flow-active', version: 2, archived: true }),
      );
      const scope = createTestScope({ processRepo });
      const result = await listWorkflows({ includeCompletedRuns: true, includeArchived: true }, scope);

      // An archived head over a live v1 is a workflow that still runs v1 — the
      // catalog must not hide it behind "Archived workflows".
      const active = result.definitions.find((d) => d.name === 'flow-active');
      expect(active?.latestVersion).toBe(1);
      expect(active?.definition?.archived).not.toBe(true);

      const archived = result.definitions.find((d) => d.name === 'flow-archived');
      expect(archived?.definition?.archived).toBe(true);
    });
  });

  describe('visibility + namespace filtering for user callers', () => {
    beforeEach(async () => {
      await processRepo.saveWorkflowDefinition(
        buildWorkflowDefinition({
          name: 'alpha-private',
          version: 1,
          namespace: 'team-alpha',
          visibility: 'private',
        }),
      );
      await processRepo.saveWorkflowDefinition(
        buildWorkflowDefinition({
          name: 'beta-private',
          version: 1,
          namespace: 'team-beta',
          visibility: 'private',
        }),
      );
      await processRepo.saveWorkflowDefinition(
        buildWorkflowDefinition({
          name: 'beta-public',
          version: 1,
          namespace: 'team-beta',
          visibility: 'public',
        }),
      );
    });

    it('api-key callers see every group regardless of visibility', async () => {
      const scope = createTestScope({ processRepo });
      const result = await listWorkflows({ includeCompletedRuns: true, includeArchived: false }, scope);
      expect(result.definitions.map((d) => d.name).sort()).toEqual([
        'alpha-private',
        'beta-private',
        'beta-public',
      ]);
    });

    it('user callers only see workflows in their namespaces', async () => {
      const scope = createTestScope({
        processRepo,
        caller: userCaller('u-1', ['team-alpha']),
      });

      const result = await listWorkflows({ includeCompletedRuns: true, includeArchived: false }, scope);

      expect(result.definitions.map((d) => d.name)).toEqual(['alpha-private']);
    });

    it('user callers without namespace overlap see no workflows', async () => {
      const scope = createTestScope({
        processRepo,
        caller: userCaller('u-2', ['team-gamma']),
      });

      const result = await listWorkflows({ includeCompletedRuns: true, includeArchived: false }, scope);

      expect(result.definitions).toEqual([]);
    });

    it('does not grant access when filtering to a foreign namespace', async () => {
      const scope = createTestScope({
        processRepo,
        caller: userCaller('u-1', ['team-alpha']),
      });

      const result = await listWorkflows(
        { namespace: 'team-beta', includeCompletedRuns: true, includeArchived: false },
        scope,
      );

      expect(result.definitions).toEqual([]);
    });

    it('namespace filter applies for api-key callers too', async () => {
      const scope = createTestScope({ processRepo });
      const result = await listWorkflows(
        { namespace: 'team-alpha', includeCompletedRuns: true, includeArchived: false },
        scope,
      );

      expect(result.definitions.map((d) => d.name)).toEqual(['alpha-private']);
    });
  });

  describe('runSummary aggregate', () => {
    let instanceRepo: InMemoryProcessInstanceRepository;

    beforeEach(async () => {
      instanceRepo = new InMemoryProcessInstanceRepository();
      await processRepo.saveWorkflowDefinition(
        buildWorkflowDefinition({ name: 'flow-a', version: 1, namespace: 'team-alpha' }),
      );
    });

    const seedRun = (overrides: Parameters<typeof buildProcessInstance>[0]) =>
      instanceRepo.create(
        buildProcessInstance({ definitionName: 'flow-a', namespace: 'team-alpha', ...overrides }),
      );

    it('counts total + active and previews the 3 newest runs (includeCompletedRuns=true)', async () => {
      await seedRun({ status: 'running', createdAt: '2026-01-01T00:00:00.000Z' });
      await seedRun({ status: 'created', createdAt: '2026-01-02T00:00:00.000Z' });
      await seedRun({ status: 'paused', createdAt: '2026-01-03T00:00:00.000Z' });
      await seedRun({ status: 'completed', createdAt: '2026-01-04T00:00:00.000Z' });
      await seedRun({ status: 'failed', createdAt: '2026-01-05T00:00:00.000Z' });

      const scope = createTestScope({ processRepo, instanceRepo });
      const result = await listWorkflows({ includeCompletedRuns: true, includeArchived: false }, scope);

      const flowA = result.definitions.find((d) => d.name === 'flow-a');
      expect(flowA?.runSummary.total).toBe(5);
      expect(flowA?.runSummary.active).toBe(3);
      expect(flowA?.runSummary.latest).toHaveLength(3);
      // Newest-first by createdAt.
      expect(flowA?.runSummary.latest.map((r) => r.status)).toEqual([
        'failed',
        'completed',
        'paused',
      ]);
    });

    it('excludes terminal runs from total + latest when includeCompletedRuns=false', async () => {
      await seedRun({ status: 'running', createdAt: '2026-01-01T00:00:00.000Z' });
      await seedRun({ status: 'completed', createdAt: '2026-01-04T00:00:00.000Z' });
      await seedRun({ status: 'failed', createdAt: '2026-01-05T00:00:00.000Z' });

      const scope = createTestScope({ processRepo, instanceRepo });
      const result = await listWorkflows({ includeCompletedRuns: false, includeArchived: false }, scope);

      const flowA = result.definitions.find((d) => d.name === 'flow-a');
      // Only the non-terminal running run survives total + latest.
      expect(flowA?.runSummary.total).toBe(1);
      expect(flowA?.runSummary.latest.map((r) => r.status)).toEqual(['running']);
      // `active` is independent of the toggle.
      expect(flowA?.runSummary.active).toBe(1);
    });

    it('always excludes archived and soft-deleted runs', async () => {
      await seedRun({ status: 'running', createdAt: '2026-01-01T00:00:00.000Z' });
      await seedRun({ status: 'completed', archived: true, createdAt: '2026-01-02T00:00:00.000Z' });
      await seedRun({ status: 'completed', deleted: true, createdAt: '2026-01-03T00:00:00.000Z' });

      const scope = createTestScope({ processRepo, instanceRepo });
      const result = await listWorkflows({ includeCompletedRuns: true, includeArchived: false }, scope);

      const flowA = result.definitions.find((d) => d.name === 'flow-a');
      expect(flowA?.runSummary.total).toBe(1);
      expect(flowA?.runSummary.active).toBe(1);
      expect(flowA?.runSummary.latest.map((r) => r.status)).toEqual(['running']);
    });

    it('previews each run with only the fields the card renders, not its variables or payload', async () => {
      await seedRun({
        status: 'paused',
        pauseReason: 'step_failure',
        error: 'boom',
        currentStepId: 'review',
        totalCostUsd: 1.5,
        variables: { report: 'x'.repeat(10_000) },
        triggerPayload: { file: 'big' },
        createdAt: '2026-01-01T00:00:00.000Z',
      });

      const scope = createTestScope({ processRepo, instanceRepo });
      const result = await listWorkflows({ includeCompletedRuns: true, includeArchived: false }, scope);

      const [preview] = result.definitions.find((d) => d.name === 'flow-a')?.runSummary.latest ?? [];
      expect(Object.keys(preview ?? {}).sort()).toEqual([
        'createdAt',
        'currentStepId',
        'definitionName',
        'definitionVersion',
        'error',
        'id',
        'pauseReason',
        'status',
        'totalCostUsd',
        'treeCostUsd',
      ]);
      expect(preview).toMatchObject({ status: 'paused', pauseReason: 'step_failure', error: 'boom', currentStepId: 'review', totalCostUsd: 1.5, treeCostUsd: 1.5 });
    });

    it('returns a zeroed summary for a workflow with no runs', async () => {
      const scope = createTestScope({ processRepo, instanceRepo });
      const result = await listWorkflows({ includeCompletedRuns: true, includeArchived: false }, scope);

      const flowA = result.definitions.find((d) => d.name === 'flow-a');
      expect(flowA?.runSummary).toEqual({ total: 0, active: 0, latest: [], stepsByVersion: {} });
    });
  });
});
