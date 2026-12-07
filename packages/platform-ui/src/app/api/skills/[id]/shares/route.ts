import { createRouteAdapter } from '@/lib/route-adapter';
import {
  ListSkillSharesInputSchema,
  ShareSkillInputSchema,
  type ListSkillSharesInput,
  type ShareSkillInput,
} from '@mediforce/platform-api/contract';
import { listSkillShares, shareSkill } from '@mediforce/platform-api/handlers';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export const GET = createRouteAdapter<typeof ListSkillSharesInputSchema, ListSkillSharesInput, unknown, RouteContext>(
  ListSkillSharesInputSchema,
  async (req, ctx) => ({
    namespace: new URL(req.url).searchParams.get('namespace') ?? '',
    id: (await ctx.params).id,
  }),
  listSkillShares,
);

export const POST = createRouteAdapter<typeof ShareSkillInputSchema, ShareSkillInput, unknown, RouteContext>(
  ShareSkillInputSchema,
  async (req, ctx) => {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return {
      ...body,
      namespace: new URL(req.url).searchParams.get('namespace') ?? '',
      id: (await ctx.params).id,
    };
  },
  shareSkill,
);
