# @mediforce/platform-infra

The implementations behind `platform-core`'s interfaces: Postgres repositories
(Drizzle over the `postgres` driver), the NextAuth session store and auth
records, email delivery, secret encryption, the filesystem blob store for run
artefacts, and the model-registry sync jobs.

`platform-core` says what a `ProcessRepository` must do; this package is the one
that talks to a database about it. Nothing here is imported for its types —
consumers depend on the interface and receive an instance, wired in
`platform-api`'s composition root ([architecture](../../docs/concepts/architecture.md#package-layers)).

## Rules

**This package does not know about workflows.** It depends on `platform-core`
and nothing else internal — not `workflow-engine`, not `agent-runtime`. Business
logic that needs a repository belongs in a `platform-api` handler; putting it
here inverts the layering and makes it unreachable from the CLI.

**Constructor injection, no singletons.** A repository takes its database client
as an argument. This is what lets a handler test run against a throwaway
database and keeps request scoping honest — a module-level connection would
quietly outlive the request that made it.

**Migrations are forward-only and immutable once merged.** Add
`src/postgres/migrations/NNNN_description.sql`; never edit one that has run
anywhere. Deployed environments replay the directory in order, so an edited
file means two databases that disagree about what schema `0037` produced.

**A secret is stored as a hash, never as itself.** `PostgresJoinLinkService`
([ADR-0021](../../docs/adr/0021-workspace-join-links.md)) writes only the
SHA-256 of a join token, so `find` and `claim` take a hash. `claim` is the one
place `uses` is incremented, and it takes the row `FOR UPDATE` before checking
the cap — without that, two attendees redeeming the last seat both succeed.
`PostgresPersonalAccessTokenRepository`
([ADR-0032](../../docs/adr/0032-personal-access-tokens.md)) follows the same
rule, and a workspace-restricted token is revoked when its workspace is deleted
rather than nulled — a NULL `namespace` means "every workspace".

The exception proves the rule: `PostgresWebhookRepository`
([ADR-0033](../../docs/adr/0033-outbound-event-webhooks.md)) encrypts a signing
secret with `secrets-cipher` because every delivery signs with the plaintext.
`claimDue` leases due rows (`FOR UPDATE SKIP LOCKED`, then pushes
`next_attempt_at` past the lease) so two drains never send one attempt twice.

## Model registry sync

`syncFromOpenRouter` reads the public catalogue (`/api/v1/models`, pricing and
capabilities) and the rankings feed (`/api/frontend/v1/rankings/performance`,
request counts); a rankings failure is logged and the catalogue still lands.
Nobody triggers it by hand: `syncRegistryIfStale` runs it once the registry is
24h old, from `getPlatformServices()` (every deploy) and the cron heartbeat
(`/api/cron/heartbeat`, installed by [`scripts/cron-jobs.py`](../../scripts/cron-jobs.py)),
which keeps a long-undeployed estate current. `mediforce model sync` forces one.
`ENABLE_MODEL_SYNC=false` turns off only the unattended path — for an estate
with no route to openrouter.ai, and for E2E servers, whose registry must stay
the seeded fixture.

## Testing

`src/**/__tests__/` runs against a real Postgres — these prove the storage
backend, so they need `DATABASE_URL` pointed at a local database
([`docs/start/postgres-local-dev.md`](../../docs/start/postgres-local-dev.md)).
