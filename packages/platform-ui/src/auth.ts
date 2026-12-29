import NextAuth from 'next-auth';
import type { NextAuthConfig } from 'next-auth';
import type { Provider } from 'next-auth/providers';
import type { Adapter } from 'next-auth/adapters';
import { DrizzleAdapter } from '@auth/drizzle-adapter';
import Google from 'next-auth/providers/google';
import {
  getSharedPostgresClient,
  authUsers,
  authAccounts,
  authSessions,
  authVerificationTokens,
  getUserRoles,
  recordSignIn,
  recordSignInAuditEvent,
  resolveEmailSenderFromEnv,
  authUserWasInvited,
  findPasswordCredentialByEmail,
} from '@mediforce/platform-infra';
import type { Database } from '@mediforce/platform-infra';
import { parseAllowedDomains, isEmailDomainAllowed, isSignInAuthorized } from '@/lib/email-allowlist';
import { buildMagicLinkEmail } from '@/lib/magic-link-email';

/**
 * NextAuth (Auth.js v5) — the single source of truth for authentication after
 * the Firebase Auth exit (ADR-0002 §1, PLAN-0002 §2.1).
 *
 * Providers are env-gated and additive (ADR-0002 §4): Google OAuth and a
 * dormant OIDC provider for pharma SSO. Password sign-in (dev / E2E /
 * air-gapped demos) does NOT live here — Auth.js rejects a Credentials provider
 * under the database session strategy, so it is its own route,
 * `/api/auth/password-login`, opening the same `auth_sessions` row.
 * Sessions are `database`-strategy (ADR-0002 §3)
 * so revocation is a single row delete; the httpOnly session cookie carries the
 * `auth_sessions.session_token` verbatim, which `proxy.ts` and
 * `resolveCallerIdentity` resolve to a uid via `resolveSessionUserId`.
 */

function buildAdapter(): Adapter {
  const { db } = getSharedPostgresClient();
  return DrizzleAdapter(db, {
    usersTable: authUsers,
    accountsTable: authAccounts,
    sessionsTable: authSessions,
    verificationTokensTable: authVerificationTokens,
  });
}

const SSO_PROVIDER_ID = 'customer-sso';

/** ADR-0002 §4b: opt-in linking of an SSO sign-in onto the account already
 *  holding its email. The `signIn` callback then requires a verified email. */
function linksVerifiedSsoEmail(): boolean {
  return process.env.OIDC_LINK_VERIFIED_EMAIL === 'true';
}

/** Exported for unit tests that exercise the magic-link `sendVerificationRequest`
 *  glue (gate + email build + send) without a live Auth.js request. */
export function buildProviders(db: Database): Provider[] {
  const providers: Provider[] = [];

  if (process.env.GOOGLE_CLIENT_ID) {
    providers.push(
      Google({
        clientId: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        // ADR-0002 §4b: link onto a migration-seeded user with the same
        // (verified) email. Safe ONLY because Google verifies emails and
        // ALLOWED_EMAIL_DOMAINS gates the domain. NEVER enable this on an
        // unverified-email provider (account-takeover).
        allowDangerousEmailAccountLinking: true,
      }),
    );
  }

  // Password sign-in lives in `/api/auth/password-login`, not here — see the
  // module docblock.

  // Email (verification-token) provider (ADR-0002 §4). This is the shared
  // Auth.js infra powering BOTH invite-activation links and (optionally) login
  // magic-links: registering it mounts `/api/auth/callback/email` and the
  // verification-token machinery the invite flow mints against. Whether the
  // login PAGE offers "Email me a sign-in link" is a separate display concern
  // (`ENABLE_MAGIC_LINK`, surfaced by `/api/auth/magic-link-login`) — it does
  // NOT gate registration here.
  //
  // Fully compatible with database sessions: it mints the same `auth_sessions`
  // row + cookie as Google. After signing in the user sets a first password via
  // `POST /api/users/set-password`.
  //
  // `resolveEmailSenderFromEnv()` returns `null` when email is disabled
  // (`MEDIFORCE_DISABLE_EMAIL`) — a deployment with no email simply gets no
  // Email provider (invites and magic-links both need email to work). A
  // misconfiguration throws from within the resolver (loud, on purpose).
  const resolvedEmail = resolveEmailSenderFromEnv();
  if (resolvedEmail !== null) {
    providers.push({
      id: 'email',
      type: 'email',
      name: 'Email',
      from: resolvedEmail.from,
      // 15-minute link validity.
      maxAge: 60 * 15,
      async sendVerificationRequest(params: { identifier: string; url: string }) {
        const { identifier, url } = params;
        // Two gates, answering different questions (ADR-0002 §4, amended by
        // ADR-0021 §5):
        //   1. Account-creation. The Email provider would otherwise let ANY
        //      address request a link, and the adapter would self-register a
        //      new `auth_users` row on callback. Only an address that already
        //      belongs to a user gets one minted.
        //   2. Sign-in authorization — the same two-term rule every other
        //      provider applies. An existing account is not automatically
        //      entitled to a link: someone evicted by a domain being dropped
        //      from the allowlist must not be able to mail themselves back in.
        // On a miss we return WITHOUT sending and WITHOUT throwing, so the UI
        // shows the same "check your email" either way (anti-enumeration).
        const credential = await findPasswordCredentialByEmail(db, identifier);
        if (credential === null) return;
        const authorized = isSignInAuthorized({
          domainAllowed: isEmailDomainAllowed(
            identifier,
            parseAllowedDomains(process.env.ALLOWED_EMAIL_DOMAINS),
          ),
          invited: await authUserWasInvited(db, identifier),
        });
        if (authorized !== true) return;
        const { subject, text, html } = buildMagicLinkEmail(url, resolvedEmail.senderName);
        await resolvedEmail.send({ to: [identifier], subject, text, html });
      },
    } as Provider);
  }

  if (process.env.OIDC_ISSUER) {
    providers.push({
      id: SSO_PROVIDER_ID,
      name: process.env.OIDC_DISPLAY_NAME ?? 'Sign in with SSO',
      type: 'oidc',
      issuer: process.env.OIDC_ISSUER,
      clientId: process.env.OIDC_CLIENT_ID,
      clientSecret: process.env.OIDC_CLIENT_SECRET,
      allowDangerousEmailAccountLinking: linksVerifiedSsoEmail(),
    });
  }

  return providers;
}

/**
 * Built per request, not at module load: `next build` collects page data for
 * `/api/auth/[...nextauth]` with no database around, and opening the Postgres
 * client eagerly fails the production build.
 */
export function buildAuthConfig(): NextAuthConfig {
  const { db } = getSharedPostgresClient();
  return {
    adapter: buildAdapter(),
    session: { strategy: 'database' },
    trustHost: true,
    // Route Auth.js's built-in error page (e.g. an expired/used magic link,
    // `?error=Verification`) back to our styled login page instead of the
    // unstyled default; `friendlyOAuthError` renders the message on-brand.
    pages: { signIn: '/login', error: '/login' },
    providers: buildProviders(db),
    callbacks: {
      async signIn({ user, account, profile }) {
        // First, because no later term may admit an address the IdP does not
        // vouch for: Auth.js links by email right after this callback.
        if (
          account?.provider === SSO_PROVIDER_ID
          && linksVerifiedSsoEmail()
          && profile?.email_verified !== true
        ) {
          return false;
        }
        // Sign-in authorization is two-term (ADR-0021 §5, amending ADR-0002
        // §4a) — the rule itself lives in `isSignInAuthorized`, which is also
        // where the reasoning for each term is written down.
        //
        // Personal-workspace bootstrap is NOT done here — it stays the lazy,
        // idempotent `GET /api/users/me` bootstrap (get-me handler), so the
        // handle-generation logic lives in exactly one place.
        const domainAllowed = isEmailDomainAllowed(
          user.email,
          parseAllowedDomains(process.env.ALLOWED_EMAIL_DOMAINS),
        );
        // Skip the lookup when the domain already settles it — the common case
        // on every deployment, and the callback is on the sign-in hot path.
        if (domainAllowed === true) return true;
        return isSignInAuthorized({
          domainAllowed,
          invited: await authUserWasInvited(db, user.email),
        });
      },
      async session({ session, user }) {
        // Explicit allowlist — NEVER spread `user`, which carries `passwordHash`.
        session.user.id = user.id;
        session.user.roles = await getUserRoles(db, user.id);
        return session;
      },
    },
    events: {
      // Fires once per sign-in, unlike the `session` callback which runs on
      // every session read — see `recordSignIn`.
      async signIn({ user, account }) {
        if (typeof user.id !== 'string') return;
        await recordSignIn(db, user.id);
        // Auth.js v5's signIn event never receives the request object, so
        // IP/user-agent aren't capturable here — the provider name (real,
        // not guessed) is what stands in for "how" on the Users tab.
        // Fire-and-forget: this is Monitoring telemetry, not part of the
        // sign-in contract — a transient DB hiccup here must not fail an
        // otherwise-successful login.
        void recordSignInAuditEvent(db, {
          uid: user.id,
          method: { kind: 'oauth', provider: account?.provider ?? 'unknown' },
        }).catch(() => {});
      },
    },
  };
}

export const { auth, handlers, signIn, signOut } = NextAuth(() => buildAuthConfig());
