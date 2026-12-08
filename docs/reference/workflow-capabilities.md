---
status: living
audience: workflow-authors
last_reviewed: 2026-12-02
---

# Workflow capabilities

What a Mediforce workflow can actually do, mapped to the **source files** that
define and run each capability. Read this before deciding something is
impossible — most "you can't do that" answers are wrong because the capability
lives in code the reader never opened.

This file is a **map, not a spec**: it names the authoritative file instead of
restating its rules. Before using a capability, open its **Source** and read the
real schema / handler; cite that file when you tell a user something is or isn't
possible. Production checklist:
[`workflow-authoring-golden-rules.md`](workflow-authoring-golden-rules.md).
Schema by example: [`workflow-examples/`](../workflow-examples/README.md).

## Executors — what a step can be

The executor enum and per-executor config are in
[`workflow-definition.ts`](../../packages/platform-core/src/schemas/workflow-definition.ts);
the model is [ADR-0008](../adr/0008-step-executor-model.md), control modes are
[ADR-0014](../adr/0014-control-mode-ui-concept.md). The canonical use table is
golden-rules §5 — do not duplicate it here.

| Executor | Capability headline | Source |
|----------|--------------------|--------|
| `human` | Forms, approvals, classification, table editing; can be pre-assigned to a user | `WorkflowStepSchema` (`ui`, `params`, `verdicts`, `selection`, `assignedTo`) |
| `agent` | LLM judgment/synthesis; CM3 approve-revise loop (`autonomyLevel`) | `WorkflowAgentConfigSchema` |
| `script` | Deterministic code — inline or command, four runtimes | `ScriptStepConfigSchema` + [`script-container-plugin.ts`](../../packages/agent-runtime/src/plugins/script-container-plugin.ts) |
| `cowork` | Live human-agent chat or voice-realtime collaboration | `WorkflowCoworkConfigSchema` |
| `action` | Built-in side effects (see below) | `ActionConfigSchema` |

## Actions — built-in side effects (this is where fan-out lives)

Action `kind` is a discriminated union in `ActionConfigSchema`
([`workflow-definition.ts`](../../packages/platform-core/src/schemas/workflow-definition.ts));
each kind is dispatched by [`registry.ts`](../../packages/core-actions/src/registry.ts)
to a handler in [`core-actions/src/handlers/`](../../packages/core-actions/src/handlers/).

| `kind` | What it does | Config schema |
|--------|--------------|---------------|
| `http` | Outbound HTTP request, templated url/body/headers | `HttpActionConfigSchema` |
| `reshape` | Pure data transform — rebuild an object from interpolated leaves | `ReshapeActionConfigSchema` |
| `email` | Send email (Mailgun/SMTP; disabled when `MEDIFORCE_DISABLE_EMAIL=true`) | `EmailActionConfigSchema` |
| `spawn` | Launch child workflow run(s); **`forEach` fans out one child per item** | `SpawnActionConfigSchema` |
| `wait` | Pause the run until a `duration` or `deadline` elapses, or earlier when its `condition` is true | `WaitActionConfigSchema` |
| `collect` | Read back what the run's spawned children produced (the read half of spawn + wait) | `CollectActionConfigSchema` |
| `run-workflow` | Run **one** child workflow, pause until it ends or `timeout` passes, and return that child's result | `RunWorkflowActionConfigSchema` |

**Fan-out** (the "spawn a workflow per team member" pattern) is
`action.kind: spawn` with `forEach: "${steps.x.list}"` and a single `targets`
template using `${item.*}`; the rationale for child runs over parallel branches
is [ADR-0018](../adr/0018-fan-out-is-child-workflows.md). End-to-end working
example: [`apps/team-pulse/src/team-pulse.wd.json`](../../apps/team-pulse/src/team-pulse.wd.json)
(`spawn_perspectives` → `wait` on `children.allFinished` → `collect` as `collect_responses`), distilled in
[`workflow-examples/11-fan-out-orchestration.wd.json`](../workflow-examples/11-fan-out-orchestration.wd.json).

Handler nuances not visible in the schema (in
[`core-actions/src/handlers/`](../../packages/core-actions/src/handlers/)):
- `spawn` fan-out is **capped at 50 children per step execution**
  ([`spawn.ts`](../../packages/core-actions/src/handlers/spawn.ts)); `continueOnSpawnError`
  (default `true`) decides whether one failed child aborts the action. Each
  interpolated child payload is validated against that child's `triggerInput`
  contract before firing; a mismatch is reported in `errors[]` (or aborts when
  `continueOnSpawnError: false`).
- `wait` **requires `duration` or `deadline`** — a condition-only wait throws
  `Invalid deadline` ([`wait.ts`](../../packages/core-actions/src/handlers/wait.ts)).
  The optional `condition` is an early exit *on top of* that timer: it is
  interpolated at pause time, stored on the sentinel, and re-evaluated with
  transition-`when` syntax by
  [`resume-wait.ts`](../../packages/platform-api/src/handlers/processes/resume-wait.ts)
  (`resumeReason: condition_met`). That runs whenever something may have made
  the condition true — a spawned child finishing (by auto-runner, task, cowork session) or being cancelled, the run
  parking on its wait after its children already ended — and again on every
  cron-heartbeat sweep, which is what resolves a plain `duration` / `deadline`
  and backstops a missed event. Callers can race, so the resume is a guarded
  write: exactly one wins. Besides this run's step outputs the condition can
  read the reserved `children` root — the runs this run's `spawn` steps fired:
  `children.allFinished` (every child completed or failed; true when none
  were spawned), `children.totalCount`, `children.completedCount`,
  `children.failedCount`. `children.allFinished == true` is the spawn + wait
  join ([ADR-0018](../adr/0018-fan-out-is-child-workflows.md)). Outside a
  `wait` condition `children` is an unknown root and the expression throws.
- `collect` returns `{ children: [{ instanceId, definitionName, status, error,
  output }], count, completedCount, failedCount }` for the runs this run
  spawned ([`collect.ts`](../../packages/core-actions/src/handlers/collect.ts)).
  `output` is the child's `variables[step]` when `config.step` is set (`null`
  if that step never produced output), otherwise all of the child's
  `variables`. Children that failed or are still running are listed too — the
  next step decides what a partial result means. Read on demand from the
  children, so nothing is ever written into the parent when a child finishes.
- `run-workflow` is spawn + wait + collect for one child in one step
  ([`run-workflow.ts`](../../packages/core-actions/src/handlers/run-workflow.ts)).
  Config is a spawn target (`definitionName`, `definitionVersion`,
  `triggerName`, `payload`) plus `timeout` — an ISO 8601 duration (`P14D`,
  `PT2H`; no years or months), interpolated at run time, so
  `P${triggerContext.days}D` needs no script step — and an optional `step` that
  narrows the output like `collect`'s. The child is started with
  `continueOnSpawnError: false`, so a bad payload fails the step. The step's
  output is `{ instanceId, definitionName, status, error, output }` for **the
  child this step execution started** — a loop that comes back to the step gets
  its new child, never an earlier one. It parks on the same `__wait` sentinel as
  `wait` (with the child's id on it), and resumes the moment that child
  completes or fails, or at the timeout with the child's current status; branch
  on `output.status` / `output.output.*`. The timeout does **not** cancel the
  child — it keeps running, and a later step can cancel it by
  `output.instanceId`. While parked, the step execution's output is
  `{ instanceId, definitionName, step? }` of the child it waits on. Use
  `spawn` / `wait` / `collect` for fan-out.
- `email` supports `cc` / `bcc` / `replyTo` / `html` and is **rate-limited**
  (default 50/run, 30/minute) in [`email.ts`](../../packages/core-actions/src/handlers/email.ts).
- `http` never throws on a non-2xx response — it returns `{ status, headers, body }`;
  only transport failures throw ([`http.ts`](../../packages/core-actions/src/handlers/http.ts)).

## Two expression languages — do not mix them

| Use site | Syntax | Roots available | Source |
|----------|--------|-----------------|--------|
| Transition `when`, `wait` `condition` | bare, no `${}`: `verdict == "x"`, `output.f > 1`, `&&`, `\|\|`, `!` | `output`, `variables`, `verdict`; `children` in a `wait` `condition` only | [`expression-evaluator.ts`](../../packages/workflow-engine/src/expressions/expression-evaluator.ts) |
| Action configs, `spawn` payloads, `assignedTo`, `params[].default`, step `env`, http body | `${...}` templates with dot/index paths | `steps`, `item` (in `forEach`), `triggerPayload`, `triggerContext`, `variables`, `secrets` | [`interpolation.ts`](../../packages/platform-core/src/interpolation.ts) |
| Agent/script `stepParams` | `${...}` templates with dot/index paths | `steps`, `triggerPayload`, `triggerContext`, `variables` | [`step-params.ts`](../../packages/platform-core/src/workflows/step-params.ts) |

Notes that trip people up:
- `triggerInput` is the workflow's **total input contract**, and every trigger
  validates against it (ADR-0012). Its values arrive at runtime as
  `${triggerPayload.*}`, not `${triggerInput.*}` — identically whether a manual
  form, a webhook body, or a cron row's static payload supplied them.
- `${triggerContext.*}` is the transport escape hatch (webhook
  `headers`/`query`/`method`/`path`, cron `firedAt`/`schedule`). It carries no
  declared input, and bare identifiers deliberately do **not** fall through to
  it — a step reading it has knowingly coupled itself to one trigger kind.
- `${steps.<id>.<path>}` reads a previous step's output; `getPath` supports
  `a.b`, `a.0.x`, and `a[0].x`, and returns empty for missing paths.
- `stepParams` on an agent or script step map run values onto the step's
  flat input (`"pdfPath": "${steps.register_version.pdfPath}"`), so an Agent
  reads the same top-level fields in a workflow as in its Eval Cases. A param
  holding `${...}` wins over the previous step's output on a key clash; a
  literal param stays a default it overrides. A reference that resolves to
  nothing (missing or `null`) fails the step, and `${secrets.*}` never resolves (the input is
  audited) — [`step-params.ts`](../../packages/platform-core/src/workflows/step-params.ts).
- Step ids inside a bare expression must use **underscores**: the parser reads
  `output.spawn-perspectives.x` as subtraction. `${...}` templates are unaffected.
- `${secrets.NAME}` resolves in any action config field (never in transition
  `when` or human-step config) and is **not scrubbed from output**: handlers
  that echo their interpolated config persist it —
  [`reshape.ts`](../../packages/core-actions/src/handlers/reshape.ts) returns its
  `values`, [`email.ts`](../../packages/core-actions/src/handlers/email.ts) writes
  back `to`/`subject`. Keep `${secrets.*}` in fields that are not echoed: `http`
  url/headers/body (only the *response* is stored) and `email` `body`/`html`.

## Human steps — richer than "a form"

All on `WorkflowStepSchema` in
[`workflow-definition.ts`](../../packages/platform-core/src/schemas/workflow-definition.ts);
shared sub-schemas (`StepUiSchema`, `StepParamSchema`, `VerdictSchema`,
`SelectionSchema`) live in `process-definition.ts`.

| Capability | Field | Notes |
|-----------|-------|-------|
| Custom UI component | `ui.component` + `ui.config` | Resolved by [`task-body-registry.tsx`](../../packages/platform-ui/src/components/tasks/task-body-registry.tsx); registered ids are `file-upload`, `assignment-table`, `table-editor` (each renders its own view). Each component's accepted config is a schema in [`step-ui-config.ts`](../../packages/platform-core/src/schemas/step-ui-config.ts) — `table-editor` takes `columns` (kinds: `static`, `single-select`, `multi-select`, `text`, `avatar`), `assignment-table` takes `assignees`/`priorities`, `file-upload` takes `acceptedTypes`/`minFiles`/`maxFiles`. Unknown ids fall back to the params/verdict/selection views |
| Collected inputs | `params` (human steps and L3 agent steps) | `StepParamSchema` fields: `type` (widget hint — `textarea`, `multiselect`, … falling back to text), `options` (dropdown), `default` (`${...}`-interpolated when the task is created, so a form opens on an earlier step's draft — [`step-params.ts`](../../packages/platform-core/src/workflows/step-params.ts); if any placeholder resolves to nothing or `null` — even inside a wider template — the field opens empty; defaults without `${...}` pass through unchanged; structured output is JSON-serialised for text-type fields; `${secrets.*}` never resolves), `required`, and `requiredForVerdicts` (blocks only the named verdicts; any value marks the field required on a verdict form, and a task with no verdict buttons ignores it) |
| Business verdicts | `verdicts` | `VerdictSchema`: `target` + `label`, `intent` (`success`/`danger`/`warning`/`neutral`), `requiresComment`. Defaults filled by [`verdicts.ts`](../../packages/platform-core/src/schemas/verdicts.ts). Routed by transition `when: verdict == "..."` |
| Comment requirement | `comment` | `StepCommentSchema`: `requiredForVerdicts` lists the verdicts that need a comment, on a human step or an L3 agent step, and replaces each verdict's `requiresComment`; an empty list requires none. Unset, `revise` needs one and other verdicts follow `requiresComment`. Enforced server-side when the task completes. A human step with no `verdicts` shows approve and revise, so the list applies to those; a step with `params` or a custom `ui` and no `verdicts` has no comment box. |
| Pick from a list | `selection` | `SelectionSchema`: a number (exact count) or `{ min, max }` range |
| **Dynamic assignee** | `assignedTo` | `${...}`-interpolated user id; valid on `executor: human` and on `executor: agent` at L3 (it names who reviews the agent's output); the task is created `claimed`, or left `pending` for the step's role (audited as `task.assignee_unresolved`) when the value names nobody or a user who is not a member of the run's workspace. Exception: a human step whose task the run route creates (the step current when its loop reaches it) pins any resolved value `claimed` without a membership check, and fails the run when the value resolves empty or is an email that matches no user — [`step-assignee.ts`](../../packages/platform-core/src/workflows/step-assignee.ts), [`workflow-engine.ts`](../../packages/workflow-engine/src/engine/workflow-engine.ts), [`agent-step-executor.ts`](../../packages/agent-runtime/src/runner/agent-step-executor.ts), [`run/route.ts`](../../packages/platform-ui/src/app/api/processes/[instanceId]/run/route.ts) |
| Role gating | `allowedRoles` | **Enforced on claim and complete** ([ADR-0019](../adr/0019-workspace-scoped-roles.md)): the caller must hold one of the listed Roles in the run's workspace. Absent or empty means any workspace member, as before. Roles are granted per workspace (`mediforce namespace set-member-roles`), and a role nobody holds makes the step unclaimable by design — the 403 names the role and the fix. The gate reads the array off the run's pinned definition, not `HumanTask.assignedRole`, which only ever holds `allowedRoles[0]`. This is the *step* gate; who may start or change the workflow at all is the Access tab — see "Three things called roles" |

What a human task can *submit back* is a discriminated union in
[`task-completion.ts`](../../packages/platform-core/src/schemas/task-completion.ts):
`verdict`, `params`, `verdict-with-params`, `upload` (pairs with `file-upload`),
`assignment` (item→assignee rows — `assignment-table`), and `rows` (edited table
rows — `table-editor`). The completion kind, not just the component, is what
shapes the step output.

## Scripts — inline vs command

Runtimes and how each is launched are the `RUNTIME_CONFIG` map in
[`script-container-plugin.ts`](../../packages/agent-runtime/src/plugins/script-container-plugin.ts).

| Mode | Set | Image | Runs |
|------|-----|-------|------|
| Inline | `inlineScript` + `runtime` | auto per runtime (override with `image`) | `javascript` (`node`), `python` (`python3`), `r` (`Rscript`), `bash` (`sh`) |
| Command | `command` + a file the workflow carries, `image`, or `dockerfile` (carried, or `repo`+`commit`) | the named/built image | any shell command in that image |

Every script reads `/output/input.json` and writes `/output/result.json`. The
working directory is `/workspace` (the per-run git worktree). A script directly
after a `file-upload` step gets the uploads as top-level `files` in `input.json`;
each is downloaded to `/data/<index>/<name>` (read-only) and its path set in
`files[].localPath`, the same as for agent steps. A human step's uploads are
never in `/workspace/.mediforce/output/` — that holds only what container steps
wrote to `/output`.

**Each step gets its own `/output`.** It is the step's folder in the run
worktree, `/workspace/.mediforce/output/<stepId>/`, emptied when the step
starts ([ADR-0030](../adr/0030-agent-step-output-contract.md)): what a step
leaves there becomes a downloadable Output File and stays at that path. The
next step's `/output` is a different folder, so a step reading `/output/<file>`
from an earlier step fails with `FileNotFoundError`. A file handed from one
step to the next is written to `/output` (so it is kept and downloadable) and
read from `/workspace/.mediforce/output/<producing-step-id>/<file>`, which
every container mounts. An agent step is told where they are: its prompt lists,
per earlier step, its result and the paths of its Output Files.
Small values need no file at all: `result.json` is the step's output and
later steps read it as `${steps.<id>.<field>}`. A third mode is
`plugin: databricks-job`, which requires step-level `databricks`
(`DatabricksJobConfigSchema`) instead of `script`. A fourth is
`plugin: databricks-sql`, which runs one statement against a Databricks SQL
Warehouse and requires step-level `databricksSql`
(`DatabricksSqlConfigSchema`) — no job or notebook needed.

**Runtime auto-selection is inline-only.** A `command` can only execute code
already reachable in the container: **carried by the workflow** and mounted at
`/artifacts`, baked into the image, present at `/workspace` (via
`workspace.remote`), or self-contained (`python3 -c "..."`).

A carried `Dockerfile` starts from the language's own image (`python:3.12-slim`,
`node:22-slim`, `rocker/r-ver:4.4`), not a bare OS image: a distribution's
system Python is externally managed and `pip install` into it fails. Where a
different base is unavoidable, install into an environment the image makes
itself — a `venv` on the PATH, `renv`, a local `node_modules` — rather than
globally.

To run a script *file*, the first option is to carry it: `artifacts` on the
definition holds text files, they are mounted read-only at `/artifacts`, and a
step runs one as `python3 /artifacts/scripts/poll.py` — no repository, no
commit, no checkout, and it versions with the workflow
([container-steps.md](container-steps.md)). A carried `Dockerfile` builds the
same way, from the carried files as its build context. The `repo` + `commit`
form is for a build context that genuinely lives in a repository — a real one
the author names — and it triggers the golden-rules §2 pinning rules; never
invent a URL or a SHA to satisfy the shape. `workspace.remote` remains for a
per-run worktree. Inline scripts need none of this, which is why they are the
default for small glue.

## Models

Full model IDs come from the OpenRouter-synced registry, populated by
[`sync-models.ts`](../../packages/platform-api/src/handlers/models/sync-models.ts)
and queried with `mediforce model list` / `mediforce model validate` (both need
a deployment + API key). Offline, pin a concrete full ID
(`anthropic/claude-sonnet-5.5`). An OpenRouter moving alias (`~…-latest`) is
refused by an Eval Run; the CLI's short names (`sonnet`, `opus`, `haiku`) are
accepted but also move under the same string, so a qualification against them
goes silently stale — avoid them in new steps.
That plugin runs Anthropic models only, so the step editor's model picker lists
only `anthropic/*` models for it — a plugin declares this in its capability
metadata (`modelProviders`); `opencode-agent` declares none and runs any provider.
Where the platform picks a model for a call nobody saves (assistants, cowork
chat, voice synthesis) it is `DEFAULT_MODEL`, OpenRouter's newest-Sonnet alias
`~anthropic/claude-sonnet-latest`. A default that gets saved (a new agent, an
agent or cowork chat step the editor creates — added by hand or by the AI
Assistant, or from the new-workflow template — a new LLM judge, a seeded agent)
is pinned instead to the newest concrete Sonnet the registry lists
(`pinDefaultModel`), or to `FALLBACK_PINNED_MODEL` while the registry lists
none — never the alias. So a workflow authored when Sonnet 5.5 is newest keeps
naming Sonnet 5.5 after Sonnet 6 ships, and its step fingerprint and scored
Evaluator versions keep meaning the model they were qualified with
([`model-registry.ts`](../../packages/platform-core/src/schemas/model-registry.ts)).
An Eval Run evaluates exactly the model the step pins (its own, or its Agent's
when it names none). The server enforces the pin: an Evaluator version whose
judge names a `~` alias, and an Eval Run on a step whose model is one, are
refused ([ADR-0023](../adr/0023-step-evaluation.md) D5, D7).

## Agents — autonomy, reliability, review, internet access

Control fields deciding *how supervised* an `agent` step is and *what it may
reach*. All on `WorkflowAgentConfigSchema` / `WorkflowStepSchema` in
[`workflow-definition.ts`](../../packages/platform-core/src/schemas/workflow-definition.ts);
the control-mode mapping is golden-rules §5 + [ADR-0014](../adr/0014-control-mode-ui-concept.md)
/ [ADR-0008](../adr/0008-step-executor-model.md). The rows point at the runtime
that *enforces* each one — the behaviour is not visible from the schema.

| Capability | Field | Where the behaviour is defined |
|-----------|-------|-------------------------------|
| Autonomy L0–L4 — silent / shadow / annotate / human-review / autopilot | `autonomyLevel` | [`agent-runner.ts`](../../packages/agent-runtime/src/runner/agent-runner.ts) decides `appliedToWorkflow` + pause/escalate per level |
| What happens on failure | none — a timeout, error, `outputSchema` violation or failing production Evaluator always escalates the run to a person (the instance pauses) | [`fallback-handler.ts`](../../packages/agent-runtime/src/runner/fallback-handler.ts) |
| Typed output | `agent.outputSchema`, or the Agent's `outputSchema` when the step sets none (inline JSON Schema; top-level `type: object`, `required` and per-property `type` — `string`, `number`, `integer`, `boolean`, `null`, `array`, `object` — are checked) — `executor: agent` steps only, rejected elsewhere | shown to the agent in its prompt; [`agent-runner.ts`](../../packages/agent-runtime/src/runner/agent-runner.ts) validates `result`, reshapes a violating one with one LLM call on the step's model (the agent is not rerun; only what the result already says is used) inside the same step timeout, then escalates with reason `output_schema` ([ADR-0023](../adr/0023-step-evaluation.md) D13) |
| Built-in approve/revise loop | `review` (`type`: `human`/`agent`/`none`, `maxIterations`, `timeBoxDays`) + L3 | iteration cap enforced by [`review-tracker.ts`](../../packages/workflow-engine/src/review/review-tracker.ts) + [`workflow-engine.ts`](../../packages/workflow-engine/src/engine/workflow-engine.ts); L3 task creation in [`agent-step-executor.ts`](../../packages/agent-runtime/src/runner/agent-step-executor.ts) |
| Skills | `agent.skills` — catalog `(namespace, id)` references, added to the step's agent's Skills; a step Skill replaces the agent's Skill of the same id | resolved by [`resolve-skills-for-step.ts`](../../packages/agent-runtime/src/skills/resolve-skills-for-step.ts), offered through the `/plugin` folder ([ADR-0027](../adr/0027-step-adds-catalog-skills.md)) |
| Script container limits | `script.resources` (`memory` `"512m"`/`"16g"`, `cpus`) — script steps only; default 8g / 2 | [`script-resources.ts`](../../packages/agent-runtime/src/plugins/script-resources.ts) clamps the request to the deployment's `SCRIPT_MAX_MEMORY` / `SCRIPT_MAX_CPUS` (default 8g / 2) and logs any clamp in the step's activity |
| Step time limit | `agent.timeoutMinutes` (default 30) | [`agent-runner.ts`](../../packages/agent-runtime/src/runner/agent-runner.ts) races the run against it, then escalates with reason `timeout` |
| Built-in tools | none — every Claude Code step gets `Bash, Read, Write, Edit, Glob, Grep`; no internet tools (`WebSearch`, `WebFetch`). Reach the network through an MCP server bound to the agent | [`claude-code-agent-plugin.ts`](../../packages/agent-runtime/src/plugins/claude-code-agent-plugin.ts) |
| Fail-soft (advance despite a step error) | `continueOnError` — **`action` steps only** | the only runtime branch honouring it is the action-executor catch in [`run/route.ts`](../../packages/platform-ui/src/app/api/processes/[instanceId]/run/route.ts): marks the step `failed`, logs a warning + audit entry, advances with `{}`. Agent/script/human/cowork steps ignore it; a failed `agent` step escalates to a person |

`review.timeBoxDays` is accepted by the schema but **not enforced at runtime** —
only `maxIterations` is checked. Treat it as declarative-only.

Every agent step's Agent Run keeps its **Agent Trajectory** — the tool calls and
results the agent made — readable with `mediforce agent-run trajectory <id>`,
and a verdict on an L3 review, or a human step's verdict sending it back, becomes a `human_verdict` **Score** on that run
(`mediforce score list`). Neither is configured per step. See
[`container-steps.md`](container-steps.md#result-and-agent-trajectory).
Evaluators, Eval Cases and the MCP eval policy of an agent step live outside
the definition — see [`step-evaluation.md`](step-evaluation.md).

Which runtime actually runs an `agent`/`script` step is the registered plugin
(via `step.plugin` / Agent Definition `runtimeId`): `claude-code-agent` is the
default executor, with `opencode-agent`
([`opencode-agent-plugin.ts`](../../packages/agent-runtime/src/plugins/opencode-agent-plugin.ts))
as an alternative, plus `script-container`, `databricks-job` and
`databricks-sql` for `script` steps. All live in
[`agent-runtime/src/plugins/`](../../packages/agent-runtime/src/plugins/).

## Tools & MCP governance

A workflow gives an agent external tools by **referencing an Agent Definition**
(`step.agentId`), which carries the canonical MCP server bindings; the step may
only *narrow* them. Tool Catalog entries and Agent Definition bindings are
platform setup (`MANUAL`) — the production checklist is golden-rules §7.

| Capability | Field / schema | Source |
|-----------|----------------|--------|
| Reference a governed agent from a step | `step.agentId` | `WorkflowStepSchema` ([`workflow-definition.ts`](../../packages/platform-core/src/schemas/workflow-definition.ts)) |
| Agent's canonical MCP bindings (stdio or http, each a `catalogId` reference) | `AgentDefinition.mcpServers` | [`agent-definition.ts`](../../packages/platform-core/src/schemas/agent-definition.ts) + [`agent-mcp-binding.ts`](../../packages/platform-core/src/schemas/agent-mcp-binding.ts) |
| Per-step narrowing (subtractive only — `disable` server or `denyTools`) | `step.mcpRestrictions` | `StepMcpRestrictionSchema` ([`agent-mcp-binding.ts`](../../packages/platform-core/src/schemas/agent-mcp-binding.ts)) |
| Workspace MCP server catalog (stdio command, or http url with `headers`/`oauth` auth) | `ToolCatalogEntrySchema` | [`agent-mcp-binding.ts`](../../packages/platform-core/src/schemas/agent-mcp-binding.ts) |
| OAuth providers for http MCP servers | `OAuthProviderConfigSchema` | [`oauth-provider.ts`](../../packages/platform-core/src/schemas/oauth-provider.ts) |
| Inline step-level MCP (**deprecated** — use `agentId`) | `agent.mcpServers` / `cowork.mcpServers` | `McpServerConfigSchema` ([`mcp-server-config.ts`](../../packages/platform-core/src/schemas/mcp-server-config.ts)) |

What a step takes from the Agent its `agentId` names, resolved per run by
[`resolve-agent-defaults.ts`](../../packages/platform-ui/src/lib/resolve-agent-defaults.ts)
and [`execute-agent-step.ts`](../../packages/platform-ui/src/lib/execute-agent-step.ts):
the Agent's `systemPrompt` goes into the prompt ahead of `step.agent.prompt`; its
`foundationModel` and `outputSchema` apply only where the step leaves
`step.agent.model` / `step.agent.outputSchema` unset; its Skills come first,
with `step.agent.skills` added on top. A step naming no image is given the
Agent's image when the workflow is saved and keeps it
([ADR-0029](../adr/0029-agent-evaluation.md) decision 9).

The effective tool set a step actually gets — agent bindings minus step
restrictions — is computed at runtime by
[`resolve-effective-mcp.ts`](../../packages/platform-core/src/mcp/resolve-effective-mcp.ts)
and [`resolve-mcp-for-step.ts`](../../packages/agent-runtime/src/mcp/resolve-mcp-for-step.ts).

## Notifications

A workflow can push notifications to roles on lifecycle events, via
`notifications[]` on the definition (`ProcessNotificationConfigSchema` in
[`process-config.ts`](../../packages/platform-core/src/schemas/process-config.ts)).

| `event` | Fires when | Dispatch |
|---------|-----------|----------|
| `task_assigned` | a human task is created/assigned | resolved to role members and sent via `NotificationService` ([`notification-service.ts`](../../packages/platform-core/src/interfaces/notification-service.ts)); the email links to the task page (`<base URL>/<workspace>/tasks/<taskId>`, the `platform.baseUrl` setting first, then `APP_BASE_URL` / `NEXT_PUBLIC_APP_URL`) |
| `agent_escalation` | an agent run escalates to a human | dispatched in [`workflow-engine.ts`](../../packages/workflow-engine/src/engine/workflow-engine.ts) (`getUsersByRoleInNamespace` → `NotificationService.send`, so a role grant narrowed to another workflow is not notified — ADR-0019) |

Channel + address shape is `NotificationTargetSchema` (`email` / `webhook`) in
the same file. Only `email` is delivered. Machine receivers subscribe per
workspace instead, with outbound event webhooks
([ADR-0033](../adr/0033-outbound-event-webhooks.md), `mediforce
webhook-subscription`), which cover every workflow without a definition change.

## Cowork — chat & voice-realtime

`WorkflowCoworkConfigSchema` in
[`workflow-definition.ts`](../../packages/platform-core/src/schemas/workflow-definition.ts).
Beyond "live collaboration" it can extract a **structured artifact** from the
conversation.

| Capability | Field | Notes |
|-----------|-------|-------|
| Mode | `agent` = `chat` \| `voice-realtime` | per-mode config under `chat` / `voiceRealtime` |
| Steer the session | `systemPrompt` | free text |
| Typed artifact out | `outputSchema` (inline JSON Schema; `required` and per-property `type` are checked, as for `agent.outputSchema`) **or** `outputSchemaRef` | `outputSchemaRef: "workflow-definition-authorable"` reuses the WD authorable schema; resolved by `resolveCoworkOutputSchema` in the same file |
| Voice tuning | `voiceRealtime.{voice, model, synthesisModel, maxDurationSeconds, idleTimeoutSeconds}` | only for `voice-realtime` |

`outputSchemaRef` is the mechanism behind the voice/chat **workflow-designer**
apps — the session output is itself a validated WorkflowDefinition.

## Triggers & trigger input

Triggers are **not** declared on the definition. They are independent, mutable
resources on the unified `triggers` table (`TriggerResourceSchema` in
[`trigger.ts`](../../packages/platform-core/src/schemas/trigger.ts)), attached to a
workflow out-of-band and managed via
`mediforce workflow trigger-add|trigger-list|trigger-update|trigger-start|trigger-stop|trigger-remove`,
the UI **Triggers** tab, or `POST /api/workflow-definitions/:name/triggers`. The
`manual` trigger is a per-workflow singleton auto-seeded on register (hand-start
works by default). A cron payload can be supplied with `--payload '<json object>'`
on `trigger-add` / `trigger-update`; it must satisfy the workflow's `triggerInput`
contract. See [ADR-0011](../adr/0011-triggers-detached-unified-resource.md).

`TriggerTypeSchema` has exactly three types, routed the same way regardless of
how they are attached (`event` is reserved for the future — not in the enum, no
router, do not author it):

| `type` | Routed by | Notes |
|--------|-----------|-------|
| `manual` | [`manual-trigger.ts`](../../packages/workflow-engine/src/triggers/manual-trigger.ts) | form values come from `triggerInput`; no transport, so `triggerContext` is empty |
| `webhook` | [`webhook-router.ts`](../../packages/workflow-engine/src/triggers/webhook-router.ts) | typed `method` + `path` (exact match, no globbing) narrowed by `WebhookTriggerConfigSchema`; the JSON body's **top-level keys map 1:1 onto `triggerInput`** and are validated (400 + per-field `details` on mismatch); the remaining HTTP envelope goes to `triggerContext` — credential headers are stripped. A user caller (personal access token or session) must be a member of the URL's workspace and hold the workflow's `run` role, and the run records their uid as `createdBy`; the system `PLATFORM_API_KEY` bypasses both and records `webhook` |
| `cron` | [`cron-trigger.ts`](../../packages/workflow-engine/src/triggers/cron-trigger.ts) | `schedule` cron string; scheduler is deployment-side. An optional static `config.payload` per row is the tick's input, validated at attach time and again at fire time (drift skips the tick with a reason); `schedule`/`firedAt` go to `triggerContext` |

Firing a webhook with a personal access token (ADR-0032) — the run is recorded
as the token's user, who needs membership and the workflow's `run` role:

```bash
curl -X POST "$MEDIFORCE_URL/api/triggers/webhook/<namespace>/<workflowName>/<path>" \
  -H "Authorization: Bearer mf_pat_…" \
  -H "Content-Type: application/json" \
  -d '{"<triggerInput field>": "<value>"}'
```

The response is `202 { runId, statusUrl }`; poll `statusUrl` for completion.

`triggerInput` (`TriggerInputFieldSchema`) is the contract every trigger
validates against, and doubles as the manual-start form. Spawned child runs use
the same contract. Each field has a `type` of `string` / `number` / `boolean` /
`date` / `datetime` / `select` / `multiselect` / `textarea` / `object`, plus
`options` / `default` / `required` (it extends `StepParamSchema`). `object`
holds an opaque JSON object the definition does not enumerate — the way a
proxied third-party body enters a run; the Start Run form renders it as a JSON
textarea. Validation is **total and always on**: undeclared fields are a hard
error, and an empty/absent `triggerInput` means the payload must be empty.

A field's `default` belongs to the contract, not the form: `validatePayload`
fills it in for every field a firing omitted (`undefined` / `null` — a supplied
`false` / `0` / `''` survives) and the manual, webhook, cron and `spawn` paths
all fire with that resolved payload, so a `required` field with a `default` is
satisfiable by a cron row carrying no payload. Defaults are type-checked like
any other value. See
[`payload-validator.ts`](../../packages/platform-core/src/validation/payload-validator.ts)
and the field-by-field tour in
[`07-trigger-varieties.wd.json`](../workflow-examples/07-trigger-varieties.wd.json).

## Workflow-level fields (the envelope)

Beyond `steps` / `transitions`, on `WorkflowDefinitionBaseSchema` in
[`workflow-definition.ts`](../../packages/platform-core/src/schemas/workflow-definition.ts).

| Capability | Field | Notes |
|-----------|-------|-------|
| Listing visibility | `visibility` = `public` \| `private` (default `private`) | `WorkflowVisibilitySchema` |
| Declared roles | `roles` | **Declares a vocabulary; grants nothing.** See "Three things called roles" below |
| Run-wide / per-step config | `env` (workflow + step level) | non-secret config; values may reference `{{SECRET_NAME}}` |
| Agent context preamble | `preamble` | prepended context for agent steps |
| Git-import provenance (no runtime effect) | `source` (`WorkflowSourceSchema`, `{url, path, commit}`) | informational only — see [ADR-0009](../adr/0009-workflow-import-scope-boundary.md) |
| Copy lineage | `copiedFrom` | namespace/name/version this WD was duplicated from |
| Shared `/workspace` git worktree per run | `workspace.remote` (`WorkflowWorkspaceSchema`) | one worktree on branch `run/<runId>`, mounted into every step; committed per-step, never pushed |
| Carry values into the next run | `inputForNextRun` → `/output/previous_run.json` | golden-rules §8 |

The authorable surface (what the design LLM may emit) is `WorkflowAuthorableSchema`
in the same file — server-managed and lifecycle fields are excluded by construction.

### Three things called roles — and only two of them grant anything

The word appears three times around a workflow, and they are not the same thing
([ADR-0019](../adr/0019-workspace-scoped-roles.md)):

| | Where it lives | What it does |
|---|---|---|
| `roles` | the WD envelope, **authored** | *Declares* the role names this workflow expects — `["reviewer", "biostatistician"]`. Grants nobody anything, gates nothing, and is checked by no code path. Its one job is telling a deployment that imports this package what to grant, which is why it survives: the role pick-list in the editor is the union of roles already granted in the workspace with the ones definitions declare |
| `step.allowedRoles` | each human step, **authored** | Who may claim and complete *that step*. **Enforced** on claim and complete. Travels with the package, because "a reviewer does this step" is a property of the process |
| Access tab (`run` / `edit`) | the workflow's **Access** tab, operational | Who may start a run of this workflow, and who may change it (register a version, archive, delete, transfer, set visibility, move the default version). **Enforced.** Deliberately *not* in the WD: it is mutable and local, and registering v8 must not silently rewrite permissions |

Who actually *holds* a role is none of the three: roles are granted per member,
per workspace (optionally narrowed to one workflow), from workspace **Settings →
Members**, `mediforce namespace set-member-roles`, or
`PUT /api/namespaces/:handle/members/:uid/roles`.

Empty or absent means "any workspace member" at every level, so a workflow that
sets none of this behaves exactly as it did before roles were enforced. A role
nobody holds is the opposite: the gate naming it is closed to everyone, which is
correct (an approval control that opens when unconfigured is the worse failure)
and is why both the step editor and the Access tab warn about it.

**Nothing starts empty any more, for a workflow a person creates.**
[ADR-0020](../adr/0020-built-in-roles-and-default-workflow-access.md) ships four
built-in roles and writes them into the two enforced places as defaults:

| Role | May |
|---|---|
| `executor` | start runs |
| `editor` | change the workflow |
| `reviewer` | act on its human steps |
| `workflow-manager` | all three |

Registering a workflow's **first version** seeds its Access tab with
`run: [executor, workflow-manager]` and `edit: [editor, workflow-manager]`, and
adding a human block in the editor starts its `allowedRoles` at
`[reviewer, workflow-manager]`. Both are ordinary values on the two lists above,
and nothing recognises these names in the gate itself — a role holds a privilege
only where a list names it.

On the Access tab the built-ins are a **floor**, not just a starting point: a
verb you restrict always keeps the built-in roles that carry it, so restricting
`run` to `qa-lead` stores `[executor, workflow-manager, qa-lead]` and the tab
shows those two as locked chips. The way back to "any member" is the verb's
**restrict** toggle, not removing chips.

A restricted **step** has a floor too, and it is exactly one role:
`workflow-manager` can act on any human step, whatever its `allowedRoles` say.
An imported package whose step allows `engineer` is still actionable by a
workflow manager. The floor is applied where the gate reads rather than written
into the list, because `allowedRoles` travels with the package and rewriting it
would put this deployment's vocabulary into someone else's workflow — the chips
in the step editor stay exactly what the author wrote. `reviewer` gets no such
standing despite carrying `act`: it is an ordinary process role that authored
definitions already name, and widening it would let a grant made for one step
claim every other one. Its `act` verb shows up where it is honest — as the role
a new human step is seeded to allow.

An empty `allowedRoles` is untouched in both cases: no restriction means any
workspace member, and a floor there would gate a step that is open today.

Two exceptions keep this deployable: a workflow **registered by automation**
(the CLI, an import, the seeded builtins) stays open, because a system actor
has no uid to grant the matching role to, and **workflows that predate
ADR-0020** are untouched. The person who registers a workflow is granted
`workflow-manager` narrowed to it, which is what stops the seeded `edit` list
from refusing them their own second Save.
