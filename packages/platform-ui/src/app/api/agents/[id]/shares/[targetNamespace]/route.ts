import { createRouteAdapter } from '@/lib/route-adapter';
import { UnshareAgentInputSchema, type UnshareAgentInput } from '@mediforce/platform-api/contract';
import { unshareAgent } from '@mediforce/platform-api/handlers';

interface RouteContext {
  params: Promise<{ id: string; targetNamespace: string }>;
}

export const DELETE = createRouteAdapter<typeof UnshareAgentInputSchema, UnshareAgentInput, unknown, RouteContext>(
  UnshareAgentInputSchema,
  async (_req, ctx) => ctx.params,
  unshareAgent,
);
