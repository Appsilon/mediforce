---
name: db-migration
description: Changes the Postgres schema safely — edits the Drizzle schema, generates and applies the migration, and checks it against existing data. Use when adding or changing a table, column, index or constraint.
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
# 2. hand-write src/postgres/migrations/NNNN_*.sql + a meta/_journal.json entry
#    whose `when` is above the previous one (db:generate stops on a meta/
#    snapshot collision; snapshots end at 0025)
pnpm db:migrate    # 3. applies locally (pnpm dev also runs it)
```

Commit the `.sql` and `_journal.json` together; `meta/` snapshots exist up to
0025 and new migrations get none. Check the SQL against your data, not just the schema.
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

Two branches both take the next free `NNNN`. If main got there first, delete
your `.sql` and its journal entry, rebase, then renumber the `.sql` to the next
free `NNNN` and re-add its journal entry with that `idx` and a higher `when`. A duplicate `idx` in `_journal.json` is the giveaway.
Local `applying migrations...undefined` → `python3 scripts/dev-db-journal.py`.

## Test

The repository change behind the column gets an L3 API test (`/new-test`).
Inspect what was applied with the ledger query in `docs/start/postgres-local-dev.md`.
