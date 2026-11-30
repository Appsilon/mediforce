import { NextRequest, NextResponse } from 'next/server';
import {
  PostgresPersonalAccessTokenRepository,
  getSharedPostgresClient,
  resolveSessionUserId,
} from '@mediforce/platform-infra';
import {
  findLivePersonalAccessToken,
  presentedPersonalAccessToken,
} from '@mediforce/platform-api/personal-access-token';
import { getSessionCookie } from '@/lib/session-cookie';

const LOCALHOST_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const PRODUCTION_ORIGINS = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const PUBLIC_ROUTES = new Set<string>(['/api/health']);
const PUBLIC_ROUTE_PATTERNS: RegExp[] = [
  // NextAuth's own endpoints (sign-in, callback, session, csrf, sign-out) —
  // you cannot present a session while obtaining one (PLAN-0002 §2.2).
  /^\/api\/auth\//,
  // Per-provider OAuth callback — no user session at this point; the signed
  // state HMAC inside the callback handler is the sole integrity check.
  /^\/api\/oauth\/[^/]+\/callback$/,
  // Join-link preview + redemption (ADR-0021). A joiner has no session — the
  // token in the body is the authorization, and redemption deliberately hands
  // back an emailed activation link rather than a session. Both routes carry
  // their own rate limit (§6) because this exemption is what makes them
  // reachable by anyone.
  /^\/api\/join\//,
];

function isPublicRoute(pathname: string): boolean {
  if (PUBLIC_ROUTES.has(pathname)) return true;
  return PUBLIC_ROUTE_PATTERNS.some((pattern) => pattern.test(pathname));
}

function isOriginAllowed(origin: string): boolean {
  return LOCALHOST_RE.test(origin) || PRODUCTION_ORIGINS.includes(origin);
}

function hasValidApiKey(req: NextRequest): boolean {
  const provided = req.headers.get('X-Api-Key');
  const expected = process.env.PLATFORM_API_KEY;
  return Boolean(provided) && Boolean(expected) && provided === expected;
}

/**
 * Whether the personal access token in `Authorization: Bearer` or `X-Api-Key`
 * (ADR-0032) is live, or `null` when none was presented. Revoked and expired
 * tokens fail here, as a deleted session does below. What the token's user may
 * touch is the route's call, not this one's.
 */
async function personalAccessTokenIsLive(req: NextRequest): Promise<boolean | null> {
  const presented = presentedPersonalAccessToken(req.headers);
  if (presented === null) return null;
  const { db } = getSharedPostgresClient();
  const token = await findLivePersonalAccessToken(
    new PostgresPersonalAccessTokenRepository(db),
    presented,
    new Date(),
  );
  return token !== null;
}

/**
 * NextAuth session check (ADR-0002 §6). Replaces the Firebase Bearer
 * verification: the browser carries the httpOnly session cookie, resolved to a
 * uid via a single indexed `auth_sessions` lookup. An expired or revoked
 * session fails here exactly as an invalid token used to. Runs on the Node
 * runtime — Next always runs the proxy there — so the Postgres driver is
 * available.
 */
async function hasValidSession(req: NextRequest): Promise<boolean> {
  const token = getSessionCookie(req.cookies);
  if (token === null) return false;
  const { db } = getSharedPostgresClient();
  const uid = await resolveSessionUserId(db, token);
  return uid !== null;
}

/**
 * The system API key, a personal access token, or a session — any one gets a
 * request past the gate. A presented token that is not live is final: it never
 * falls through to a session cookie riding the same request (ADR-0032 §5),
 * because inline routes that read only the cookie would then serve it.
 */
async function hasValidCredential(req: NextRequest): Promise<boolean> {
  if (hasValidApiKey(req)) return true;
  const tokenIsLive = await personalAccessTokenIsLive(req);
  if (tokenIsLive !== null) return tokenIsLive;
  return hasValidSession(req);
}

function unauthorizedResponse(): NextResponse {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
}

function applyCorsHeaders(res: NextResponse, origin: string, isAllowed: boolean): void {
  if (isAllowed) {
    res.headers.set('Access-Control-Allow-Origin', origin);
    res.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.headers.set('Access-Control-Allow-Headers', 'Content-Type, X-Api-Key, Authorization');
    res.headers.set('Access-Control-Allow-Credentials', 'true');
  }
}

export async function proxy(req: NextRequest): Promise<NextResponse> {
  const origin = req.headers.get('origin') ?? '';
  const isAllowed = isOriginAllowed(origin);

  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    const res = new NextResponse(null, { status: 204 });
    if (isAllowed) {
      res.headers.set('Access-Control-Allow-Origin', origin);
      res.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.headers.set('Access-Control-Allow-Headers', 'Content-Type, X-Api-Key, Authorization');
      res.headers.set('Access-Control-Allow-Credentials', 'true');
      res.headers.set('Access-Control-Max-Age', '86400');
    }
    return res;
  }

  // Auth guard: applies to all non-OPTIONS /api/* requests unless public.
  // The system X-Api-Key, a personal access token, or a NextAuth session
  // cookie is sufficient. Per-endpoint gating lives in the handler layer via
  // `assertNamespaceAccess` and the role gates — this layer only proves the
  // caller is authenticated, not what they may touch.
  const pathname = req.nextUrl.pathname;
  if (!isPublicRoute(pathname)) {
    if ((await hasValidCredential(req)) === false) {
      const res = unauthorizedResponse();
      applyCorsHeaders(res, origin, isAllowed);
      return res;
    }
  }

  // Add CORS headers to actual responses
  const res = NextResponse.next();
  applyCorsHeaders(res, origin, isAllowed);
  return res;
}

export const config = {
  matcher: '/api/:path*',
};
