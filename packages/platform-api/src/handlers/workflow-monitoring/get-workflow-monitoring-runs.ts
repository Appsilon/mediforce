import type {
  GetWorkflowMonitoringRunsInput,
  GetWorkflowMonitoringRunsOutput,
} from '../../contract/workflow-monitoring';
import type { CallerScope } from '../../repositories/index';

const RUNS_LIMIT = 20;

/** The runs behind one step's Monitoring numbers, newest first — backs the
 *  Monitoring tab's run list and its CSV export. */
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
  return { runs };
}
