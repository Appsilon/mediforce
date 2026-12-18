---
status: accepted
audience: engineers
last_reviewed: 2026-12-07
---

# ADR-0035: A deleted workspace is a tombstone — its history is kept, its handle is never re-issued

- **Date:** 2026-12-07
- **Authors:** Krystian Zieliński (@krystianzielinski)
- **Issue:** #1313 (closes #1763; CLI read in #1764)
- **Amends:** [ADR-0032](./0032-personal-access-tokens.md) §4 and
  [ADR-0034](./0034-cross-workspace-resource-sharing.md) storage paragraph —
  both relied on the `ON DELETE CASCADE` from `workspaces.handle`, which no
  longer fires.

## Context

Deleting a workspace used to `DELETE` its `workspaces` row, and every table
with an `ON DELETE CASCADE` FK to the handle went with it: the audit trail,
runs, step executions and agent logs. A pharma audit trail must outlive the
workspace it records, and a handle that could be claimed again would hand its
old history to whoever took it next.

## Decision

Workspace delete stamps `workspaces.deleted_at` instead of deleting the row
(`deleteNamespaceCascade`, one transaction).

1. **Children are kept.** Audit events, runs, step executions, agent runs and
   their logs stay. Workflows, runs and human tasks are tombstoned
   (`deleted_at`) so no list shows them, and workflows are made private, so a
   public one stops being readable outside the deleted workspace.
2. **The handle is never re-issued.** Creating a workspace with a deleted
   handle is a `409 Conflict`.
3. **Access and credentials go.** Members, process roles, join links, Skills,
   resource shares, secrets, OAuth rows, webhook subscriptions (with their
   queued deliveries) and saved assistant conversations (#1940) are deleted; personal access tokens restricted to the
   workspace are revoked, not deleted, so audit rows naming them still resolve.
4. **In-flight work is stopped.** Unfinished runs fail with
   `Workspace deleted`, open Eval Runs and Comparisons are cancelled, triggers
   are disabled, and the heartbeat sweeps skip a deleted workspace's runs and
   Eval Runs.
5. **Only the system actor reads it.** The kept trail is readable with
   `PLATFORM_API_KEY` through the existing workspace-audit and run-audit
   endpoints; no member can see it. `mediforce audit list --namespace <handle>`
   reads the workspace-level trail from the CLI (#1764).

Every read of `workspaces` filters `deleted_at IS NULL`, except the
handle-taken check and the system actor's audit read.

## Considered options

- **Drop only the audit FK cascade.** Keeps `audit_events` but still loses the
  runs and agent logs, and leaves old audit rows under a handle the next owner
  can claim. Rejected.

## Consequences

- No restore and no retention purge: both would be new decisions.
- `image_catalog`, `cowork_sessions`, `handoffs`, `workflow_access` and
  `workflow_assistant_instructions` rows stay with the tombstone; nothing reads
  them without a live workspace.
- E2E cannot re-create a handle an API journey deleted; the suite relies on
  the SQL wipe in `postgres-seed.ts`, and journeys use unique delete-handles.
