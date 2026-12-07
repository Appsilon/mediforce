import type { CallerScope } from '../../repositories/index';

/**
 * Returns `runs` with `treeCostUsd` (own cost plus every descendant's) filled
 * in from one batched recursive read. Derived on read rather than stored, so
 * it holds for every historical run; a run with no cost in its tree is left
 * without the field.
 */
export async function withTreeCosts<Run extends { id: string }>(
  runs: readonly Run[],
  scope: CallerScope,
): Promise<Array<Run & { treeCostUsd?: number }>> {
  if (runs.length === 0) return [];
  const costs = await scope.runs.getTreeCosts(runs.map((run) => run.id));
  return runs.map((run) => {
    const treeCostUsd = costs.get(run.id);
    return treeCostUsd === undefined ? run : { ...run, treeCostUsd };
  });
}
