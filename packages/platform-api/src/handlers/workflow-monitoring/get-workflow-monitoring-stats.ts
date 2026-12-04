import type {
  GetWorkflowMonitoringStatsInput,
  GetWorkflowMonitoringStatsOutput,
} from '../../contract/workflow-monitoring';
import type { CallerScope } from '../../repositories/index';

/** Per-step run count / first-time acceptance rate / mean duration for the
 *  Monitoring tab — computed in Postgres, not by fetching every run and
 *  tallying in JS. See `GetWorkflowMonitoringStatsInputSchema`'s docstring. */
export async function getWorkflowMonitoringStats(
  input: GetWorkflowMonitoringStatsInput,
  scope: CallerScope,
): Promise<GetWorkflowMonitoringStatsOutput> {
  const steps = await scope.runs.getStepMonitoringStats({
    namespace: input.namespace,
    definitionName: input.workflowName,
    definitionVersion: input.version === undefined ? undefined : String(input.version),
    since: input.since === undefined ? undefined : new Date(input.since),
    until: input.until === undefined ? undefined : new Date(input.until),
  });
  return { steps };
}
