---
status: living
audience: engineers
last_reviewed: 2026-12-02
---

# Platform API: evaluation, assistants and LLM calls

How `@mediforce/platform-api` implements Step and Agent Evaluation, the
in-product assistants, and the model settings every platform LLM call reads.
What an author sees of evaluation is
[`step-evaluation.md`](step-evaluation.md); the handler pattern itself is
[`api-architecture.md`](api-architecture.md). Paths below are under
`packages/platform-api/src/`; `_lib/` means `handlers/evaluation/_lib/` unless
stated.

## Evaluation handlers

**Evaluation belongs to a Step or an Agent, not a definition.**
`handlers/evaluation/` ([ADR-0023](../adr/0023-step-evaluation.md),
[ADR-0029](../adr/0029-agent-evaluation.md)) keys every Brief, Evaluator, Eval
Case, Dataset version, MCP eval policy and MCP recording by its owner —
`(namespace, workflowName, stepId)` or `(namespace, agentId)` — and reaches it
through the one `scope.evaluation` wrapper. `_lib/evaluation-subject.ts`
resolves a request to its subject and checks the caller: a Step's reads need
only to see the workflow and its writes the `edit` verb; an Agent's need to see
it, or to be allowed to change it.

An Agent comes back as the single-step Definition its trials run, carried on
each trial's run (`evalDefinition`); its one step has no env of its own unless
the Agent's Evaluation holds one (`mcp_eval_policies.env`, set once with
`setMcpEvalPolicy`; secret templates such as `{{OPENROUTER_API_KEY}}`), which
each Eval Run freezes at prepare and the auto-runner's pre-flight and executor
resolve like a Workflow Step's. Production-only features — perturbed cases,
drift, production Evaluators — refuse an Agent (`stepOnly`); a preview tries a
check on the Agent's Eval Cases alone. Agent versions are recorded by
`handlers/agents/_lib/agent-version.ts` on every agent save and every Eval Run
prepare.

An Evaluator check that cannot run comes back as `error`, never as a failed
output (`_lib/run-evaluator-check.ts`). Evaluators flagged `runInProduction`
(`setEvaluatorProduction`) score live runs through
`_lib/production-evaluators.ts`, the runner's output gate: counted
`schema`/`code` ones run inline and a failing one — or one that cannot run,
when its `onError` is `escalate` — escalates the run to a person; `llm_judge`
ones only write Scores, asynchronously (ADR-0023 D13). Drift alerts
(`handlers/evaluation/drift.ts`) are computed from production Scores when read,
never stored.

Nothing here approves a `code` check's source or reviews a judge verdict on
anyone's behalf: both record the person who did it, and an API key must name
them — a member of the subject's workspace and, for a Step, a holder of the
workflow's `edit` roles, else 403 (`_lib/named-reviewer.ts`). A synthesized Eval Case's file changes are the one write outside
Postgres: a commit on the workflow's bare repo, kept by the ref
`refs/mediforce/eval-seeds/<caseId>` (`_lib/workspace-seed.ts`); the workspace
it changes is read with agent-runtime's `listCommitFiles` and `readCommitFile`,
the same git reads as Output Files.

## Driving an Eval Run

An Eval Run is driven by `driveEvalRun` (`_lib/drive-eval-run.ts`), which is
idempotent and moves trials only by conditional transitions — so the start
handler, the auto-runner (when a trial's run ends or pauses) and the heartbeat
can all call it without starting or scoring a trial twice. Claiming a trial
names the Workflow Run it creates, and a claim held past its lease — a driver
that died before creating that run, or mid-scoring — is taken over, skipping
Evaluators that already scored it; after three attempts the trial fails
instead. A cancelled Eval Run starts nothing more but is still driven until its
in-flight trials are scored.

A trial's cost is its Agent Run — charged to the budget when it is claimed for
scoring — plus each LLM judge call, charged as it is made and kept on the Score
it produced (`_lib/model-prices.ts` prices those). An Eval Run's report is
computed from the Scores on read, never stored — with the verdict on each
frozen Acceptance Criterion and the confidence calibration, from platform-core's
pure rules. Which Scores count is one rule, `checkOutcome` in
`_lib/trial-scores.ts`: a judge verdict below its `minConfidence` is left out
unless a person accepted it, and a denied one — a judge's or an agreement
score's — is always left out; the report and the failures list both read it.

A trial runs the step as its Eval Run's definition version has it, and
platform-ui's `execute-agent-step.ts` fails one whose step no longer matches the
Fingerprint frozen with the run. `getEvalRunFailures` is the assistant's
`get_failures` and `mediforce eval failures`. `getEvalTrial` is one trial with
everything its Evaluators read and gave; a model judge's messages are rebuilt
with agent-runtime's `llmJudgeMessages` / `outputAgreementMessages`, the
functions that sent them, so nothing extra is stored on the Score — a judge's
files are read again from the run's commit (`judgedFiles` in
`_lib/run-evaluator-check.ts`).

## Step Qualification

A Step Qualification binds a Step Fingerprint. `_lib/step-fingerprint.ts`
hashes each part of a step that shapes its behaviour on its own, so the badge
(`getStepQualification`) can say which part changed. `signStepQualification`
signs from the session (no password), refuses an API key, a cancelled run and a
run already signed, takes a justification only when the verdict is overwritten
(a step's validation is `awaiting_approval` until its run is signed), and the
record it writes is never changed.

## Assistants

**Shared building blocks.** `assistant-core/` holds the pieces the workflow
editor assistant and the Evaluation Assistant both use
([ADR-0023](../adr/0023-step-evaluation.md) D14): one prompt audit event per
request, Zod registries turned into tool definitions, argument parsing that
tells the model what it sent, and the platform-tool runner that executes a call
as the caller and returns a refusal as a result (`needsAdmin`) instead of
throwing. Tools that change what the person is editing are *proposals* the
client applies; *platform* tools run here through `CallerScope`. The workspace
`OPENROUTER_API_KEY` check is `services/openrouter-key.ts`, since non-assistant
LLM calls need it too.

`runProposalToolLoop` is the loop for an assistant whose changes are all
proposals — the Evaluation Assistant (`handlers/evaluation-assistant/`) and the
Agent Assistant (`handlers/agent-assistant/`) both run on it. Its
`reviewProposal` hook checks each proposal against the platform before the
person sees it: a refusal goes back to the model as a tool error, and what the
review found (the Evaluation Assistant's self-test of a proposed check) travels
with the proposal. A review may also complete the proposal — the Evaluation
Assistant pins a judge's model the assistant left out — and the card then
carries the completed arguments. The workflow assistant
(`handlers/workflow-assistant/ask-workflow-assistant.ts`) keeps its own loop,
interleaved with its graph-completeness gates and truncation salvage. The
cowork chat (`handlers/cowork/`) is a separate OpenRouter loop and does not use
the core.

**One Evaluation Assistant for a Step and an Agent**
([ADR-0029](../adr/0029-agent-evaluation.md)): one catalog of tool schemas
(`EVALUATION_ASSISTANT_PLATFORM_TOOLS` / `…_PROPOSAL_TOOLS`), one executor
(`handlers/evaluation-assistant/_lib/run-evaluation-tool.ts`) and one system
prompt with a shared core (`handlers/evaluation-assistant/_lib/system-prompt.ts`).
What each subject is offered is a selection from the catalog,
`EVALUATION_ASSISTANT_TOOLSETS`: an Agent reads itself (`get_agent`) and the
production runs of the Steps that use it (`list_agent_production_runs`, from
`_lib/agent-production-runs.ts`) in place of a Step's own reads, synthesized
cases and routing, and previews a check on its Eval Cases alone; a case taken
from such a run is the Agent's, under the rules of
[ADR-0031](../adr/0031-agent-cases-from-workflow-runs.md). A tool added for both
lands in both toolsets; one for a single subject, in its own.

A request may grant the Evaluation Assistant an unattended budget
(`unattendedBudgetUsd`): `start_eval_run` then starts prepared runs of the step
that fit what is left of it, as a person confirming each run's budget
(`UnattendedGrant` in `run-evaluation-tool.ts`); the grant is recorded on the
request's prompt audit event. The assistant prepares runs of the step as it is;
changing the step is the person's, in the workflow editor. A case it proposes
may carry an expected output with its expectation; one created without an
`expectation` is positive.

**Loop limits.** The Evaluation Assistant allows 32 model/tool rounds with an
8,000-token completion budget per call at the default output budget,
independent of the selected model's context window. A response truncated with
no tool call in it is answered, once, with a note to continue in smaller pieces
(`truncatedResponseNotice`; the Evaluation Assistant's says to work one check at
a time); on round exhaustion or a second truncated response in a row, the
proposal loop keeps all validated proposals and platform-call results and
attempts one final no-tools summary (up to 2,000 tokens). If that call fails,
the cards still return with an explicit partial-completion notice. Follow-up
messages receive the summary, not a persisted tool transcript. Round logs
include a request ID, model, tool names, token usage and finish reason; tool
errors are logged separately.

`runProposalToolLoop` reports each model round and each tool call (running,
done or failed) to an optional `onProgress`; the Evaluation Assistant route
streams those events to a client that asks for them. A proposal identical to
one already made in the turn is returned once; the model is told it is a
duplicate. Its `get_trajectory` tool returns complete stored entries using
zero-based `offset` and `limit` (default 50, maximum 150), with `total` and
`nextOffset` (`null` at the end); it never clips entry contents. The workflow
assistant retains its separate 12-round, 8,000-token loop (also at the default
output budget). Invalid tool arguments return `validationError` and the tool's
`expectedArguments` JSON Schema (with examples); three consecutive rounds with
an identical validation failure and no successful call stop the loop through the
same partial-summary path. Each tool result sent back to the model is capped at
60,000 characters, with a truncation note that tells the model to ask for less;
a dropped connection to OpenRouter is retried once and then ends the turn
through the partial path.

**Saved conversations** (#1940). Each of the four ask handlers runs its turn
inside `saveAssistantConversation` (`assistant-core/conversation.ts`). A
`conversationId` in the input is looked up in the caller's own rows
(`scope.assistantConversations`, keyed by workspace and uid) before the model
runs; another user's, another workspace's or another assistant's id is a 404,
as is one whose stored workflow, step or agent differs from the one the ask
names.
Only a successful turn writes: the row's `messages` become the thread the client
sent plus the reply (clients send the whole thread every turn, so this is an
overwrite, not an append), and the output carries `conversationId`. If the save
fails after a successful turn, the error is logged and the reply comes back
without `conversationId`. A continued turn only updates the existing row, so a
conversation deleted while its turn ran stays deleted and the reply likewise
comes back without `conversationId`; the panels then drop the id, so the next
turn starts a new conversation with the whole thread. The title is
the first user message, cut to 120 characters, set once. Links are what the
handler already has — the Workflow Assistant's `workflowName`, the Monitoring
step, the Evaluation subject. The Agent Assistant links a conversation to the
existing agent its reply's first proposal names (a match, change, update or MCP
binding; a new agent's draft names none), on the turn that first names one, and
never relinks it (#1941). A continued Workflow Assistant turn likewise fills a
missing `workflowName` and never replaces one. An
apiKey caller has no uid: nothing is saved and no id comes back.
`/api/assistant-conversations` lists (newest first, keyset-paginated), reads and
deletes them; `PATCH /api/assistant-conversations/:id` links one to what it
created once that exists — `{ workflowName }` on a workflow conversation,
`{ agentId }` on an agent one (another kind is a 400). It fills a missing link
only: the same value again is a no-op, a different one a 409. The new-workflow
page calls it after registering, and the Agent Assistant panel after creating an
agent from a proposal; a failed link is logged and never fails the save. The CLI
commands are `assistant conversations-list`, `assistant conversations-get`,
`assistant conversations-delete` and `assistant conversations-link`.
In the UI, every assistant panel has History (`components/assistant/assistant-history.tsx`):
it replaces the panel body with the first 50, grouped by day. The Agent Assistant
filters by agent, starting unfiltered; the Workflow, Evaluation and Monitoring
Assistants (#1942) open filtered to the panel's own workflow, step or agent, with
an "All" choice that lists every conversation of that kind (an unsaved workflow
has no filter). Picking one restores its text only — proposal cards, tool steps,
canvas changes and prepared Eval Runs are not stored, and restoring never changes
the canvas — and the next ask continues it. A conversation linked to another
subject restores read-only, since the server would refuse to continue it here.
New chat starts a separate conversation; delete asks to confirm.

## Model settings

`services/model-settings.ts` owns the three settings. A handler calls
`loadModelSettings` once per request with the caller's `userId`
(`callerUserId`): it reads the workspace and the member and returns
`effectiveModelSettings` (platform-core), each of the member's own settings,
else the workspace's. An apiKey or system caller has no member, so it gets the
workspace's. Agent steps load them once per step in `execute-agent-step.ts`,
from the signed-in caller, never the request body's `triggeredBy`.

**Output budget.** Every platform LLM call takes its max output tokens from
`resolveOutputTokens`: the call's default from `OUTPUT_TOKEN_DEFAULTS`
(platform-core), scaled by the settings' `outputBudget` (`low` ×0.5, `high` ×2,
`max` the model's whole `maxCompletionTokens`) and bounded by that limit. A call
on `DEFAULT_MODEL` takes the limits of the model the alias pins to today, since
the registry lists no aliases. Agent steps get the same through `withMaxTokens`
(agent-runtime). The two short fixed-shape replies, the workflow build plan
(700) and the stuck-assistant question (500), pass `raiseOnly`: High and Max
raise them, Low leaves them at their default rather than cut their JSON off.
The tool-loop summary cap (2,000) stays a constant, as does `callOpenRouter`'s
`?? 4096` fallback, which no caller reaches because every one passes
`maxTokens`. At or below `default` the scaled limit is sent as is, so an unset
workspace sends what it always has; above `default` the raise stops at the
model's limit, never drops below the call's default, and is skipped when the
registry doesn't know the limit. The eval judge, capped at the model's limit
before budgets existed, passes `capAtModelLimit` to stay capped at every budget.
A member sets their own budget with `setMyModelSettings`
(`PUT /api/namespaces/:handle/model-settings`); the workspace budget rides on
`updateNamespace`.

**Reasoning effort.** `reasoningEffort` (`default | low | medium | high`,
platform-core `schemas/reasoning-effort.ts`) is how hard the model thinks before
it answers; its reasoning tokens count against `max_tokens`. `callOpenRouter`
takes it as `reasoningEffort` and sends `reasoning: { effort }` only when it is
not `default`, so an unset workspace sends no `reasoning` field. It never sends
`reasoning.max_tokens`, which current Claude models ignore, and never sets
`provider.require_parameters` for it: OpenRouter drops `reasoning` for a model
that doesn't reason. The workflow assistant (build, stuck question, plan), the
shared assistant tool loop (`assistant-core/tool-loop.ts`, so the evaluation,
agent and monitoring assistants, summary call included) and cowork chat pass
the caller's effective effort. The eval judge, voice synthesis and agent steps
don't. A member sets their own with `setMyModelSettings` (`null` follows the
workspace); the workspace effort rides on `updateNamespace`, where `default`
clears it.

**Default model.** A call nobody saved a model for (cowork chat, voice
synthesis, the evaluation, workflow and agent assistants, the workflow build
plan) takes it from `resolveDefaultModel`: the settings' `defaultModel` while
`isUsableDefaultModel` (platform-core) holds for it, live and tool-capable, else
`DEFAULT_MODEL`. New agents, steps and judges start on it through
`pinDefaultModel` and `pinDefaultJudgeModel` (platform-core), which apply the
same check, plus structured outputs for a judge. A default model must be a
concrete, live, tool-capable registry id (`DefaultModelIdSchema` refuses moving
aliases; the handlers refuse the rest), and rides on the same `updateNamespace`
/ `setMyModelSettings` calls as the budget.
