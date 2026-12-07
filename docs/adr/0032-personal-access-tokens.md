---
status: accepted
audience: engineers
last_reviewed: 2026-11-30
---

# ADR-0032: A personal access token is its user; the system key stays the system

- **Date:** 2026-11-30
- **Authors:** Krystian Zieliński (@krystianzielinski)
- **Amends:** [ADR-0002](./0002-firebase-auth-to-nextauth.md) §6, which listed
  per-user PATs as out of scope. They now exist; the rest of §6 (cookie for the
  browser, `PLATFORM_API_KEY` for machines) stands.
- **Coordinates with:** [ADR-0019](./0019-workspace-scoped-roles.md) /
  [ADR-0020](./0020-built-in-roles-and-default-workflow-access.md) — a token
  passes the same role gate its user does.
- **Part of:** epic #1728 (operate workflow runs headlessly), issue #1730.

## Context

The only machine credential is the global `PLATFORM_API_KEY`. It resolves to
`{ kind: 'apiKey', isSystemActor: true }`, which bypasses namespace checks,
`allowedRoles`, the workflow-manager floor and the assignee check. An outside
system can therefore approve every step or none: there is no way to let an
integration approve one step and not another, and nothing it does is
attributed to a person.

## Decision

**1. A personal access token resolves to the same caller as its user's
session.** `resolveCallerIdentity` builds `{ kind: 'user', uid, namespaces,
namespaceRoles, namespaceProcessRoles }` for a token exactly as for a session,
plus `tokenId`. Every existing gate — `assertNamespaceAccess`,
`assertCallerHoldsRole` / `allowedRoles`, the ADR-0020 floor, "claimed by
another user" — applies unchanged, because none of them can tell the two
apart. An integration bot is a regular user with a role grant and a token.
Who may approve a step stays defined in the workflow, not in the credential.

**2. The only narrowing is one optional workspace.** A token restricted to a
workspace sees only that membership (and the roles held there); unrestricted,
it reaches every workspace its user belongs to. The caller carries the
restriction as `restrictedTo`, so handlers that act on the user's own account
stay inside it too: `getMe` lists that workspace alone and bootstraps nothing,
`createNamespace` refuses, and self-service member handlers (leave, model
settings) 404 any other workspace. There are no per-token read/act
scopes in v1. A `scopes` column is reserved and written by nothing.

**3. `PLATFORM_API_KEY` keeps its meaning.** It stays the role-bypassing system
actor; nothing about it changes. Integrations that should be held to a step's
roles use a token.

**4. Format and storage.** `mf_pat_<32 random bytes, base64url>`. The plaintext
is returned once, by `POST /api/tokens`; the table `personal_access_tokens`
stores the SHA-256 of it (base64url, unpadded), a display prefix (`mf_pat_` +
four characters), name, optional `namespace`, optional `expires_at`,
`last_used_at` (written at most once an hour), `revoked_at`. A restricted
token is revoked when its workspace is deleted (the workspace row itself is
kept, [ADR-0035](./0035-deleted-workspace-is-a-tombstone.md)) — nulling
`namespace` would widen it.

**5. Carriers.** `Authorization: Bearer mf_pat_…` or `X-Api-Key: mf_pat_…`. The
second is what lets the CLI and MCP use a token unchanged
(`MEDIFORCE_API_KEY=mf_pat_…`). A presented token that is unknown, revoked or
expired is a 401 in both `proxy.ts` (`hasValidCredential`) and
`resolveCallerIdentity`; it never falls through to a session cookie riding the
same request.

**6. Managing tokens stays with the person.** `tokens.create` is session-only:
neither a token nor the system key can mint one. `tokens.revoke` refuses a
token caller (its own token included); a session revokes its own user's
tokens, and the system key revokes any token by id — the operator's answer to
a leak. `tokens.list` returns the caller's own tokens (the system key names a
`uid`) and never a hash.

**7. Audit.** An action through a token is recorded with `actorId` = the uid,
`actorType: 'pat'` and `tokenId`, so a decision made through an integration is
still that person's decision (`auditSignificance` treats it as one) and can be
traced to the credential. A run started with a token records the uid as
`triggeredBy`, whatever the client sent.

**8. Native build.** Node `crypto` and a Drizzle table, no new dependency.
Auth.js has no PAT feature; Better Auth's `@better-auth/api-key` needs the auth
migration tracked in #1729 first. The table maps onto its `apikey` model column
by column (`sha256_hash` → `key` in the same encoding, `token_prefix` →
`start`, `namespace` → `metadata`, `last_used_at` → `lastRequest`,
`revoked_at` → `enabled = false`, `scopes` → `permissions`), so that move
copies rows instead of re-issuing every token.

## Consequences

- An integration acting through a token can be refused a step it lacks the role
  for, with the same 403 a person in the UI would get.
- Revoking a token, or removing its user from a workspace, takes effect on the
  next request — membership and roles are read per request, not baked into the
  token.
- `PLATFORM_API_KEY` remains the way to act as the system; docs steer
  integrations to tokens.
- `pat` attribution covers the records handlers write and the ones the workflow
  engine writes for the same request (#1736): the engine's actor descriptor
  (`StepActor`) carries an optional `type: 'pat'` and `tokenId`, and a firing
  carries `tokenId`, so `instance.created`/`instance.started` of a run started
  through a token, and the step and `instance.completed` records of a task
  completed or a step retried through one, say `pat` with the token id. Absent
  a token the engine still writes `user`. The token is not stored on the
  instance, so records the engine writes later from stored state — an eval
  trial's `instance.created` — stay `user`.

## Considered alternatives

- **Scoped API keys (a capability, not a user).** Would need a second
  authorization model beside roles and a second answer to "who may approve
  this step". Rejected: the workflow already says who may act.
- **Better Auth `api-key` plugin now.** Blocked on a full Auth.js → Better Auth
  migration (#1729). The table is shaped to make the later move mechanical.
- **JWTs.** Cannot be revoked without a denylist, which is the table we built.
