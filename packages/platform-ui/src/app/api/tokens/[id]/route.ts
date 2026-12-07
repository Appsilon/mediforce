import { createRouteAdapter } from '@/lib/route-adapter';
import { RevokePersonalAccessTokenInputSchema } from '@mediforce/platform-api/contract';
import type { RevokePersonalAccessTokenInput } from '@mediforce/platform-api/contract';
import { revokePersonalAccessToken } from '@mediforce/platform-api/handlers';

interface RouteContext {
  params: Promise<{ id: string }>;
}

/** DELETE — revoke a personal access token; the next request presenting it gets 401. */
export const DELETE = createRouteAdapter<
  typeof RevokePersonalAccessTokenInputSchema,
  RevokePersonalAccessTokenInput,
  unknown,
  RouteContext
>(
  RevokePersonalAccessTokenInputSchema,
  async (_req, ctx) => ({ id: (await ctx.params).id }),
  revokePersonalAccessToken,
);
