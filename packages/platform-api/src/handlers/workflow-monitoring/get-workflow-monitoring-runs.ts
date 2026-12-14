import type {
  GetWorkflowMonitoringRunsInput,
  GetWorkflowMonitoringRunsOutput,
} from '../../contract/workflow-monitoring';
import type { CallerScope } from '../../repositories/index';

const RUNS_LIMIT = 20;

/** The runs behind one step's Monitoring numbers, newest first — backs the
 *  Monitoring tab's run list and its CSV export. Each row is enriched with
 *  the step's own Agent Run in that instance (its newest iteration), so
 *  "Add to Eval Cases" (#1782) has a run to turn into a case without a
 *  second lookup. */
export async function getWorkflowMonitoringRuns(
  input: GetWorkflowMonitoringRunsInput,
  scope: CallerScope,
): Promise<GetWorkflowMonitoringRunsOutput> {
  const runs = await scope.runs.getStepMonitoringRuns({
    namespace: input.namespace,
    definitionName: input.workflowName,
    stepId: input.stepId,
    definitionVersion: input.version === undefined ? undefined : String(input.version),
    since: input.since === undefined ? undefined : new Date(input.since),
    until: input.until === undefined ? undefined : new Date(input.until),
    limit: RUNS_LIMIT,
  });
  const enriched = await Promise.all(runs.map(async (run) => {
    const agentRuns = await scope.agentRuns.getByInstanceId(run.instance.id);
    const agentRun = agentRuns
      .filter((candidate) => candidate.stepId === input.stepId && candidate.status !== 'running')
      .sort((left, right) => right.startedAt.localeCompare(left.startedAt))[0];
    return { ...run, agentRunId: agentRun?.id ?? null };
  }));
  return { runs: enriched };
}
