import type {
  GetWorkflowMonitoringTimelineInput,
  GetWorkflowMonitoringTimelineOutput,
} from '../../contract/workflow-monitoring';
import type { CallerScope } from '../../repositories/index';

/** One step's run count / first-time acceptance rate / mean duration per time
 *  bucket, for the Monitoring tab's timeline chart — computed in Postgres. */
export async function getWorkflowMonitoringTimeline(
  input: GetWorkflowMonitoringTimelineInput,
  scope: CallerScope,
): Promise<GetWorkflowMonitoringTimelineOutput> {
  const buckets = await scope.runs.getStepMonitoringTimeline({
    namespace: input.namespace,
    definitionName: input.workflowName,
    stepId: input.stepId,
    definitionVersion: input.version === undefined ? undefined : String(input.version),
    since: input.since === undefined ? undefined : new Date(input.since),
    until: input.until === undefined ? undefined : new Date(input.until),
    bucketUnit: input.bucketUnit,
  });
  return { buckets };
}
