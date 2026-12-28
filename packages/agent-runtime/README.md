# @mediforce/agent-runtime

Executes a step that runs code — an LLM agent in a container, a deterministic
script, or a Databricks job or SQL statement. Owns the `StepExecutorPlugin`
contract, plugin dispatch, the output envelope, autonomy enforcement, and
fallback handling; also per-step MCP and Skill resolution, MCP OAuth, the run
workspace, Agent Trajectory recording and the LLM judges behind `llm_judge` and
`expected_output` Evaluators.

The engine decides *which* step runs next; this package decides *how* that step
actually executes and whether its result is trustworthy enough to continue.
Depends on `platform-core` (and optionally `container-worker`); `platform-api`
composes it.

Mechanics live with their owners: mounts, `result.json`, the `outputSchema`
reshape, the trajectory, commits and MCP startup in
[`docs/reference/container-steps.md`](../../docs/reference/container-steps.md);
the plugins in [`src/plugins/README.md`](src/plugins/README.md); what a judge
reads in [`docs/reference/step-evaluation.md`](../../docs/reference/step-evaluation.md#evaluators).

## The contract

A plugin implements `initialize(context)` then `run(emit)`, and emits **exactly
one `result` event** conforming to `AgentOutputEnvelopeSchema`, which carries
`confidence` (0.0–1.0) and `confidence_rationale`. An agent step's result is
`/output/result.json` and nothing else counts
([ADR-0030](../../docs/adr/0030-agent-step-output-contract.md)).

**Plugins do not implement autonomy.** `AgentRunner` applies it *after* `run`
returns, from the step's `autonomyLevel`. A plugin that decides for itself
whether its answer was good enough has taken a governance decision out of the
workflow definition, where it is auditable, and buried it in code. Nothing
routes on `confidence`: it is recorded, and Eval Runs report its calibration.

Timeouts and errors are envelope outcomes too: `FallbackHandler` escalates
them to a person, never an exception a plugin swallows. `AgentStepExecutor`
writes the reason of every escalation that fails the step to the step
execution's and the run's `error`.

**An `outputSchema` repair may rearrange, never invent.** `repairOutput`
(`output-schema.ts`) reshapes with one `context.llm` call, and a reshaped result
carrying a value the original does not contain is rejected. The original stays
in an annotation and in the `agent.run` audit event (`reshapedBy`,
`originalResult`). A repair the step timeout cuts short is not aborted; its late
answer is dropped. A plugin that commits `result.json` reshapes through
`context.conformResult` first; the runner reshapes only what a plugin emits
without doing so.

**The runner stays free of `platform-api`.** Production Evaluators reach it as
an injected `context.outputGate` (supplied by `executeAgentStep`), run after
`outputSchema` and before autonomy routing.

## Rules

**Register plugins in one place.** Built-in plugins are registered by
`registerBuiltInPlugins()` (`src/runner/built-in-plugins.ts`), which
`packages/platform-api/src/services/platform-services.ts` — the composition
root — calls on its `PluginRegistry`. Nothing self-registers on import.
Register a factory, not an instance: plugins keep run state on `this` between
`initialize` and `run`, so a shared instance lets concurrent runs overwrite
each other's context.

**Spawn strategy is chosen for you.** `LocalDockerSpawnStrategy` by default;
`REDIS_URL` switches to `QueuedDockerSpawnStrategy`, which hands work to
[`@mediforce/container-worker`](../container-worker/README.md), and
`SPAWN_MODE=kuber` to `KubernetesJobSpawnStrategy`, which runs each step as a Job
([`deploy/`](../../deploy/README.md)). Plugins never
shell out to `docker` directly.

**The agent CLI spawns stdio MCP servers, not the platform.** The base plugin
resolves the step's servers once (`buildMcpServers`: secrets, OAuth header, eval
record/replay tape) and each runtime writes that one list into its own config.
A server that fails to start is a status warning on the run, never a step
failure — timeouts and per-runtime limits are in
[container-steps](../../docs/reference/container-steps.md#mounts).

**`MOCK_AGENT=true` replaces `claude-code-agent` with `MockAgentPlugin`,**
returning fixture data instantly. This is what makes UI development and E2E runs
possible without API keys or Docker.
