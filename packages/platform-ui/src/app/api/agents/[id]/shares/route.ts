import { createRouteAdapter } from '@/lib/route-adapter';
import {
  ListAgentSharesInputSchema,
  ShareAgentInputSchema,
  type ListAgentSharesInput,
  type ShareAgentInput,
} from '@mediforce/platform-api/contract';
import { listAgentShares, shareAgent } from '@mediforce/platform-api/handlers';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export const GET = createRouteAdapter<typeof ListAgentSharesInputSchema, ListAgentSharesInput, unknown, RouteContext>(
  ListAgentSharesInputSchema,
  async (_req, ctx) => ({ id: (await ctx.params).id }),
  listAgentShares,
);

export const POST = createRouteAdapter<typeof ShareAgentInputSchema, ShareAgentInput, unknown, RouteContext>(
  ShareAgentInputSchema,
  async (req, ctx) => {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return { ...body, id: (await ctx.params).id };
  },
  shareAgent,
);
