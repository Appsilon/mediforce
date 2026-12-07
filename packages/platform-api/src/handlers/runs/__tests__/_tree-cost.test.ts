import { describe, expect, it, beforeEach } from 'vitest';
import {
  InMemoryProcessInstanceRepository,
  buildProcessInstance,
  resetFactorySequence,
} from '@mediforce/platform-core/testing';
import { withTreeCosts } from '../_tree-cost';
import { createTestScope } from '../../../repositories/__tests__/create-test-scope';

describe('withTreeCosts', () => {
  let instanceRepo: InMemoryProcessInstanceRepository;

  beforeEach(() => {
    resetFactorySequence();
    instanceRepo = new InMemoryProcessInstanceRepository();
  });

  it('returns an empty array for no runs', async () => {
    const scope = createTestScope({ instanceRepo });
    expect(await withTreeCosts([], scope)).toEqual([]);
  });

  it('adds treeCostUsd per run, keeping input order and other fields', async () => {
    await instanceRepo.create(buildProcessInstance({ id: 'root', namespace: 'alpha', totalCostUsd: 0.1 }));
    await instanceRepo.create(buildProcessInstance({ id: 'child', namespace: 'alpha', totalCostUsd: 0.4, parentInstanceId: 'root' }));
    await instanceRepo.create(buildProcessInstance({ id: 'solo', namespace: 'alpha', totalCostUsd: 0.2 }));

    const scope = createTestScope({ instanceRepo });
    const result = await withTreeCosts([{ id: 'solo', label: 'b' }, { id: 'root', label: 'a' }], scope);

    expect(result.map((run) => run.id)).toEqual(['solo', 'root']);
    expect(result[0]).toEqual({ id: 'solo', label: 'b', treeCostUsd: 0.2 });
    expect(result[1].label).toBe('a');
    expect(result[1].treeCostUsd).toBeCloseTo(0.5, 6);
  });

  it('leaves treeCostUsd off a run with no cost anywhere in its tree', async () => {
    await instanceRepo.create(buildProcessInstance({ id: 'free', namespace: 'alpha' }));

    const scope = createTestScope({ instanceRepo });
    const [run] = await withTreeCosts([{ id: 'free' }], scope);

    expect(run).not.toHaveProperty('treeCostUsd');
  });
});
