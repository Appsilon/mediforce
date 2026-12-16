---
status: living
audience: engineers
last_reviewed: 2026-08-19
---

# Mediforce API code architecture

How an API request is served: which package holds what, and where the boundary
between framework code and business logic sits. Companion to
[`architecture.md`](../concepts/architecture.md) — that doc covers the domain
(Steps, Processes, Autonomy levels), this one covers the runtime shape of the
code.

## The split

**Handler** — `(input, scope) => Promise<output>`. Framework-free: no HTTP, no
Next.js, no JSON, no Postgres. Receives already-parsed input and an
already-authenticated, scoped data-access bag. Throws `HandlerError`. Lives in
`packages/platform-api/src/handlers/<domain>/`.

**Adapter** — translates between the two worlds. Resolves the caller, parses the
request into the input shape, builds `scope`, calls the handler, serializes the
result, maps thrown errors to HTTP status codes. Lives in
`packages/platform-ui/src/lib/route-adapter.ts`.

Ports-and-adapters: the handler is the application core, the Next.js route is
one presentation layer. Adding a consumer — standalone HTTP server, MCP tool,
in-process CLI call — means wrapping the same handler from outside. The handler
file does not change.

## The pieces

| Concept | Package | File / dir | Purpose |
|---|---|---|---|
| **Contract** | `@mediforce/platform-api` | `contract/<domain>.ts` | Zod input + output schemas. The API surface. |
| **Handler** | `@mediforce/platform-api` | `handlers/<domain>/<name>.ts` | Pure function `(input, scope) => output`. Throws `HandlerError`. |
| **Generic read adapters** | `@mediforce/platform-api` | `handlers/_generic.ts` | `listAdapter` / `getByIdAdapter` — bind a contract straight to a scope-bound repo, no handler file. |
| **Scope** | `@mediforce/platform-api` | `repositories/create-caller-scope.ts` + `authorized-*-repository.ts` | Per-request data-access bag with namespace authorization baked in ([ADR-0004](../adr/0004-scoped-data-access-authorization.md)). |
| **Adapter** | `@mediforce/platform-ui` | `lib/route-adapter.ts` | `createRouteAdapter(schema, fromRequest, handler, options?)` → Next.js route fn. |
| **Route file** | `@mediforce/platform-ui` | `app/api/<path>/route.ts` | ~15 LOC. Imports contract + handler, wires the adapter. |
| **Client (typed)** | `@mediforce/platform-api/client` | `Mediforce` class | Browser, Node and CLI consume the same contract; parses responses through the output schemas. |

## Request pipeline

`createRouteAdapter` runs these in order, short-circuiting on the first failure:

1. **Auth.** `resolveCallerIdentity` (`lib/api-auth.ts`) reads, in order, the
   system `X-Api-Key`, a personal access token (`mf_pat_…` in
   `Authorization: Bearer` or `X-Api-Key`,
   [ADR-0032](../adr/0032-personal-access-tokens.md)), or the NextAuth session
   cookie → `CallerIdentity`. A token resolves to the same `user` caller as its
   user's session (plus `tokenId`), so handlers gate it identically. Failure → `401`. This runs
   *before* input parsing, so an unauthenticated request with a malformed body
   gets `401`, not `400`. `src/proxy.ts` separately gates `/api/*` for
   credential presence ([ADR-0002](../adr/0002-firebase-auth-to-nextauth.md));
   both layers stay.
2. **Input.** `inputFromRequest(req, ctx)` builds a raw object from body, query
   and path params (`ctx.params` is a promise on dynamic routes); the Zod schema
   validates it. Failure → `400`, first issue as `error.message`, all issues in
   `error.details`.
3. **Scope.** `createCallerScope(services, caller)` → `CallerScope`.
4. **Handler.** Invoked as `(input, scope)`.
5. **Response.** Output → `NextResponse.json(output)` at `200`
   (`options.successStatus: 201` for routes that create a resource).
   `HandlerError` → its `toEnvelope()` at its `statusCode`. A `ZodError`
   escaping a handler → `400`. Anything else → `500`, full error logged.

Test seams: `options.resolveCaller` and `options.buildScope` substitute auth and
services. Production code never sets either.

A route file is mechanical — `app/api/tasks/[taskId]/claim/route.ts` in full:

```ts
import { createRouteAdapter } from '@/lib/route-adapter';
import { claimTask } from '@mediforce/platform-api/handlers';
import { ClaimTaskInputSchema, type ClaimTaskInput } from '@mediforce/platform-api/contract';

interface RouteContext {
  params: Promise<{ taskId: string }>;
}

export const POST = createRouteAdapter<
  typeof ClaimTaskInputSchema,
  ClaimTaskInput,
  unknown,
  RouteContext
>(
  ClaimTaskInputSchema,
  async (_req, ctx) => ({ taskId: (await ctx.params).taskId }),
  claimTask,
);
```

Trivial reads skip the handler file entirely — the route wires `listAdapter` or
`getByIdAdapter` against the scope-bound repository (ADR-0004 Decision-10).
Handlers exist only where there is genuine logic: cross-entity loads, role /
ownership / state checks, or shape transforms.

## Errors

`HandlerError(code, message, details?)` is the only throwable. `code` is one of
`unauthorized`, `forbidden`, `not_found`, `validation`, `payload_too_large`,
`precondition_failed`, `conflict`, `rate_limited`, `internal`. `statusCode`
derives from `code`; `toEnvelope()` produces the wire shape
`{ error: { code, message, details? } }`. Subclasses — `ForbiddenError`,
`NotFoundError`, `PreconditionFailedError`, `ConflictError`, `ValidationError`,
`PayloadTooLargeError` — exist for the codes with real throw sites: narrower
throw, identical envelope. `internal` has no subclass on purpose; the adapter
emits it for anything uncaught. See
[ADR-0005](../adr/0005-headless-platform-api-ui-separation.md).

## A handler, in full

```ts
// contract/tasks.ts
export const ClaimTaskInputSchema = z.object({ taskId: z.string().min(1) });
export const ClaimTaskOutputSchema = z.object({ task: HumanTaskSchema });

// handlers/tasks/claim-task.ts
export async function claimTask(
  input: ClaimTaskInput,
  scope: CallerScope,
): Promise<ClaimTaskOutput> {
  if (scope.caller.kind !== 'user') {
    throw new ForbiddenError('Cannot claim as system actor');
  }
  const task = await loadOr404(scope.tasks.getById(input.taskId), 'Task not found');
  if (task.status !== 'pending') {
    throw new PreconditionFailedError(`Cannot claim a ${task.status} task`, {
      taskId: input.taskId,
      currentStatus: task.status,
    });
  }
  const claimed = await scope.tasks.claim(input.taskId, scope.caller.uid);
  await scope.system.audit.append({ /* … see ADR-0005 audit bridge … */ });
  return { task: claimed };
}
```

Typed input, typed output, typed errors, scoped data access. Nothing else.

## Boundaries

Never in a handler:

- `NextRequest`, `NextResponse`, `cookies()`, any Next.js import.
- Postgres or Drizzle imports.
- Raw repositories from `@mediforce/platform-core/interfaces` — the handler gets
  `CallerScope` only. `no-raw-repo-imports.test.ts` fails CI otherwise (ADR-0004
  Decision-9).

Never in an adapter:

- Business logic, state-machine validation, audit emission.

Two escape hatches, both exported from `route-adapter.ts`: `defaultBuildScope`
and `jsonErrorResponse`, so the rare binary route that cannot compose through
`createRouteAdapter` still runs the identical auth + scope pipeline and returns a
byte-identical error envelope.

A long-running handler that reports progress composes through
`createProgressRouteAdapter` instead; its handler takes a third argument,
`onProgress`. A request with `Accept: application/x-ndjson` gets JSON lines —
`{ progress }` as the handler reports it, then one `{ result }` or the error
envelope — and any other request gets the plain JSON response. The client reads
the stream when the caller passes `onProgress` (e.g.
`mediforce.evaluation.askAssistant(input, { onProgress })`). A blank-line
heartbeat is sent every 15s while the handler runs, so one single long call
inside it (e.g. one slow LLM request) still keeps bytes flowing and never hits
an intermediary's idle-connection timeout.

## Rules handlers keep

Paths below are under `packages/platform-api/src/`. The short form of each rule
is in the [package README](../../packages/platform-api/README.md); this is the
detail.

**Role checks.** The predicates are in
[`auth.ts`](../../packages/platform-api/src/auth.ts):
`assertCallerIsNamespaceAdmin` for Membership,
`assertCallerHoldsRole(caller, namespace, workflow, allowedRoles, directory)`
for the process-domain Roles of [ADR-0019](../adr/0019-workspace-scoped-roles.md),
`callerIsDeploymentAdmin` / `assertCallerIsDeploymentAdmin` for what every
workspace shares — the Docker daemon, the email status
([ADR-0036](../adr/0036-deployment-admin.md)) — and `assertCallerIsSystemActor`
for what only the system API key may do (deployment config, the image prune,
granting deployment admin). Handlers reach the deployment-admin gate through
`assertDeploymentAdmin` in `handlers/system/_deployment-admins.ts`, whose 403
names the deployment admins, so the caller knows whom to ask.
Pass the workflow — it is what lets a grant narrowed to one workflow be refused
on another. All three verbs go through that one predicate: `act` via
`handlers/tasks/_role-gate.ts` (the step's `allowedRoles` — claiming and
completing a task, uploading or deleting its attachments, finalizing a cowork
session; a task's files also refuse a task that is closed or claimed by someone
else), `run` and `edit` via `handlers/workflows/_access-gate.ts` (the
workflow's Access rows). A handler that needs a fourth calls the predicate
rather than writing a fifth check.

**Built-in roles are data, not a branch in the gate.** The four roles of
[ADR-0020](../adr/0020-built-in-roles-and-default-workflow-access.md) reach the
predicate by being written into the lists it reads.
`handlers/workflows/_seed-access.ts` does that on a workflow's first version,
together with the narrowed `workflow-manager` grant that keeps the seeded `edit`
list from refusing the author their own next Save. `setWorkflowAccess` raises a
restricted list to that floor on write, so the storage a gate reads and the
chips the tab locks are the same fact, and `setNamespaceMemberRoles`
re-establishes the owner's `workflow-manager` through its full replace. Nothing
in `auth.ts` knows these names, and nothing should: a role that held authority
the Access tab does not show would make the tab a partial answer.

**Two handlers have no caller.** `previewJoinLink` and `redeemJoinLink`
([ADR-0021](../adr/0021-workspace-join-links.md)) run behind public routes: the
join-link *token* is the authorization, so they must never consult
`scope.caller`, and the route builds a system scope for them. Every other
handler in `handlers/join-links/` is an owner/admin surface behind
`assertCallerIsNamespaceAdmin`.

**Personal access tokens.** A token is a `user` caller carrying `tokenId`
([ADR-0032](../adr/0032-personal-access-tokens.md)), so every gate treats it as
its user. Only `handlers/tokens/` reads `tokenId` to refuse it:
`createPersonalAccessToken` is session-only, and `revokePersonalAccessToken`
refuses a token caller. Audit attribution comes from `actorFromCaller`, which
writes `actorType: 'pat'` and the token id — build actor fields through it, not
by hand, or a token's actions are recorded as a click in the UI. A handler that
drives the engine hands it the token too — `engineTokenFields(actor)` on the
`StepActor`, `tokenId` on the firing — so the engine's own records name it.

**A task's evidence is one read.** `getTaskContext`
(`handlers/tasks/get-task-context.ts`, `GET /api/tasks/:taskId/context`)
returns what a reviewer decides from: the previous step's output, the agent
output under review, the Output Files of the task's step and the previous one,
the task's attachments, and the JSON Schema of the completion payload the task
accepts. The step page, the CLI (`mediforce task context`) and MCP
(`get_task_context`) all render from it, so widening or narrowing what a
reviewer may see is a change to this handler alone. A failed file or attachment
read leaves those out rather than failing the read. Agent output precedence
(latest Agent Run envelope, else the review task's copy) is
`resolveStepAgentOutput` in platform-core; the page's agent-step view calls the
same function. Do not rebuild either answer client-side.

**Outbound event webhooks come from the repositories**
([ADR-0033](../adr/0033-outbound-event-webhooks.md)). `platform-services` wraps
the run and task repositories with `withWebhookEvents`
(`services/webhook-events.ts`): a task `create` / `complete` and a run `update`
that changes `status` write `webhook_deliveries` rows for every enabled
subscription that wants the event. A run status change, a task completion and a
task created on a run that is not running start a run-scoped drain in the
background; the heartbeat drains whatever is still due and deletes finished
deliveries after 30 days. Sends go through `services/public-only-fetch.ts`,
which refuses private, loopback and link-local receivers unless
`ALLOW_PRIVATE_WEBHOOK_URLS=true` or `next dev`. Do not emit webhook events from
a handler or the engine; a write that skips these repositories emits nothing. A
cancel passes `update(…, { cause: 'cancel' })`, the only way the event tells
`run.cancelled` from `run.failed`. The wrapper is a `Proxy` that overrides those
three methods and forwards the rest, because `ProcessInstanceRepository` has
some thirty methods a delegating class would have to repeat. Subscription
handlers (`handlers/webhooks/`) are workspace owner/admin only.

**Every Score goes through `recordScore`** (`handlers/scores/record-score.ts`),
which appends its `score.created` audit event. There is no generic Score write
route: Scores arrive from task completion (Control Mode 3 verdicts and human
steps sending a run back), from Evaluators, and from a person accepting or
denying a judge verdict or agreement score of an Eval Run
(`reviewJudgeVerdict`, `judge-reviews.ts`). With `MEDIFORCE_SCORE_EXPORT` set,
`services/score-export.ts` wraps the Score repository and also sends each Score
of a traced Agent Run to Phoenix or Langfuse; it only writes, runs in the
background, and never fails the Score write.

Evaluation, assistant and LLM-call internals:
[`platform-api-llm-and-evaluation.md`](platform-api-llm-and-evaluation.md).

## Testing layers

- **Contract** — Zod schema invariants.
- **Handler** — pure function against `InMemory*Repository` from
  `@mediforce/platform-core/testing`. No mocks.
- **Adapter** — wiring and error mapping, sampled per route.
- **Cross-layer** — client ↔ adapter ↔ handler ↔ repo, in-process via loopback
  `apiFetch`. One per major feature.
- **Structural guards** — `api-boundaries.test.ts` (platform-ui),
  `no-raw-repo-imports.test.ts` (platform-api).

Level model and what a feature must ship:
[`e2e-strategy.md`](../testing/e2e-strategy.md).

## Where decisions live

- [ADR-0004](../adr/0004-scoped-data-access-authorization.md) — `CallerScope` and
  `Authorized<Entity>Repository`; why authorization moved out of handlers into
  the data-access boundary.
- [ADR-0005](../adr/0005-headless-platform-api-ui-separation.md) — error
  envelope, status mapping, response shape, Server Action policy, audit bridge.
- [ADR-0032](../adr/0032-personal-access-tokens.md) — personal access tokens:
  a machine acts as a user and passes the same role gates.
- [ADR-0033](../adr/0033-outbound-event-webhooks.md) — outbound event webhooks.
  How an outside system uses both end to end:
  [`guides/headless-operation.md`](../guides/headless-operation.md).
- [`archive/headless-migration.md`](../archive/headless-migration.md) —
  historical record; the migration concluded in PR #534 (2026-05-31).

Domain terms (Workflow Run, Human Task, Cowork Session, …) are defined in
[`CONTEXT.md`](../../CONTEXT.md). Handler, adapter, scope and contract are
code-architecture vocabulary and deliberately live here instead.
