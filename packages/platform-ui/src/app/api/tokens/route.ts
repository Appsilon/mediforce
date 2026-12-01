import { createRouteAdapter } from '@/lib/route-adapter';
import {
  CreatePersonalAccessTokenInputSchema,
  ListPersonalAccessTokensInputSchema,
} from '@mediforce/platform-api/contract';
import {
  createPersonalAccessToken,
  listPersonalAccessTokens,
} from '@mediforce/platform-api/handlers';

/**
 * GET — the caller's personal access tokens, newest first (ADR-0032). The
 * system API key names the user with `?uid=`.
 */
export const GET = createRouteAdapter(
  ListPersonalAccessTokensInputSchema,
  (req) => {
    const uid = req.nextUrl.searchParams.get('uid');
    return uid === null ? {} : { uid };
  },
  listPersonalAccessTokens,
);

/**
 * POST — mint a token from a signed-in session. The response carries the
 * plaintext exactly once; only its hash is stored.
 */
export const POST = createRouteAdapter(
  CreatePersonalAccessTokenInputSchema,
  async (req) => req.json().catch(() => ({})),
  createPersonalAccessToken,
  { successStatus: 201 },
);
