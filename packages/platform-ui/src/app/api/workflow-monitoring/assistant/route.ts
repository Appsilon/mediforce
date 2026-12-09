import { createProgressRouteAdapter } from '@/lib/route-adapter';
import { askWorkflowMonitoringAssistant } from '@mediforce/platform-api/handlers';
import { AskWorkflowMonitoringAssistantInputSchema } from '@mediforce/platform-api/contract';

/**
 * POST /api/workflow-monitoring/assistant
 *
 * One turn with a step's read-only Monitoring Assistant — see
 * `AskWorkflowMonitoringAssistantInputSchema`'s docstring. NDJSON progress
 * when the request sends `Accept: application/x-ndjson`, else plain JSON.
 */
export const POST = createProgressRouteAdapter(
  AskWorkflowMonitoringAssistantInputSchema,
  async (req) => req.json().catch(() => ({})),
  askWorkflowMonitoringAssistant,
);
