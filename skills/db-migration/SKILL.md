---
name: db-migration
description: Changes the Postgres schema safely — edits the Drizzle schema, writes and applies the migration, and checks it against existing data. Use when adding or changing a table, column, index or constraint.
metadata:
  version: "1.0"
---

# Database migration

Migrations run once, on real data, before the new app starts — a migration
that fails in production stops the deploy (`migrate` is an init container in
`docker-compose.prod.yml`). Treat the SQL as code that cannot be rolled back.

## Steps

```bash
# 1. edit packages/platform-infra/src/postgres/schema/*.ts
# 2. hand-write src/postgres/migrations/NNNN_*.sql and append its
#    meta/_journal.json entry (idx, tag, `when` after the previous entry)
pnpm db:migrate    # 3. applies locally (pnpm dev also runs it)
```

`pnpm db:generate` fails on a `meta/` snapshot collision (snapshots stop at
0025), so every migration from 0026 on is hand-written. Commit the `.sql` and
`_journal.json` together. Nothing diffs the schema `.ts` against the SQL —
check by hand that they describe the same columns, indexes and constraints.
`DATABASE_URL` must be set; it never defaults, so it can't hit a tunnel by accident.

## Ask before merging

- **Existing rows.** A new `NOT NULL` column on a populated table needs a
  default or a backfill in the same migration. Test against real data:
  `python3 scripts/db-pull-staging.py <staging-ip>` clones staging locally.
- **The old app still runs.** The new schema must work with the previous
  release's code for the length of a deploy: add first, drop in a later release.
- **Locks.** An index on a large table, or a type change that rewrites it, locks
  writes for its duration.
- **Never edit an applied migration.** Write a new one.
- **Scoping.** A new namespaced table gets the namespace column and is read
  through caller-scoped repositories (ADR-0004).

## Number collision after rebase

Two branches both take the next free `NNNN`. If main got there first,
rebase, then renumber your hand-written `.sql` and its journal entry to the next
free `NNNN` (`idx`, `tag`, and a `when` after main's last entry) so the journal
stays in order. A duplicate `idx` in `_journal.json` is the giveaway.
Local `applying migrations...undefined` → `python3 scripts/dev-db-journal.py`.

## Test

The repository change behind the column gets an L3 API test (`/new-test`).
Inspect what was applied with the ledger query in `docs/start/postgres-local-dev.md`.
