import { createRouteAdapter } from '@/lib/route-adapter';
import { getWorkflowMonitoringStats } from '@mediforce/platform-api/handlers';
import {
  GetWorkflowMonitoringStatsInputSchema,
  type GetWorkflowMonitoringStatsInput,
} from '@mediforce/platform-api/contract';

/**
 * GET /api/workflow-monitoring/stats
 *
 * Per-step run count / first-time acceptance rate / mean duration for a
 * workflow's Monitoring tab — see `GetWorkflowMonitoringStatsInputSchema`'s
 * docstring. Workspace gating lives in `scope.runs.getStepMonitoringStats`.
 */
export const GET = createRouteAdapter<
  typeof GetWorkflowMonitoringStatsInputSchema,
  GetWorkflowMonitoringStatsInput
>(
  GetWorkflowMonitoringStatsInputSchema,
  (req) => {
    const params = req.nextUrl.searchParams;
    return {
      namespace: params.get('namespace') ?? undefined,
      workflowName: params.get('workflowName') ?? undefined,
      version: params.get('version') ?? undefined,
      since: params.get('since') ?? undefined,
      until: params.get('until') ?? undefined,
    };
  },
  getWorkflowMonitoringStats,
);
