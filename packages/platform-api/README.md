# @mediforce/platform-api

The headless platform. Every mutation and query lives here as a framework-free
handler: `(input, scope) => Promise<output>`. No HTTP, no Next.js, no JSON.

This is the package that makes the UI, the CLI, agents and tests peers rather
than a hierarchy — they all call the same function. A handler that knew about
`NextRequest` would be reachable from exactly one of them.

## Entry points

| Export | Holds |
|---|---|
| `./handlers` | The business logic, one directory per domain |
| `./contract` | Zod input/output contracts, one file per domain |
| `./services` | `getPlatformServices()` — the composition root |
| `./repositories` | `CallerScope` construction and scoped data access |
| `./client` | `Mediforce` — typed client for server-to-server callers |
| `./auth`, `./errors`, `./runtime`, `./testing` | Auth helpers, `ApiError` types, runtime glue, test doubles |

## The shape

```
UI route adapter ─┐
CLI command ──────┼─► handler(input, scope) ─► repositories ─► Postgres
agent / MCP ──────┘
```

A handler receives already-parsed input and an already-authenticated
`CallerScope`. It never authenticates, never parses a request body, and never
formats a response — the adapter does that. Full rationale:
[`docs/reference/api-architecture.md`](../../docs/reference/api-architecture.md).

## Rules

**New mutations land here, not as Server Actions.** A handler plus a Zod
contract plus a route adapter. Server Actions can only be called over React RPC,
which forks the contract away from every other client
([ADR-0005](../../docs/adr/0005-headless-platform-api-ui-separation.md)).

**Authorization is the scope's job.** `CallerScope` carries the namespace and
role; data access is scoped through it rather than filtered afterwards
([ADR-0004](../../docs/adr/0004-scoped-data-access-authorization.md)). A handler
that queries broadly and trims the result later has already read data the caller
was not entitled to.

**A client-supplied namespace is a filter, never a grant.** Several list
wrappers take an optional `namespace` so a page can ask for the one workspace it
is showing. That argument arrives from the query string, so a wrapper narrows it
through `narrowToMemberships` rather than passing it to the raw repository on its
own — handing it straight through turns a narrowing parameter into a way to read
any workspace's private rows.

**Role checks live in the handler, never in the wrapper.** The wrapper answers
*may you see this row*; whether you may take an action is a per-action question
the wrapper has no way to ask. Both predicates for it are in
[`src/auth.ts`](src/auth.ts): `assertCallerIsNamespaceAdmin` for Membership, and
`assertCallerHoldsRole(caller, namespace, workflow, allowedRoles, directory)`
for the process-domain Roles of
[ADR-0019](../../docs/adr/0019-workspace-scoped-roles.md). Pass the workflow —
it is what lets a grant narrowed to one workflow be refused on another. All
three of the epic's verbs go through that one predicate: `act` via
`handlers/tasks/_role-gate.ts` (the step's `allowedRoles` — claiming and
completing a task, uploading or deleting its attachments, finalizing a cowork
session; a task's files also refuse a task that is closed or claimed by
someone else), `run` and `edit` via
`handlers/workflows/_access-gate.ts` (the workflow's Access rows). A handler
that needs a fourth calls the predicate rather than writing a fifth check.

**The built-in roles are data, not a branch in the gate.** The four roles of
[ADR-0020](../../docs/adr/0020-built-in-roles-and-default-workflow-access.md)
reach the predicate the same way every other role does — by being written into
the lists it reads. `handlers/workflows/_seed-access.ts` does that on a
workflow's first version, together with the narrowed `workflow-manager` grant
that keeps the seeded `edit` list from refusing the author their own next Save.
`setWorkflowAccess` raises a restricted list to that floor on write, so the
storage a gate reads and the chips the tab locks are the same fact, and
`setNamespaceMemberRoles` re-establishes the owner's `workflow-manager` through
its full replace. Nothing in `auth.ts` knows these names, and nothing should: a
role that held authority the Access tab does not show would make the tab a
partial answer.

**Two handlers deliberately have no caller.** `previewJoinLink` and
`redeemJoinLink` ([ADR-0021](../../docs/adr/0021-workspace-join-links.md)) run
behind public routes: the join-link *token* is the authorization, so they must
never consult `scope.caller`, and the route builds a system scope for them
rather than resolving credentials that do not exist. Every other handler in
`handlers/join-links/` is an ordinary owner/admin surface behind
`assertCallerIsNamespaceAdmin`. The rule this bends — a handler reaches data
through `CallerScope` — is intact; the one it suspends is that a caller was
authenticated, and only these two may do that.

**A task's evidence is one read.** `getTaskContext`
(`handlers/tasks/get-task-context.ts`, `GET /api/tasks/:taskId/context`)
returns what a reviewer decides from: the previous step's output, the agent
output under review, the Output Files of those two steps (the task's step and
the previous one — what the page shows) and the task's attachments, and the
JSON Schema of the completion payload the task accepts. The step page renders
from it, files included, and so do the CLI (`mediforce task context`) and MCP
(`get_task_context`), so a headless caller sees what a person sees; widening or
narrowing what a reviewer may see is a change to this handler alone. A failed
file or attachment read leaves those out rather than failing the read. Agent
output precedence (latest Agent Run envelope, else the review task's copy) is
`resolveStepAgentOutput` in platform-core; the page's agent-step view calls the
same function. Do not rebuild either answer client-side.

**Token management stays with the person signed in.** A personal access token
is a `user` caller carrying `tokenId`
([ADR-0032](../../docs/adr/0032-personal-access-tokens.md)), so every gate
treats it as its user. Only `handlers/tokens/` reads `tokenId` to refuse it:
`createPersonalAccessToken` is session-only, and `revokePersonalAccessToken`
refuses a token caller. Audit attribution comes from `actorFromCaller`, which
writes `actorType: 'pat'` and the token id — build actor fields through it, not
by hand, or a token's actions are recorded as a click in the UI.

**Outbound event webhooks come from the repositories, not the handlers**
([ADR-0033](../../docs/adr/0033-outbound-event-webhooks.md)).
`platform-services` wraps the run and task repositories with `withWebhookEvents`
(`services/webhook-events.ts`): a task `create` / `complete` and a run `update`
that changes `status` write `webhook_deliveries` rows for every enabled
subscription that wants the event. A run status change, a task completion and
a task created on a run that is not running start a run-scoped drain in the
background; the heartbeat drains whatever is still due and deletes finished
deliveries after 30 days. Sends go through `services/public-only-fetch.ts`,
which refuses private, loopback and link-local receivers unless
`ALLOW_PRIVATE_WEBHOOK_URLS=true` or `next dev`. Do not
emit webhook events from a handler or the engine; a write that skips these
repositories emits nothing. A cancel passes `update(…, { cause: 'cancel' })`,
which is the only way the event tells `run.cancelled` from `run.failed`.
The wrapper is a `Proxy` that overrides those three methods and forwards
the rest, because `ProcessInstanceRepository` has some thirty methods a
delegating class would have to repeat. Subscription handlers
(`handlers/webhooks/`) are workspace owner/admin only.

**Every Score goes through `recordScore`** (`handlers/scores/record-score.ts`),
which appends its `score.created` audit event. There is no generic Score write
route: Scores arrive from task completion (Control Mode 3 verdicts and human
steps sending a run back), from
Evaluators, and from a person accepting or denying a judge verdict or agreement
score of an Eval Run (`reviewJudgeVerdict`, `judge-reviews.ts`). With
`MEDIFORCE_SCORE_EXPORT` set, `services/score-export.ts` wraps the Score
repository and also sends each Score of a traced Agent Run to Phoenix or
Langfuse. It only writes, runs in the background, and never fails the Score
write. Drift alerts (`handlers/evaluation/drift.ts`) are computed from
production Scores when read, never stored.

**Evaluation belongs to a Step or an Agent, not a definition.** `handlers/evaluation/`
([ADR-0023](../../docs/adr/0023-step-evaluation.md), [ADR-0029](../../docs/adr/0029-agent-evaluation.md))
keys every Brief, Evaluator, Eval Case, Dataset version, MCP eval policy and MCP
recording by its owner — `(namespace, workflowName, stepId)` or `(namespace,
agentId)` — and reaches it through the one `scope.evaluation` wrapper.
`_lib/evaluation-subject.ts` resolves a request to its subject and checks the
caller: a Step's reads need only to see the workflow and its writes the `edit`
verb; an Agent's need to see it, or to be allowed to change it. An Agent comes
back as the single-step Definition its trials run, carried on each trial's run
(`evalDefinition`); its one step has no env of its own unless the Agent's
Evaluation holds one (`mcp_eval_policies.env`, set once with
`setMcpEvalPolicy`; secret templates such as `{{OPENROUTER_API_KEY}}`), which
each Eval Run freezes at prepare and the auto-runner's pre-flight and executor
resolve like a Workflow Step's. Production-only features — perturbed cases, drift,
production Evaluators — refuse an Agent (`stepOnly`); a preview tries a check on
the Agent's Eval Cases alone. Agent versions are
recorded by `handlers/agents/_lib/agent-version.ts` on every agent save and
every Eval Run prepare.
An Evaluator check that cannot run comes back as `error`, never as a failed
output (`_lib/run-evaluator-check.ts`). Evaluators flagged `runInProduction`
(`setEvaluatorProduction`) score live runs through `_lib/production-evaluators.ts`,
the runner's output gate: counted `schema`/`code` ones run inline and a failing
one — or one that cannot run, when its `onError` is `escalate` — escalates the
run to a person; `llm_judge` ones only write
Scores, asynchronously (D13). Nothing here approves a `code` check's
source or reviews a judge verdict on anyone's behalf: both record the person who did
it, and an API key must name them. A synthesized Eval Case's file changes are the
one write outside Postgres: a commit on the workflow's bare repo, kept by the
ref `refs/mediforce/eval-seeds/<caseId>` (`_lib/workspace-seed.ts`); the
workspace it changes is read with agent-runtime's `listCommitFiles` and
`readCommitFile`, the same git reads as Output Files.

An Eval Run is driven by `driveEvalRun` (`_lib/drive-eval-run.ts`), which is
idempotent and moves trials only by conditional transitions — so the start
handler, the auto-runner (when a trial's run ends or pauses) and the heartbeat can all
call it without starting or scoring a trial twice. Claiming a trial names the
Workflow Run it creates, and a claim held past its lease — a driver that died
before creating that run, or mid-scoring — is taken over, skipping Evaluators
that already scored it; after three attempts the trial fails instead. A
cancelled Eval Run starts nothing more but is still driven until its in-flight
trials are scored. A trial's cost is its Agent Run — charged to the budget when
it is claimed for scoring — plus each LLM judge call, charged as it is made and
kept on the Score it produced (`_lib/model-prices.ts` prices those). An Eval
Run's report is computed from the Scores on read, never stored — with the verdict on each frozen Acceptance Criterion and the confidence
calibration, from platform-core's pure rules. Which Scores count is one rule,
`checkOutcome` in `_lib/trial-scores.ts`: a judge verdict below its
`minConfidence` is left out unless a person accepted it, and a denied one — a
judge's or an agreement score's — is always left out; the report and the failures list
both read it. A trial runs the step as its Eval Run's definition version has it, and
platform-ui's `execute-agent-step.ts` fails one whose step no longer matches the
Fingerprint frozen with the run.
`getEvalRunFailures` is the assistant's `get_failures` and `mediforce eval failures`.
`getEvalTrial` is one trial with everything its Evaluators read and gave; a model judge's
messages are rebuilt with agent-runtime's `llmJudgeMessages` / `outputAgreementMessages`, the
functions that sent them, so nothing extra is stored on the Score — a judge's files are read
again from the run's commit (`judgedFiles` in `_lib/run-evaluator-check.ts`).

**A Step Qualification binds a Step Fingerprint.** `_lib/step-fingerprint.ts`
hashes each part of a step that shapes its behaviour on its own, so the badge
(`getStepQualification`) can say which part changed. `signStepQualification`
signs from the session (no password), refuses an API key, a cancelled run and
a run already signed, takes a justification only when the verdict is overwritten
(a step's validation is `awaiting_approval` until its run is signed),
and the record it writes is never changed.

**Assistants share building blocks.** `src/assistant-core/` holds the pieces
the workflow editor assistant and the Evaluation Assistant both use
([ADR-0023](../../docs/adr/0023-step-evaluation.md) D14): one prompt audit event
per request, Zod registries turned into tool definitions, argument parsing that
tells the model what it sent, and the platform-tool runner that executes a call
as the caller and returns a refusal as a result (`needsAdmin`) instead of
throwing. Tools that change what the person is editing are *proposals* the
client applies; *platform* tools run here through `CallerScope`. The workspace
`OPENROUTER_API_KEY` check is `services/openrouter-key.ts`, since non-assistant
LLM calls need it too. `runProposalToolLoop` is the loop for an assistant whose
changes are all proposals — the Evaluation Assistant
(`handlers/evaluation-assistant/`) and the Agent Assistant
(`handlers/agent-assistant/`) both run on it. Its `reviewProposal` hook checks
each proposal against the platform before the person sees it: a refusal goes
back to the model as a tool error, and what the review found (the Evaluation
Assistant's self-test of a proposed check) travels with the proposal. A review
may also complete the proposal — the Evaluation Assistant pins a judge's model
the assistant left out — and the card then carries the completed arguments. The workflow assistant
(`handlers/workflow-assistant/ask-workflow-assistant.ts`) keeps its own loop,
interleaved with its graph-completeness gates and truncation salvage. The
cowork chat (`handlers/cowork/`) is a separate OpenRouter loop and does not use
the core.

The Evaluation Assistant is one assistant for a Step and for an Agent
evaluated on its own ([ADR-0029](../../docs/adr/0029-agent-evaluation.md)): one
catalog of tool schemas (`EVALUATION_ASSISTANT_PLATFORM_TOOLS` /
`…_PROPOSAL_TOOLS`), one executor (`_lib/run-evaluation-tool.ts`) and one
system prompt with a shared core (`_lib/system-prompt.ts`). What each subject
is offered is a selection from the catalog, `EVALUATION_ASSISTANT_TOOLSETS`:
an Agent reads itself (`get_agent`) and the production runs of the Steps that
use it (`list_agent_production_runs`, from `evaluation/_lib/agent-production-runs.ts`)
in place of a Step's own reads, synthesized cases and routing, and previews a
check on its Eval Cases alone; a case taken from such a run is the Agent's, under the rules of
[ADR-0031](../../docs/adr/0031-agent-cases-from-workflow-runs.md). A tool added for both lands in both toolsets; one for a single subject, in its own.

A request may grant the Evaluation Assistant an unattended budget
(`unattendedBudgetUsd`): `start_eval_run` then starts prepared runs of the step
that fit what is left of it, as a person confirming each run's budget
(`UnattendedGrant` in `_lib/run-evaluation-tool.ts`); the grant is recorded on the
request's prompt audit event. The assistant prepares runs of the step as it is;
changing the step is the person's, in the workflow editor. A case it proposes may carry an expected output with its expectation;
one created without an `expectation` is positive.

**Model settings.** `src/services/model-settings.ts` owns both settings. A handler calls `loadModelSettings` once per request with the caller's `userId` (`callerUserId`): it reads the workspace and the member and returns `effectiveModelSettings` (platform-core), each of the member's own settings, else the workspace's. An apiKey or system caller has no member, so it gets the workspace's. Agent steps load them once per step in `execute-agent-step.ts`, from the signed-in caller, never the request body's `triggeredBy`.

**Output budget.** Every platform LLM call takes its max output tokens from `resolveOutputTokens`: the call's default from `OUTPUT_TOKEN_DEFAULTS` (platform-core), scaled by the settings' `outputBudget` (`low` ×0.5, `high` ×2, `max` the model's whole `maxCompletionTokens`) and bounded by that limit. A call on `DEFAULT_MODEL` takes the limits of the model the alias pins to today, since the registry lists no aliases. Agent steps get the same through `withMaxTokens` (agent-runtime). The two short fixed-shape replies, the workflow build plan (700) and the stuck-assistant question (500), pass `raiseOnly`: High and Max raise them, Low leaves them at their default rather than cut their JSON off. The tool-loop summary cap (2,000) stays a constant, as does `callOpenRouter`'s `?? 4096` fallback, which no caller reaches because every one passes `maxTokens`. At or below `default` the scaled limit is sent as is, so an unset workspace sends what it always has; above `default` the raise stops at the model's limit, never drops below the call's default, and is skipped when the registry doesn't know the limit. The eval judge, capped at the model's limit before budgets existed, passes `capAtModelLimit` to stay capped at every budget. A member sets their own budget with `setMyModelSettings` (`PUT /api/namespaces/:handle/model-settings`); the workspace budget rides on `updateNamespace`.

**Default model.** A call nobody saved a model for (cowork chat, voice synthesis, the evaluation, workflow and agent assistants, the workflow build plan) takes it from `resolveDefaultModel`: the settings' `defaultModel` while `isUsableDefaultModel` (platform-core) holds for it, live and tool-capable, else `DEFAULT_MODEL`. New agents, steps and judges start on it through `pinDefaultModel` and `pinDefaultJudgeModel` (platform-core), which apply the same check, plus structured outputs for a judge. A default model must be a concrete, live, tool-capable registry id (`DefaultModelIdSchema` refuses moving aliases; the handlers refuse the rest), and ride on the same `updateNamespace` / `setMyModelSettings` calls as the budget.

The Evaluation Assistant allows 32 model/tool rounds with an 8,000-token
completion budget per call at the default output budget, independent of the selected model's context window.
A response truncated with no tool call in it is answered, once, with a note to
continue in smaller pieces (`truncatedResponseNotice`; the Evaluation
Assistant's says to work one check at a time); on round exhaustion or a second
truncated response in a row, the proposal loop keeps all
validated proposals and platform-call results and attempts one final no-tools
summary (up to 2,000 tokens). If that call fails, the cards still return with an
explicit partial-completion notice. Follow-up messages receive the summary,
not a persisted tool transcript. Round logs include a request ID, model, tool
names, token usage and finish reason; tool errors are logged separately.
`runProposalToolLoop` reports each model round and each tool call (running,
done or failed) to an optional `onProgress`; the Evaluation Assistant route
streams those events to a client that asks for them. A proposal identical to
one already made in the turn is returned once; the model is told it is a
duplicate.
Its `get_trajectory` tool returns complete stored entries using zero-based
`offset` and `limit` (default 50, maximum 150), with `total` and `nextOffset`
(`null` at the end); it never clips entry contents. The workflow assistant
retains its separate 12-round, 8,000-token loop (also at the default output budget). Invalid tool arguments return
`validationError` and the tool's `expectedArguments` JSON Schema (with examples);
three consecutive rounds with an identical validation failure and no successful
call stop the loop through the same partial-summary path.
Each tool result sent back to the model is capped at 60,000 characters, with a
truncation note that tells the model to ask for less; a dropped connection to
OpenRouter is retried once and then ends the turn through the partial path.

**`getPlatformServices()` is the only composition root.** It wires repositories,
the workflow engine, the plugin registry and the action registry. It lives here —
not in `platform-ui`, whose `src/lib/platform-services.ts` is a re-export shim
scheduled for deletion.

## Testing

Handlers are directly unit-testable — no HTTP, no server. `./testing` provides
the doubles. Product features additionally need an L3 API E2E, which is what
proves the storage backend, middleware and auth actually agree; see
[`docs/testing/e2e-strategy.md`](../../docs/testing/e2e-strategy.md).
