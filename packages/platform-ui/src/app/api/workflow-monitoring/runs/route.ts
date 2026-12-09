import { createRouteAdapter } from '@/lib/route-adapter';
import { getWorkflowMonitoringRuns } from '@mediforce/platform-api/handlers';
import {
  GetWorkflowMonitoringRunsInputSchema,
  type GetWorkflowMonitoringRunsInput,
} from '@mediforce/platform-api/contract';

/**
 * GET /api/workflow-monitoring/runs
 *
 * The runs behind one step's Monitoring numbers, newest first — backs the
 * Monitoring tab's run list and its CSV export. See
 * `GetWorkflowMonitoringRunsInputSchema`'s docstring.
 */
export const GET = createRouteAdapter<
  typeof GetWorkflowMonitoringRunsInputSchema,
  GetWorkflowMonitoringRunsInput
>(
  GetWorkflowMonitoringRunsInputSchema,
  (req) => {
    const params = req.nextUrl.searchParams;
    return {
      namespace: params.get('namespace') ?? undefined,
      workflowName: params.get('workflowName') ?? undefined,
      stepId: params.get('stepId') ?? undefined,
      version: params.get('version') ?? undefined,
      since: params.get('since') ?? undefined,
      until: params.get('until') ?? undefined,
    };
  },
  getWorkflowMonitoringRuns,
);
