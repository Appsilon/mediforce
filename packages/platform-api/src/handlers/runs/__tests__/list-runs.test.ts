import { describe, expect, it, beforeEach } from 'vitest';
import {
  InMemoryProcessInstanceRepository,
  buildProcessInstance,
  resetFactorySequence,
} from '@mediforce/platform-core/testing';
import { listRuns } from '../list-runs';
import { createTestScope, userCaller } from '../../../repositories/__tests__/create-test-scope';

describe('listRuns handler', () => {
  let instanceRepo: InMemoryProcessInstanceRepository;

  beforeEach(() => {
    resetFactorySequence();
    instanceRepo = new InMemoryProcessInstanceRepository();
  });

  it('returns every run for an api-key caller, as full ProcessInstance shape', async () => {
    await instanceRepo.create(
      buildProcessInstance({ id: 'r1', namespace: 'alpha', definitionName: 'wf' }),
    );
    await instanceRepo.create(
      buildProcessInstance({ id: 'r2', namespace: 'beta', definitionName: 'wf' }),
    );

    const scope = createTestScope({ instanceRepo });
    const result = await listRuns({ limit: 20 }, scope);

    expect(result.runs.map((r) => r.id).sort()).toEqual(['r1', 'r2']);
    // Phase 4 PRD §9: read-path convergence — list returns the same shape
    // as detail. Spot-check fields only the full schema carries.
    expect(result.runs[0]).toMatchObject({
      id: expect.any(String),
      status: expect.any(String),
      definitionName: 'wf',
      namespace: expect.any(String),
      variables: expect.any(Object),
    });
  });

  it('filters by workflow name', async () => {
    await instanceRepo.create(buildProcessInstance({ id: 'r1', definitionName: 'a' }));
    await instanceRepo.create(buildProcessInstance({ id: 'r2', definitionName: 'b' }));

    const scope = createTestScope({ instanceRepo });
    const result = await listRuns({ workflow: 'a', limit: 20 }, scope);

    expect(result.runs.map((r) => r.id)).toEqual(['r1']);
  });

  it('returns only runs in the user caller’s namespaces', async () => {
    await instanceRepo.create(buildProcessInstance({ id: 'r-alpha', namespace: 'alpha' }));
    await instanceRepo.create(buildProcessInstance({ id: 'r-beta', namespace: 'beta' }));
    await instanceRepo.create(buildProcessInstance({ id: 'r-orphan', namespace: undefined }));

    const scope = createTestScope({
      instanceRepo,
      caller: userCaller('u-1', ['alpha']),
    });
    const result = await listRuns({ limit: 20 }, scope);

    expect(result.runs.map((r) => r.id)).toEqual(['r-alpha']);
  });

  it('returns empty when the user has no namespace overlap', async () => {
    await instanceRepo.create(buildProcessInstance({ id: 'r1', namespace: 'alpha' }));

    const scope = createTestScope({
      instanceRepo,
      caller: userCaller('u-2', ['gamma']),
    });
    const result = await listRuns({ limit: 20 }, scope);

    expect(result.runs).toEqual([]);
  });

  it('omits totalCostUsd when absent on the instance', async () => {
    await instanceRepo.create(buildProcessInstance({ id: 'r1' }));

    const scope = createTestScope({ instanceRepo });
    const result = await listRuns({ limit: 20 }, scope);

    expect(result.runs[0]).not.toHaveProperty('totalCostUsd');
  });

  it('includes totalCostUsd when set on the instance', async () => {
    await instanceRepo.create(buildProcessInstance({ id: 'r1', totalCostUsd: 1.5 }));

    const scope = createTestScope({ instanceRepo });
    const result = await listRuns({ limit: 20 }, scope);

    expect(result.runs[0].totalCostUsd).toBe(1.5);
  });

  it('lists only the runs a parent spawned, oldest first, in the caller’s namespaces', async () => {
    await instanceRepo.create(buildProcessInstance({ id: 'parent', namespace: 'alpha' }));
    await instanceRepo.create(buildProcessInstance({
      id: 'child-b', namespace: 'alpha', parentInstanceId: 'parent', createdAt: '2026-01-02T00:00:00.000Z',
    }));
    await instanceRepo.create(buildProcessInstance({
      id: 'child-a', namespace: 'alpha', parentInstanceId: 'parent', createdAt: '2026-01-01T00:00:00.000Z',
    }));
    await instanceRepo.create(buildProcessInstance({ id: 'child-beta', namespace: 'beta', parentInstanceId: 'parent' }));
    await instanceRepo.create(buildProcessInstance({ id: 'unrelated', namespace: 'alpha' }));

    const scope = createTestScope({ instanceRepo, caller: userCaller('u-1', ['alpha']) });
    const result = await listRuns({ parent: 'parent', limit: 20 }, scope);

    expect(result.runs.map((r) => r.id)).toEqual(['child-a', 'child-b']);
  });

  it('applies the other filters to a parent’s children', async () => {
    await instanceRepo.create(buildProcessInstance({ id: 'c1', parentInstanceId: 'p', definitionName: 'a', status: 'running' }));
    await instanceRepo.create(buildProcessInstance({ id: 'c2', parentInstanceId: 'p', definitionName: 'a', status: 'completed' }));
    await instanceRepo.create(buildProcessInstance({ id: 'c3', parentInstanceId: 'p', definitionName: 'b', status: 'running' }));

    const scope = createTestScope({ instanceRepo });
    const result = await listRuns({ parent: 'p', workflow: 'a', status: 'running', limit: 20 }, scope);

    expect(result.runs.map((r) => r.id)).toEqual(['c1']);
  });

  it('returns every child of a parent regardless of limit', async () => {
    await instanceRepo.create(buildProcessInstance({ id: 'c1', parentInstanceId: 'p' }));
    await instanceRepo.create(buildProcessInstance({ id: 'c2', parentInstanceId: 'p' }));
    await instanceRepo.create(buildProcessInstance({ id: 'c3', parentInstanceId: 'p' }));

    const scope = createTestScope({ instanceRepo });
    const result = await listRuns({ parent: 'p', limit: 2 }, scope);

    expect(result.runs).toHaveLength(3);
  });

  it('gives each spawned child its own subtree cost, so a grandchild is not dropped', async () => {
    await instanceRepo.create(buildProcessInstance({ id: 'parent', namespace: 'alpha' }));
    await instanceRepo.create(buildProcessInstance({ id: 'child', namespace: 'alpha', totalCostUsd: 0.2, parentInstanceId: 'parent' }));
    await instanceRepo.create(buildProcessInstance({ id: 'grandchild', namespace: 'alpha', totalCostUsd: 0.3, parentInstanceId: 'child' }));

    const scope = createTestScope({ instanceRepo });
    const result = await listRuns({ parent: 'parent', limit: 20 }, scope);

    expect(result.runs.map((run) => run.id)).toEqual(['child']);
    expect(result.runs[0]?.treeCostUsd).toBeCloseTo(0.5, 6);
  });
});
