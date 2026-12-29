---
status: partially superseded by 0036
audience: engineers
last_reviewed: 2026-07-28
---

# 0002 — Move authentication from Firebase Auth to NextAuth (Auth.js v5)

- **Status note:** shipped 2026-07-21; supersedes the 2026-06-16
  greenfield-uuid + remap draft, see §7. Deviations found during the cutover
  are marked **Shipped as** inline.
- **Date:** 2026-05-19 (reshaped 2026-06-16, 2026-06-29; implemented 2026-07-21)
- **Authors:** Marek Rogala (@marekrogala)
- **Reviewers:** Filip Stachura (@filipstachura), Paweł Przytuła (@przytu1)
- **Depends on:** [ADR-0001](./0001-firestore-to-postgres.md) (Postgres + Drizzle is the adapter target)
- **Coordinates with:** [ADR-0004](./0004-scoped-data-access-authorization.md) (the `CallerIdentity` this ADR resolves feeds the caller-set repository base from ADR-0004 — the carrier change is orthogonal to that shape, as [ADR-0005](./0005-headless-platform-api-ui-separation.md) already noted) and the headless Phase 1–4 auth boundary (`proxy.ts` + `lib/api-auth.ts`). The browser `Mediforce` client / `apiFetch` **stop attaching an `Authorization` header for same-origin `/api/*` calls** — the NextAuth httpOnly session cookie rides automatically (see §6). Tracked in [`docs/archive/headless-migration.md`](../archive/headless-migration.md).
- **Implementation plan:** [PLAN-0002.md](../archive/PLAN-0002.md)

## Context

Mediforce uses Firebase Auth for identity. Firebase Auth is a Google SaaS — it
cannot run on customer premises, which blocks the same pharma on-prem GTM that
motivates [ADR-0001](./0001-firestore-to-postgres.md). Pharma customers also
expect SSO via their corporate IdP (Microsoft Entra ID, Okta, Keycloak) and
Firebase Auth's OIDC integration is awkward — credentials still flow through
Google's identity layer.

Today's auth surface in Mediforce:

- Browser sign-in via `firebase/auth` SDK: Google OAuth popup + email/password.
- **Two-stage server-side ID-token verification** (the headless Phase 1–4
  boundary — there is no `middleware.ts`):
  1. `packages/platform-ui/src/proxy.ts` (`matcher: '/api/:path*'`) — coarse
     gate accepting **either** `X-Api-Key` (`hasValidApiKey`, server-to-server)
     **or** `Authorization: Bearer <Firebase ID token>`
     (`hasValidFirebaseToken`, verified via `jose` + Firebase JWKS). Proves the
     caller is authenticated, not what they may touch.
  2. `packages/platform-ui/src/lib/api-auth.ts` (`resolveCallerIdentity`) —
     per-route, re-verifies the Bearer via Admin SDK `verifyIdToken`, then
     loads workspace memberships from Postgres into `CallerIdentity`.
- The browser is today **just another Bearer client**: `lib/firebase-id-token.ts`
  → `lib/mediforce.ts` / `lib/api-fetch.ts` attach `auth.currentUser.getIdToken()`.
  This Bearer-in-browser shape is a Firebase-SDK artifact (client-first token
  minting), not a deliberate architectural goal; this ADR returns the browser
  to the standard same-origin cookie model (§6).
- Admin SDK `getAuth()` server-side for invites and user directory.
- **Custom claims** carry two distinct concepts: `role: 'admin'` (deployment
  superuser) and `roles: string[]` (process-domain functional roles).
- A flat `users/{uid}` Firestore doc holds `handle` (current Workspace),
  `mustChangePassword` and profile fields — no formal Zod schema.
- CLI / cron / scripts authenticate via a shared `PLATFORM_API_KEY` env. This
  path is **out of scope** for this ADR (Filip's work-in-progress on Personal
  Access Tokens covers it).

Domain terms — User, Workspace, Workspace member, **membership** (governance
level: `owner | admin | member`), **roles** (process-domain), deployment admin
— are defined in [`CONTEXT.md`](../../CONTEXT.md).

## Decision

Replace Firebase Auth with **NextAuth (Auth.js v5)**, backed by the Postgres
introduced in ADR-0001 via `@auth/drizzle-adapter`. Specifics:

1. **Library.** `next-auth@5` plus `@auth/drizzle-adapter`. Self-hosted, MIT,
   no SaaS in the path.

2. **Adapter target.** Drizzle, writing to the same Postgres database
   established by ADR-0001. New tables: `auth_users`, `auth_accounts`,
   `auth_sessions`, `auth_verification_tokens`. The Mediforce-side
   `user_profiles` table (already created by ADR-0001) keys by the same uid and
   owns domain fields. This **split** (auth tables vs domain profile) is the
   standard NextAuth pattern and keeps schema changes from the upstream library
   separated from Mediforce concerns.

   **Shipped as:** the four `auth_*` tables, plus the global `user_roles` table
   (§5). `user_profiles` was **not reshaped** — the planned `current_workspace`
   and `deployment_admin` columns were dropped from scope because nothing reads
   them (see §8); the table still carries only `uid` + `must_change_password`.

3. **Session strategy.** **Database sessions**, not JWT. Server-side
   revocation works in one HTTP round-trip; session create/destroy is a row
   we can audit; the per-request DB read is indexed (millisecond-scale) and
   negligible for our scale.

4. **Providers, env-gated and additive (MVP scope set 2026-06-16).** A single
   configuration ships providers, each enabled by an env var. The MVP ships
   **three**; magic-link is deferred:

   - **Google OAuth** (`GOOGLE_CLIENT_ID`) — parity with today's
     `signInWithPopup(googleProvider)`. The default for the current
     Mediforce user base.
   - **Password / email + password** (`ENABLE_PASSWORD_AUTH=true`) —
     real password auth (bcrypt-hashed in `auth_users`). A first-class,
     production-supported option (not demo-only) — it is also load-bearing
     for local dev, E2E, and air-gapped demos, replacing today's Firebase
     Auth emulator password users. **Implementation note (found during the
     cutover):** this is NOT an Auth.js Credentials provider. Auth.js
     refuses to combine a Credentials provider with the database session
     strategy (`UnsupportedStrategy`) and fails the entire `/api/auth/*`
     surface at config load when you try — Google included. Password
     sign-in is therefore its own route, `POST /api/auth/password-login`,
     which does the same bcrypt check and opens the same `auth_sessions`
     row, so §3's one-row revocation model still covers every provider. **Heavy password policy** (complexity,
     rotation, lockout, history) is **deferred to a future ADR** — built
     when a real password-in-production deployment needs 21 CFR-grade
     controls. The MVP provider is honest, not crippled, but minimal.
     **Shipped as (#1003):** the route carries an in-memory guessing
     budget from `platform-ui/src/lib/rate-limit.ts` — 50 attempts per
     client address (last `x-forwarded-for` hop) and 10 per email, each per
     15 minutes, every attempt counted. Past either cap it answers 429 with
     `Retry-After` before the user lookup and bcrypt, so a capped unknown
     email looks the same as a capped real one. This is a throttle, not the
     deferred lockout: nothing is persisted, and per-instance memory means a
     multi-instance deployment multiplies the caps.
   - **OIDC** (`OIDC_ISSUER` set) — pharma SSO to a customer's Keycloak /
     Entra / Okta / generic OIDC server. **One IdP per deployment**;
     mediforce is single-tenant per deployment so per-workspace IdPs are
     out of scope. **Included now but dormant**: it is ~15 lines of
     env-gated config that ship even with no IdP wired. Real per-customer
     integration (client registration, callback URL, claim mapping,
     end-to-end test against the customer's IdP) happens when a customer
     lands; the MVP at most carries one smoke test against a local Keycloak.
     Shipped now because it *is* the on-prem SSO GTM story and costs almost
     nothing dormant.
   - **Email magic link** — deferred at cutover, **now implemented** post-cutover
     (`ENABLE_MAGIC_LINK`). See the 2026-07-23 addendum at the end of this ADR.

4a. **Email-domain allowlist (decision 2026-06-16).** A deployment-level
   `ALLOWED_EMAIL_DOMAINS` env (comma-separated, e.g. `appsilon.com`) is
   enforced in the NextAuth `signIn` callback across **all** providers: a
   sign-in whose `user.email` domain is not in the list is rejected; an unset
   value means no restriction. This is **not** optional polish — with Google
   enabled, *any* Google account on earth could otherwise sign in, so the
   allowlist is what closes that open door (staging restricts to
   `appsilon.com`; a customer deployment restricts to its domain, or relies on
   its OIDC IdP). It is a deployment-operator security policy (env var,
   boot-validated in `instrumentation-node.ts`), never a per-workspace in-app
   setting.

   **Shipped as:** the `signIn` callback in `auth.ts` does the allowlist gate
   and **nothing else**. The **personal-workspace bootstrap did not move here**
   (the pre-implementation plan, PLAN-0002 §6, proposed a transactional
   `ensureUserProfile` in this callback): it stayed the lazy, idempotent
   bootstrap in the `getMe` handler (`GET /api/users/me`), so handle generation
   lives in exactly one place and applies to every caller regardless of how the
   session was opened. The standalone password-login route (§4) repeats the
   same allowlist check itself, answering with the same 401 as a bad password
   so an anonymous caller cannot enumerate the allowed domains.

   **Amended 2026-09-07 by [ADR-0021](./0021-workspace-join-links.md) §5 — the
   allowlist is no longer the only thing that authorizes a sign-in.** The
   `signIn` callback now admits an email when its domain is allowlisted **OR**
   an admin deliberately seeded the account — `auth_users.invited_at`
   (migration 0048), which only `seedInvite` writes. An admin invite and a
   redeemed join link are authorizations in their own right, and this section
   was never meant to overrule one. The allowlist keeps doing the job it was
   introduced for: closing the door where *any* Google account on earth could
   self-register. It governs **self-service** sign-in; an admin's act of seeding
   governs the rest.

   Note the second term precisely: **seeded**, not "has an `auth_users` row".
   The adapter writes that row for every self-registered OAuth user, and the §7
   migration wrote one for every account it carried over, so a row-existence
   test would have quietly retired this section's other job — *evicting* the
   people at a domain by removing it from the list. The staging runbook uses it
   exactly that way. Nothing is backfilled, so no account the allowlist blocks
   today is admitted by the amendment.

   This also fixed a pre-existing defect. `inviteUser` never consulted
   `ALLOWED_EMAIL_DOMAINS` but sign-in did, so an admin could invite
   `alice@external.com`, `seedInvite` would write her rows and the activation
   email would go out — and every route she could reach with that link rejected
   her. The invite succeeded and the account was unusable.

   All four sign-in paths now apply one shared, named rule —
   `isSignInAuthorized({ domainAllowed, invited })` in
   `platform-ui/src/lib/email-allowlist.ts`: this callback, the Email provider's
   `sendVerificationRequest`, `POST /api/auth/password-login`, and
   `POST /api/auth/resend-setup-link`. Previously each spelled the domain check
   out for itself, which is how the amendment could have been applied to one and
   missed on three. The `shouldSendMagicLink` helper this section spawned is
   gone: its `userExists` term answers a different question — can the adapter
   self-register? — which its caller now asks directly, and its domain term
   became this rule.

4b. **Account linking by verified email (decision 2026-06-29).** A Google
   sign-in whose email matches an existing `auth_users` row (a migration-seeded
   user, §7) **links automatically** onto that user — `allowDangerousEmailAccountLinking:
   true` set **on the Google provider only**. This is safe precisely because
   Google emails are verified and `ALLOWED_EMAIL_DOMAINS` (§4a) already gates
   the domain; it is what makes the seamless re-login work without a remap.
   **Never** enable it for an unverified-email provider (the "dangerous" case —
   account takeover). Today's explicit `pendingGoogleLink` password-link dance
   (sign in with password to attach a same-email Google account) is **dropped** —
   verified-email auto-link replaces it, and passwords are test-only anyway.

   **Still true after [ADR-0021](./0021-workspace-join-links.md) §5.** That
   amendment relaxes §4a's gate, not this one: auto-link is safe because Google
   *verifies* the email, and the second term §5 adds — an account an admin
   deliberately seeded, `auth_users.invited_at` — names exactly the seeded row
   this section links onto.

   **Amended 2026-12-29: opt-in for OIDC.** An invite creates the `auth_users`
   row first, so on an OIDC-only deployment an invited user's first sign-in
   failed with `OAuthAccountNotLinked`. `OIDC_LINK_VERIFIED_EMAIL=true` links it.
   A generic IdP does not promise verified emails, so with the setting on the
   `signIn` callback rejects every SSO sign-in whose `email_verified` claim is
   not `true`. Off by default.

5. **Role / claim resolution.** Firebase custom claims map onto three
   different storage locations:

   - `customClaims.role === 'admin'` → `user_profiles.deployment_admin: boolean`.
     **Shipped as: dropped** — no column was added and the claim is not carried
     anywhere. Nothing in the codebase read a deployment-admin flag; every
     "admin" check is `workspace_members` governance (§8). The seed script keeps
     the raw `customClaims.role` reachable in the Firebase export if a future
     feature needs it.
   - `customClaims.roles: string[]` → a **global** `user_roles(uid, role)` table
     (one indexed row per (user, role)). **These claims are global today and
     `getUsersByRole(role)` is called with no namespace context**
     (`workflow-engine.ts` escalation-notification targeting resolves a role to
     users across the whole deployment). A global table is the faithful port —
     the PG `UserDirectoryService` reads it with the same global semantics.
     _(Decision 2026-06-29: rejected the earlier draft's per-workspace
     `workspace_members.roles[]` — scoping role→user resolution to a workspace
     would silently change notification targeting, a **regression** dressed as
     a migration. Per-workspace functional roles can return later as a real
     product decision if asked.)_
   - Workspace governance (`owner | admin | member`) lives in the
     `workspace_members.role` column. The dedicated `membership` column
     name (to remove the naming collision with process-domain roles) is
     **deferred** — this cutover keeps migrations additive and does not
     rename the live column. The membership-vs-roles distinction remains
     a domain concept until the domain layer adopts the new column name.

6. **Auth boundary — cookie for the browser, key/token for machines.**
   The carrier splits cleanly by client kind, which is the industry-standard
   shape for a same-origin Next.js app whose `/api/*` routes are also consumed
   by non-browser clients (browser → cookie session; CLI / agents / MCP →
   API key or PAT). Concretely:

   - `hasValidFirebaseToken()` in `proxy.ts` is **replaced** by a NextAuth
     session-cookie check. The browser carries NextAuth's
     `authjs.session-token` httpOnly cookie (`__Secure-`-prefixed over https);
     no `Authorization` header on same-origin `/api/*` calls. Under the
     database strategy the cookie value **is** the `auth_sessions.session_token`
     verbatim, so both `proxy.ts` and `resolveCallerIdentity` resolve it with a
     single indexed lookup (`resolveSessionUserId`) rather than calling
     `auth()`.
   - `hasValidApiKey()` in `proxy.ts` (the `PLATFORM_API_KEY` path) **stays
     untouched** — out of scope of this ADR. Per-user PATs, deferred here,
     landed in [ADR-0032](./0032-personal-access-tokens.md): the gate is now
     `hasValidCredential()` (system key, PAT, or session).
   - `lib/api-auth.ts` `resolveCallerIdentity` resolves `uid` from the
     NextAuth session instead of `verifyIdToken(Bearer)`; the
     membership-load-into-`CallerIdentity` tail is unchanged.
   - `lib/firebase-id-token.ts`, and the `Authorization`-attaching paths in
     `lib/mediforce.ts` / `lib/api-fetch.ts`, are deleted — the same-origin
     cookie rides automatically.

   **Same-origin assumption (decision 2026-06-16).** The target post-Firebase
   deployment is a single self-hosted Next.js server (one origin for UI + API);
   cookie sessions are the natural fit. The current `proxy.ts` CORS allowlist
   + `*.hosted.app` pattern is a Firebase Hosting artifact that retires with
   the Firebase exit. If a real cross-origin front (separate mobile / partner
   SPA) ever lands, reconcile then via a same-site reverse proxy (preferred)
   or `SameSite=None; Secure` cookies + a strict CORS allowlist — not by
   reverting the browser to Bearer.

7. **Existing-user migration — keep the uid, no remap (decision 2026-06-29).**
   The Firebase uid is already the **canonical, opaque user id** stored as
   `text` across the whole schema (`user_profiles.uid` PK, `workspace_members.uid`
   PK, `workspaces.linked_user_id`, `{human_tasks,cowork_sessions,handoff}.assigned_user_id`,
   `process_instances.created_by`, `audit_events` actor, `task_attachments.uploaded_by`).
   Nothing parses a user id as a `uuid`. So `auth_users.id` **is the existing
   Firebase uid** (the `@auth/drizzle-adapter` schema must declare `id` as
   `text`, **not** `uuid` — the only impl constraint), and **every reference
   stays valid with zero data rewrite**:

   - **Structural changes ship as Drizzle migrations** (create `auth_*`;
     create the global `user_roles` table). Migrations stay **purely
     additive** — the `workspace_members` `role` → `membership` rename is
     **deferred**, not part of this cutover. The uid columns are **not**
     touched, and the planned
     `user_profiles` reshape was dropped (§2, §8).
   - **Migration = a tiny one-time seed**, not a remap: a script reads the
     Firebase Auth user list and inserts one `auth_users` row per existing user
     (`id = uid`, `email`, `name`, `email_verified`) so a Google sign-in **links
     by verified email** (§4b) onto the pre-existing uid. It also seeds
     `user_roles` from today's `customClaims.roles`. No uid columns rewritten,
     no mapping table, no `audit_events`/`human_tasks`/… churn.

     **Shipped as** `scripts/migrate-firebase-auth-to-postgres/seed-user-roles.ts`,
     reading a `firebase auth:export` JSON file rather than calling `listUsers`
     — the cutover deleted every Firebase Admin dependency from the repo, so
     the operator produces the export with the Firebase CLI and passes its path.
     It is dry-run by default. `user_profiles.deployment_admin` is **not**
     seeded: the column was never added (§5).
   - New users created after cutover get an adapter-generated `uuid` id —
     mixed id shapes (Firebase strings + uuids) are harmless: both are opaque
     `text`, no consumer cares.
   - Passwords are not migrated (Firebase scrypt is proprietary; passwords are
     test-only today). Email/password users reset if they want one — **not
     forced** (§ password ceremony).

   _(Decision 2026-06-29, after grilling: **supersedes** the 2026-06-16
   greenfield-uuid + remap-script plan. Keeping the uid was judged the
   simpler-correct move — the uuid was cosmetic and the remap rewrote ~8
   columns for no functional gain. This also **supersedes the "remap
   uploaded_by to fresh uuids" line in [ADR-0003](./0003-remove-firebase-storage.md)
   §5** — `uploaded_by` simply stays the Firebase-uid `text` it already is.)_

8. **Cutover — two PRs, no dual-run (decision 2026-06-29).** Auth is atomic —
   you cannot half-authenticate — so there is no dual-backend window, no
   `AUTH_BACKEND` flag, no parallel Firebase/NextAuth CI matrix, no
   rollback-to-Firebase scaffolding. With no production to protect (§7) the
   only cost of a bad cutover is "log in again," and the e2e auth-setup (now on
   NextAuth) exercises the whole login→session→API flow in CI before deploy;
   rollback is a redeploy. The work splits at a natural seam:

   - **PR1 — user-management off Firebase-admin (additive, non-breaking).** The
     global `user_roles` table + PG `UserDirectoryService` + PG invite impl,
     behind the existing ports; one-time seed of `user_roles` from current
     Firebase claims so `getUsersByRole` notifications keep working. Firebase
     stays the auth source. De-risks PR2 by pulling role/directory complexity
     out of the cutover.
   - **PR2 — NextAuth atomic cutover.** `auth_*` tables + Google OAuth +
     the password-login route + text-id drizzle adapter +
     `resolveCallerIdentity`→cookie + client rewrite + login page + the §7
     user seed on staging + e2e auth-setup → NextAuth + delete Firebase Auth /
     firebase-admin / emulator. Gate: `grep firebase/auth → 0`.

     **Shipped as one PR with PR1.** PR1 alone is not mergeable in isolation:
     it moves the user directory to Postgres while Firebase is still the auth
     source, so nothing exercises the new tables until the cutover lands.

     **`user_profiles` was NOT reshaped.** The planned `deployment_admin` /
     `current_workspace` columns were dropped from scope: nothing in the
     codebase reads a deployment-admin flag (every "admin" check is
     `workspace_members` governance) and the current workspace is URL-driven.
     The session therefore carries `user.id` + `user.roles` and nothing else.
     Add the column when a feature needs it.

   A dual-run window (`resolveCallerIdentity` accepting both a Firebase Bearer
   and a NextAuth cookie at once) was **considered and rejected**: ADR-0003's
   migrate-before-flip protected data that would *vanish*; auth has no
   equivalent data-loss risk, so the dual-path scaffolding (plus a teardown PR,
   plus a wider security surface) buys nothing here.

   **Lands after ADR-0003** (storage) so client-direct uploads do not break
   when the Firebase Auth session disappears — see ADR-0003 §5.

## Considered alternatives

- **Stay on Firebase Auth.** Rejected — blocks pharma on-prem, blocks SSO
  story.
- **Lucia.** Lighter, but loses NextAuth's mature provider library (Entra,
  Okta, generic OIDC are 10 lines of config each). Ecosystem smaller, more
  code we own.
- **Ory Kratos.** Separate Go service, separate DB, separate operations.
  Overkill for a single-app installation.
- **Clerk / WorkOS / Auth0 / Stytch.** SaaS — same on-prem block as
  Firebase. Rejected.
- **Keycloak run-our-own.** A separate Java service we'd operate. Some
  pharma customers run Keycloak themselves; we connect to *theirs* via the
  OIDC provider above rather than running ours.
- **NextAuth with JWT sessions.** Simpler operationally (no session
  table), but loses immediate server-side revocation. Pharma cares.
  Rejected.

## Consequences

- Pharma on-prem deployment unblocked on the auth side.
- One codebase / one configuration covers demo, staging, customer pharma
  deployments — different deployments enable different providers via env.
- Session revocation is immediate (deactivate a user → next request 401).
- Auth state lives in our Postgres — visible in our backups, audit log,
  monitoring.
- We own more auth surface than before: email verification, magic link
  flow, password policy (if enabled), account recovery. NextAuth handles
  the heavy lifting; we own the configuration.
- The currently-undocumented `users/{uid}` Firestore shape gets a real
  schema (`auth_users` + `user_profiles`).

## Enterprise / pharma fit

- **SSO via the customer's IdP** is config-only: `OIDC_ISSUER` /
  `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` set, callback URL registered with
  the IdP, done.
- **No SaaS in the auth path** when the customer uses OIDC against their
  IdP — credentials never leave their infrastructure.
- **Audit trail** — every session create/destroy is a row we control. Add
  per-event audit rows in callbacks (`signIn`, `signOut`) if the customer
  asks.
- **21 CFR Part 11**: access control is auditable, sessions are revocable,
  user lifecycle is transparent.
- **Demo simplicity** — a `docker-compose up`, click "Sign in with Google"
  (or pre-seed a password user) and you're in. No external Firebase
  project required.

## Out of scope

- **CLI / API key auth** — `PLATFORM_API_KEY` stays the system actor (§6);
  personal access tokens landed in
  [ADR-0032](./0032-personal-access-tokens.md).
- **2FA / TOTP / WebAuthn passkeys** — future ADR. NextAuth v5 has no
  built-in 2FA; we'd add `@simplewebauthn` for passkeys and/or
  `otplib` for TOTP. Trigger: first pharma customer asks.
- **SCIM** — automatic user provisioning from customer IdP. Future ADR
  when a customer with >100 users asks.
- **Federated logout / single sign-out** — supported by NextAuth for OIDC
  but needs wiring. Future ADR.
- **Firebase Auth password hash migration** — **not done.** Legacy Firebase
  passwords are not carried over; existing users are re-invited via the
  activation-link flow (they set a fresh password) and magic-link gives
  password-only users a first-password / recovery path.

## Open questions for review

(None blocking. All review questions resolved in the 2026-06-16 grilling —
see below.)

### Resolved during the 2026-06-16 grilling

- **OIDC scope.** Resolved: one IdP **per deployment** (single-tenant model),
  and **included now but dormant** (env-gated, real integration per-customer
  later). See §4.
- **Password provider.** Resolved: **production-supported, not demo-only**,
  env-gated; also the dev/E2E/demo auth path. Heavy 21 CFR password policy
  deferred to a future ADR. See §4.
- **Session strategy.** Resolved: **`database`** (immediate revocation +
  audit; near-free given the Drizzle adapter is present for account linking
  anyway). See §3.
- **Email-domain allowlist.** Added: `ALLOWED_EMAIL_DOMAINS` enforced in the
  `signIn` callback — mandatory in spirit once Google is on. See §4a.
- **Magic-link provider.** Deferred at cutover; implemented post-cutover
  (`ENABLE_MAGIC_LINK`). See §4 and the 2026-07-23 addendum.

- **Auth carrier (browser → API).** Resolved: cookie-native, same-origin
  (decision §6). The browser uses the NextAuth httpOnly session cookie;
  machines keep `X-Api-Key` / PAT. Reconciled with the headless `proxy.ts`
  + `api-auth.ts` boundary that did not exist when this ADR was drafted.
- **Cutover sequencing.** Moot: ADR-0001 already landed (Postgres cutover
  completed 2026-05-31, PR #534). Mediforce now runs on Postgres + Firebase
  Auth — exactly the stable hybrid this ADR's §8 assumed. ADR-0002 is the
  next cutover; no bundling question remains.

## Addendum (2026-07-23) — first-password delivery

The staging cutover landed first-password delivery as a deliberate follow-up
(issues #1001, #1002). This addendum records that decision.

### The problem

A pure password-only user (no Google, no existing session) had no way to obtain
a FIRST password after the cutover: `set-password` needs a session, and the
seed-based invite writes no password hash — a chicken-and-egg dead end
(#1001 recovery, #1002 invite dead-end). Existing Firebase password users are in
the same position after the cutover: their credential did not move, so they get a
fresh password through the same first-password paths below.

### First-password delivery via magic-link (implemented)

Enable the **Auth.js Email provider** (`ENABLE_MAGIC_LINK`, reusing the
`auth_verification_tokens` table and the configured Mailgun/SMTP sender). Unlike
Credentials, the Email provider is fully compatible with the `database` session
strategy — it mints the same `auth_sessions` row + cookie as Google, so
revocation (§3) is unchanged. The link is gated: it is sent **only** to an
address that already belongs to an `auth_users` row on an allowlisted domain
(no self-registration; a miss returns silently for anti-enumeration). After
signing in, the user sets a first password via the existing
`POST /api/users/set-password`. This closes #1001 and #1002 with one provider.

Chosen over an invite-minted one-time set-password link (narrower, still custom
token plumbing) and admin-initiated reset (no self-service recovery).

### Firebase passwords are not migrated

Legacy Firebase scrypt passwords are **not** carried over. Existing users are
re-invited via the activation-link flow (invite onboarding, below) and set a
fresh password; magic-link is the recovery path for password-only users.

## Addendum (2026-07-24) — invite onboarding

The cutover removed the Firebase create-user-with-temp-password flow (`seedInvite`
writes no password), which stranded a password-only invitee with no first-login
path. The Force-Password-Change plumbing (`user_profiles.must_change_password`,
`/change-password`, `clearMustChangePassword`) survived the cutover but nothing
triggered it. This addendum wires invite onboarding onto it.

### The flow
An invite to a **pending** invitee (no session, no password) now:
1. seeds the `auth_users` row + membership (unchanged), and sets
   `must_change_password = true` — the **credential-setup gate**.
2. sends an **activation email**: a one-time link `…/api/auth/callback/email?
   callbackUrl=/change-password&token=…&email=…`.
3. clicking it mints the same `auth_sessions` row + cookie as any provider and
   lands on `/change-password`, which — because there is no existing hash —
   renders "Create your new password" (no current-password field) and, on set,
   clears the gate and continues into the workspace.

### Decisions
- **`must_change_password` is kept (not renamed).** It is the pure "block until a
  credential exists" gate. The create-vs-change distinction (copy + the
  re-authentication rule on `set-password`) already branches on `hasPassword`,
  not on this flag — so the flag is not overloaded, it is just the gate.
- **Two token kinds, one table/callback.** The invite **activation link** is
  minted server-side (`mintVerificationToken`) with a **7-day** `expires` — people
  act on invites over days. The login **magic-link** keeps the Email provider's
  **15-minute** `maxAge` — a login link must be short-lived. Both live in
  `auth_verification_tokens` and go through the same `/api/auth/callback/email`;
  the callback honours each row's own `expires`. `mintVerificationToken`
  replicates Auth.js's `sha256(token + AUTH_SECRET)` hashing so the existing
  callback accepts our rows — pinned by a test that drives the real callback.
- **Registration is decoupled from login-page display.** The Email provider is
  registered whenever email is configured (it powers invite activation links),
  **independent of `ENABLE_MAGIC_LINK`**, which now only controls whether the
  login page offers "Email me a sign-in link" (surfaced by
  `/api/auth/magic-link-login`). So **invite onboarding works even with login
  magic-link off**.
- **Email choice branches on `isInvitePending`, not `isExisting`.** A user
  invited earlier who never activated is `isExisting === true` but still pending —
  they must get the activation link, not the "added to a workspace" notice.
- **Expired activation link** → the styled `/login` error page
  (`?error=Verification`). Recovery paths, in order of self-sufficiency:
  1. **Self-service resend** — `POST /api/auth/resend-setup-link` (public, on the
     login page): a pending invitee re-requests their own fresh 7-day activation
     link. Works **independent of `ENABLE_MAGIC_LINK`** and needs no admin.
     Anti-enumeration: identical response whether or not the address is a pending
     invitee; the link is sent only to a pending, allowlisted account.
  2. Admin **resend-invite** — issues a fresh link and re-asserts the gate.
  3. Login magic-link (if enabled) or a Google-domain sign-in.

### Deferred (issue #1048)
Global enforcement and the federated-account exemption — resolved by the
[addendum (2026-12-08)](#addendum-2026-12-08--forced-password-change-enforcement)
below.

### Deferred (no issue yet)
- Rate-limiting on the activation / magic-link / resend-setup-link sends (spam
  protection). **This was once listed under #1048 and is not in it** — that
  issue's body covers only the forced-password-change guard and the Google
  exemption, and the sibling #1003 covers password-login rate limiting only.
  [ADR-0021](./0021-workspace-join-links.md) §6 shipped a shared keyed limiter
  (`platform-ui/src/lib/rate-limit.ts`) and applied it to `/api/join/*`;
  applying the same limiter to these three sends is the remaining work and
  needs an issue of its own.

## Addendum (2026-12-08) — forced-password-change enforcement

Resolves the two items deferred under issue #1048 above, and records how the
gate meets a forgotten password.

### Decisions
- **One client guard at the root, every page.** `ForcedPasswordChangeGuard`
  (`platform-ui/src/components/forced-password-change-guard.tsx`) is mounted in
  the root layout inside `Providers`, replacing the `(app)`-only redirect.
  Google sign-in lands on `/` and magic link on `/workspace-selection`, both
  outside `(app)`, so the old redirect let a gated user past. A gated user on any
  page other than `/change-password`, `/login` or `/test-login` is sent to
  `/change-password` and the page is not rendered. A guard in the server proxy
  was rejected: every navigation would pay a DB query, and it would duplicate the
  flag logic `GET /api/users/me` owns.
- **`/api` is not blocked for a gated user.** The flag is a credential-setup
  gate, not authorization — the session is already authenticated, and blocking
  would put `/change-password`'s own calls at risk.
- **A linked federated identity exempts the user, by projection.** `GET
  /api/users/me` returns `mustChangePassword: false` when the user has an
  `auth_accounts` row (Google, or customer-SSO OIDC) — the same projection as
  password auth off (#1109). The stored flag is left alone: projecting needs
  no hook into the Auth.js `linkAccount` event, which clearing at link time
  would. Auth.js email sign-in writes no `auth_accounts` row, so a magic-link-only
  user stays gated.
- **Forgotten password: magic-link recovery**, as the 2026-07-23 addendum
  decided; admin reset stays rejected. Magic link recovers access, not the
  password: a user who forgot an existing password signs in by magic link, but
  replacing that password still needs `currentPassword` (the re-authentication
  rule), so only an API-key caller of `set-password` can overwrite it. The gate
  never meets that rule: every path that arms the flag — `seedMemberAndNotify`,
  `resendInvite`, `/api/auth/resend-setup-link` — arms it only for a pending
  invitee (`isInvitePending`: no session, no `auth_accounts` row, no password
  hash), so a gated user has no hash to be asked for.
