import { createRouteAdapter } from '@/lib/route-adapter';
import { UnshareSkillInputSchema, type UnshareSkillInput } from '@mediforce/platform-api/contract';
import { unshareSkill } from '@mediforce/platform-api/handlers';

interface RouteContext {
  params: Promise<{ id: string; targetNamespace: string }>;
}

export const DELETE = createRouteAdapter<typeof UnshareSkillInputSchema, UnshareSkillInput, unknown, RouteContext>(
  UnshareSkillInputSchema,
  async (req, ctx) => {
    const { id, targetNamespace } = await ctx.params;
    return {
      namespace: new URL(req.url).searchParams.get('namespace') ?? '',
      id,
      targetNamespace,
    };
  },
  unshareSkill,
);
