---
status: accepted
audience: engineers
last_reviewed: 2026-12-01
---

# ADR-0033: Outbound event webhooks — thin signed events from an outbox the run's status change flushes

- **Date:** 2026-12-01
- **Authors:** Krystian Zieliński (@krystianzielinski)
- **Coordinates with:** [ADR-0032](./0032-personal-access-tokens.md) — the
  receiver reads with a personal access token, so every role gate applies to
  what it pulls.
- **Part of:** epic #1728 (operate workflow runs headlessly), issue #1733.

## Context

An integration can start a run but nothing tells it when the run needs it. The
only per-run notification is the task-assigned email, which had no link. The
`WebhookNotificationService` in `platform-infra` was unsigned, had no retries
and was never wired in. Integrators had to poll.

## Decision

**1. Subscriptions are a workspace resource.** `webhook_subscriptions` holds
`url, events[], workflowName (nullable filter), signing secret, enabled,
createdBy` per workspace. Every operation needs workspace owner/admin
(`assertCallerIsNamespaceAdmin`; the system key passes). Surfaces: handlers in
`platform-api/src/handlers/webhooks/`, routes under
`/api/namespaces/:handle/webhook-subscriptions` and `/webhook-deliveries`,
`mediforce.webhookSubscriptions` / `mediforce.webhookDeliveries`, CLI
`mediforce webhook-subscription list|create|enable|disable|delete|test|deliveries`,
and the workspace settings page. No MCP tools: subscriptions are
configuration, not run operation.

**2. Events (v1).** `task.created` (with `taskKind`: a completion kind, or
`agent_review` for an L3 review), `task.completed`, `run.paused` (with
`pauseReason`, every reason, `waiting_for_human` included), `run.completed`,
`run.failed`, `run.cancelled`. Eval trials and dry runs emit nothing.

**3. Thin payload, authenticated reads.** `{id, type, occurredAt, namespace,
workflow: {name, version}, runId, taskId?, stepId?, taskKind?, pauseReason?,
links: {run, context?, complete?, taskPage?}}`. No step output, no clinical
data: a leaked receiver URL or log exposes ids. The receiver reads
`links.context` (`GET /api/tasks/:id/context`) with its own credential.
Links are built from the `platform.baseUrl` setting, falling back to
`APP_BASE_URL` and then `NEXT_PUBLIC_APP_URL` — the order invite links use
(`readConfiguredBaseUrl`, then `resolveInviteAppUrl`). The issue's
`links.run` is the API endpoint (`/api/runs/:id`), not a UI page; run events
carry no `context` / `complete` links because there is no task to act on.

**4. Emission wraps the repositories, not the call sites.** (The issue asked
the engine to write outbox rows where it dispatches notifications; this covers
every path instead, the engine's included.) Tasks are created
in three places and run status changes in about fifteen (engine, auto-runner,
agent runtime, cancel, heartbeat sweeps, waits). `withWebhookEvents` in
`platform-api/src/services/webhook-events.ts` wraps `HumanTaskRepository`
(`create`, `complete`) and `ProcessInstanceRepository` (`update` when `status`
changes) once, in `platform-services`, so every path — including ones added
later — writes outbox rows. A cancelled run is stored as `failed`; `cancel-run`
passes `update(…, { cause: 'cancel' })` so the event says `run.cancelled`.
Recording never fails the change itself.

**5. Delivery: outbox, flushed by the run's status change, retried by the
heartbeat.** One `webhook_deliveries` row per (event, subscription). After a
run's status change the wrapper starts a run-scoped drain in the background.
A task created on a running run waits for that change (the run pausing), so by
the time a receiver reacts the run is in the state the event announced — a
`GET context` or `POST complete` does not race the engine. Two events may have
no status change after them, so they start the drain themselves: a task
created on a run that is already paused (a parallel branch), and every task
completion (another task can keep the run paused). The heartbeat drains
whatever is still due. The
production heartbeat runs every 15 minutes, which is why it is the retry path
and not the first send. Drains claim rows with `FOR UPDATE SKIP LOCKED` and a
two-minute lease, so concurrent drains never send a row twice in one attempt.

**6. Retries.** Any 2xx is delivered. Anything else, a 10 s timeout included,
is retried: the delay doubles from one minute, capped at four hours, and in
practice waits for the next heartbeat. A delivery still failing 24 hours after
its event is `dead`. Delivery is at-least-once and unordered; receivers
de-duplicate on `Mediforce-Event-Id` and order by `occurredAt`. The wrapper
reads a run's status and then writes it, not atomically, so two concurrent
writes from the same prior status can each record an event — rare, and
within at-least-once.

**7. Signature.** `Mediforce-Signature: t=<unix seconds>,v1=<hex
HMAC-SHA256(secret, "<t>.<raw body>")>`. The secret (`whsec_…`) is minted on
create and returned once; it is stored AES-256-GCM-encrypted under
`SECRETS_ENCRYPTION_KEY` (the plaintext is needed to sign). No rotation in v1:
delete and recreate. `webhook-subscription test` sends a signed `ping`.

**8. URL policy.** `https://` anywhere; `http://` only to `localhost` /
`127.0.0.1` / `[::1]`; no credentials in the URL. Redirects are not followed.
Any workspace owner can subscribe a URL and `test` reports what answered, so
a receiver on the deployment's own network (loopback, private ranges,
link-local such as cloud metadata, CGNAT) is refused at send time: the host is
resolved and checked before the request, and the address connected to is
checked again, so DNS rebinding does not slip past. The check is shared with
MCP tool discovery (`services/public-only-fetch.ts`). `next dev` allows such
receivers so a local one works with no setup; `ALLOW_PRIVATE_WEBHOOK_URLS=true`
allows them for e2e and for on-prem estates whose receivers live on the
internal network.

**9. Safe default.** No subscriptions, no rows, no requests. No new env var.

**10. The task-assigned email links to the task page**
(`<base URL>/<workspace>/tasks/<taskId>`, the base URL resolved as in §3).
The issue asked for the step page; the task page is where the step is acted on. The dead
`WebhookNotificationService` is deleted.

## Consequences

- An integration learns about a waiting task within a second of the run
  pausing, without polling, and acts on it with a token held to the step's
  roles.
- A status change costs one extra read of the run (the state before it) and,
  when the workspace subscribes, one insert per subscription.
- A receiver that is down for longer than a day loses events; the delivery
  list (`webhook-subscription deliveries --status dead`) shows which.
- The heartbeat deletes `delivered` and `dead` deliveries 30 days after their
  event (`WEBHOOK_DELIVERY_RETENTION_MS`), so the outbox does not grow without
  bound; the delivery list reaches back that far.
- Writes that bypass `platform-services`' repositories emit nothing. Today
  there are none.

## Considered alternatives

- **Emit at each call site.** Rejected: fifteen places to keep in step, and
  the next one added would be silent.
- **Heartbeat-only delivery.** Rejected: up to 15 minutes late in production.
- **Send on the event itself.** Rejected: `task.created` is written before
  the run is paused, so a fast receiver would read a run still `running`.
- **An in-process timer or a per-minute cron for deliveries.** Rejected: the
  heartbeat is the platform's only clock, and a minute is still a minute.
- **Fat payloads with step output.** Rejected: a receiver URL or its logs would
  then hold clinical data, and the read would skip the role gate.
