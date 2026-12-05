import { createRouteAdapter } from '@/lib/route-adapter';
import { getWorkflowMonitoringTimeline } from '@mediforce/platform-api/handlers';
import {
  GetWorkflowMonitoringTimelineInputSchema,
  type GetWorkflowMonitoringTimelineInput,
} from '@mediforce/platform-api/contract';

/**
 * GET /api/workflow-monitoring/timeline
 *
 * One step's run count / first-time acceptance rate / mean duration per time
 * bucket, for the Monitoring tab's timeline chart — see
 * `GetWorkflowMonitoringTimelineInputSchema`'s docstring.
 */
export const GET = createRouteAdapter<
  typeof GetWorkflowMonitoringTimelineInputSchema,
  GetWorkflowMonitoringTimelineInput
>(
  GetWorkflowMonitoringTimelineInputSchema,
  (req) => {
    const params = req.nextUrl.searchParams;
    return {
      namespace: params.get('namespace') ?? undefined,
      workflowName: params.get('workflowName') ?? undefined,
      stepId: params.get('stepId') ?? undefined,
      version: params.get('version') ?? undefined,
      since: params.get('since') ?? undefined,
      until: params.get('until') ?? undefined,
      bucketUnit: params.get('bucketUnit') ?? undefined,
    };
  },
  getWorkflowMonitoringTimeline,
);
