import { NextResponse } from 'next/server';
import {
  PostgresPersonalAccessTokenRepository,
  getSharedPostgresClient,
  type Database,
  getWorkspaceProcessRoles,
  resolveSessionUserId,
} from '@mediforce/platform-infra';
import {
  shouldRecordPersonalAccessTokenUse,
  type NamespaceRepository,
  type PersonalAccessToken,
  type PersonalAccessTokenRepository,
} from '@mediforce/platform-core';
import type { CallerIdentity } from '@mediforce/platform-api/auth';
import {
  findLivePersonalAccessToken,
  presentedPersonalAccessToken,
} from '@mediforce/platform-api/personal-access-token';
import { getSessionCookieFromHeader } from './session-cookie';

// Re-export the canonical type from platform-api so route handlers can import
// it from a single place. Pure-handler code in @mediforce/platform-api uses
// the same shape — the Next.js layer only adds the resolution-from-Request
// part below.
export type { CallerIdentity };
export { callerCanAccess, assertNamespaceAccess, filterByCaller } from '@mediforce/platform-api/auth';

/**
 * Resolve caller identity from a request, trying in order:
 *
 *   1. `X-Api-Key` equal to `PLATFORM_API_KEY` / `PLATFORM_ADMIN_API_KEY` —
 *      the role-bypassing system actor.
 *   2. A personal access token (`mf_pat_…`) in `Authorization: Bearer` or
 *      `X-Api-Key` (ADR-0032) — the user who minted it, built exactly like a
 *      session caller and narrowed to the token's workspace when it has one.
 *      A presented token that does not resolve is a 401; it never falls
 *      through to a cookie riding the same request.
 *   3. The NextAuth httpOnly session cookie (ADR-0002 §6).
 *
 * Returns NextResponse 401 on auth failure.
 *
 * For routes built on `createRouteAdapter`, the adapter calls this internally —
 * you don't need to invoke it directly. Inline (non-adapted) routes still
 * call it as a first step.
 */
export async function resolveCallerIdentity(
  request: Request,
  namespaceRepo: NamespaceRepository,
): Promise<CallerIdentity | NextResponse> {
  // Both PLATFORM_API_KEY and PLATFORM_ADMIN_API_KEY mint the same apiKey
  // identity (`isSystemActor: true`). The two env vars exist for operator
  // ergonomics — historic deployments used distinct keys per tier — but at
  // the auth boundary they're interchangeable. Integrations that should be
  // held to a step's `allowedRoles` use a personal access token instead.
  const apiKey = request.headers.get('X-Api-Key');
  const expectedKey = process.env.PLATFORM_API_KEY;
  const adminKey = process.env.PLATFORM_ADMIN_API_KEY;
  const apiKeyMatchesPrimary =
    apiKey !== null && apiKey !== '' && expectedKey !== undefined && expectedKey !== '' && apiKey === expectedKey;
  const apiKeyMatchesAdmin =
    apiKey !== null && apiKey !== '' && adminKey !== undefined && adminKey !== '' && apiKey === adminKey;
  if (apiKeyMatchesPrimary || apiKeyMatchesAdmin) {
    return { kind: 'apiKey', isSystemActor: true };
  }

  const { db } = getSharedPostgresClient();

  const presentedToken = presentedPersonalAccessToken(request.headers);
  if (presentedToken !== null) {
    const tokens = new PostgresPersonalAccessTokenRepository(db);
    const now = new Date();
    const token = await findLivePersonalAccessToken(tokens, presentedToken, now);
    if (token === null) {
      return NextResponse.json({ error: 'Unauthorized — invalid, revoked or expired token' }, { status: 401 });
    }
    await recordTokenUse(tokens, token, now);
    return buildUserCaller(db, namespaceRepo, token.uid, {
      restrictTo: token.namespace,
      tokenId: token.id,
    });
  }

  const sessionToken = getSessionCookieFromHeader(request.headers.get('cookie'));
  if (sessionToken === null) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const uid = await resolveSessionUserId(db, sessionToken);
  if (uid === null) {
    return NextResponse.json({ error: 'Unauthorized — invalid session' }, { status: 401 });
  }

  // Carried so a handler that revokes the user's sessions (password change)
  // can spare the one making the request.
  return buildUserCaller(db, namespaceRepo, uid, { restrictTo: null, sessionToken });
}

/**
 * The user caller for `uid`, shared by the session and token branches so a
 * token cannot see — or be refused — anything its user's session would not.
 * `restrictTo` narrows membership to one workspace (a restricted token); the
 * role map follows, since a role outside the token's workspace authorises
 * nothing through it.
 */
async function buildUserCaller(
  db: Database,
  namespaceRepo: NamespaceRepository,
  uid: string,
  credential:
    | { readonly restrictTo: null; readonly sessionToken: string }
    | { readonly restrictTo: string | null; readonly tokenId: string },
): Promise<CallerIdentity> {
  const allMemberships = await namespaceRepo.getMembershipsForUser(uid);
  const memberships = credential.restrictTo === null
    ? allMemberships
    : allMemberships.filter((membership) => membership.handle === credential.restrictTo);
  // Membership and process roles are independent reads, so resolve them
  // together: ADR-0019 wants the caller's roles on hand without the role gate
  // paying a second round-trip per request.
  const processRoles = await getWorkspaceProcessRoles(db, uid);
  return {
    kind: 'user',
    uid,
    namespaces: new Set(memberships.map((m) => m.handle)),
    namespaceRoles: new Map(memberships.map((m) => [m.handle, m.role] as const)),
    // Roles compose with Membership by AND (ADR-0019), so a grant in a
    // workspace the user is no longer a member of authorises nothing. The
    // removal cascade drops those rows, and this filter keeps a stale one from
    // reaching a handler if it ever survives.
    namespaceProcessRoles: new Map(
      memberships
        .map((m) => [m.handle, processRoles.get(m.handle) ?? new Set<string>()] as const)
        .filter(([, roles]) => roles.size > 0),
    ),
    ...('sessionToken' in credential
      ? { sessionToken: credential.sessionToken }
      : { tokenId: credential.tokenId }),
    ...(credential.restrictTo !== null ? { restrictedTo: credential.restrictTo } : {}),
    isSystemActor: false,
  };
}

/**
 * Stamp `lastUsedAt` at most once an hour. Bookkeeping: a failed write is
 * logged and the request goes ahead, because the token itself was valid.
 */
async function recordTokenUse(
  tokens: Pick<PersonalAccessTokenRepository, 'recordUse'>,
  token: PersonalAccessToken,
  now: Date,
): Promise<void> {
  if (shouldRecordPersonalAccessTokenUse(token, now) === false) return;
  try {
    await tokens.recordUse(token.id, now);
  } catch (err) {
    console.warn('[api-auth] could not record personal access token use:', err);
  }
}

/**
 * Resolve the signed-in user's uid from the NextAuth session cookie (ADR-0002
 * §6), or `null` when there is no valid session. For routes that only need the
 * uid (not the full `CallerIdentity` membership set) — file-serving and the
 * agent-OAuth routes verify the session here as defence-in-depth on top of the
 * proxy gate.
 */
export async function resolveSessionUid(request: Request): Promise<string | null> {
  const sessionToken = getSessionCookieFromHeader(request.headers.get('cookie'));
  if (sessionToken === null) return null;
  const { db } = getSharedPostgresClient();
  return resolveSessionUserId(db, sessionToken);
}

/**
 * Inline-route convenience: returns a 403 `NextResponse` when the caller is
 * not allowed to access `namespace`, or `null` when access is permitted.
 *
 * NEW handlers should throw `ForbiddenError` from @mediforce/platform-api/auth
 * via `assertNamespaceAccess` instead — the route adapter handles the HTTP
 * mapping. This helper is kept for routes that still have inline handlers.
 */
export function requireNamespaceAccess(
  caller: CallerIdentity,
  namespace: string | undefined,
): NextResponse | null {
  if (caller.isSystemActor) return null;
  if (!namespace) {
    return NextResponse.json({ error: 'Resource has no namespace' }, { status: 403 });
  }
  if (caller.namespaces.has(namespace)) return null;
  return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
}

/**
 * Inline-route convenience: filter a list of entities (with `namespace?: string`)
 * to those the caller may see.
 *
 * NEW handlers should call `filterByCaller` from @mediforce/platform-api/auth.
 */
export function filterByNamespace<T extends { namespace?: string }>(
  caller: CallerIdentity,
  items: T[],
): T[] {
  if (caller.isSystemActor) return items;
  return items.filter((item) => typeof item.namespace === 'string' && caller.namespaces.has(item.namespace));
}
