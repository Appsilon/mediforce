import { createRouteAdapter } from '@/lib/route-adapter';
import { getTaskContext } from '@mediforce/platform-api/handlers';
import { GetTaskContextInputSchema } from '@mediforce/platform-api/contract';
import type { GetTaskContextInput } from '@mediforce/platform-api/contract';

interface RouteContext {
  params: Promise<{ taskId: string }>;
}

/**
 * GET /api/tasks/:taskId/context
 *
 * The task's decision context — previous step output, agent output, files and
 * the completion payload's JSON Schema. Read-gated like `GET /api/tasks/:id`:
 * a task outside the caller's workspaces is a 404.
 */
export const GET = createRouteAdapter<
  typeof GetTaskContextInputSchema,
  GetTaskContextInput,
  unknown,
  RouteContext
>(
  GetTaskContextInputSchema,
  async (_req, ctx) => ({ taskId: (await ctx.params).taskId }),
  (input, scope) => getTaskContext(input, scope),
);
