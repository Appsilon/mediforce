# Step execution plugins

The container plugins subclass `ContainerPlugin` — the agent ones through
`BaseContainerAgentPlugin`, `script-container` directly: same Docker envelope,
same `/output` handoff files, same `AgentOutputEnvelopeSchema` result, same
audit events. What differs is the command run inside the container. The
Databricks plugins call a REST API instead and emit the same result shape.

That uniformity is the point. A workflow author composes LLM steps and
deterministic steps the same way, and a reviewer reads one shape of audit trail
regardless of what produced it.

## The plugins

| Registered as | File | What it runs |
|---|---|---|
| `claude-code-agent` | `claude-code-agent-plugin.ts` | Claude Code in Docker. The default agent plugin. |
| `opencode-agent` | `opencode-agent-plugin.ts` | OpenCode — local Ollama or cloud providers, same envelope, different CLI. |
| `script-container` | `script-container-plugin.ts` | A command or inline script. No LLM. |
| `databricks-job` | `databricks/databricks-job-plugin.ts` | Triggers an existing Databricks job over the Jobs REST API. No LLM. |
| `databricks-sql` | `databricks/databricks-sql-plugin.ts` | Runs one statement against a Databricks SQL Warehouse over the Statement Execution API. No LLM. |
| — | `mock-agent-plugin.ts` | Swapped in for `claude-code-agent` when `MOCK_AGENT=true`. Not separately registered. |

All five are registered by `registerBuiltInPlugins()` in
`../runner/built-in-plugins.ts`, which
`packages/platform-api/src/services/platform-services.ts` calls. A container
plugin added there must get a fixture in `__tests__/step-io-contract.test.ts`,
which fails by plugin name until it has one; it checks the `/output` handoff
(`input.json` in, `result.json` out) against the schemas in
`../workspace/step-io-files.ts`.

## Writing one

Subclass `BaseContainerAgentPlugin` and implement `getAgentCommand()`,
`getMockDockerArgs()` (usually `mockAgentDockerArgs`, which writes the
fixture as `/output/result.json`), and `parseAgentOutput()`, which only
extracts token usage and errors — the step's result is always
`/output/result.json` (ADR-0030); set `logFormat` to name the
CLI's stream format, which feeds both the activity log and the Agent Trajectory.
An agent CLI with its own config file overrides `writeAgentConfig()` and
serialises `buildMcpServers()` into it, and `mcpServerStatus()` to report MCP
servers that never connected, so a step's MCP bindings mean the same thing on
every runtime.
The base class already handles
spawning, mounts (`/workspace`, `/output`, `/engine`), git clone, MCP config
assembly, environment resolution, and reading `result.json` — roughly
everything that is hard to get right and identical across plugins.

`packages/example-agent/` is a minimal reference implementation.

## Deterministic plugins

`script-container`, `databricks-job` and `databricks-sql` are the same
execution class: no LLM, `confidence` pinned to `1.0`, errors fail the step
and escalate, autonomy levels do not apply. They are configured through
`executor: 'script'` with step config under `step.script` / `step.databricks`
/ `step.databricksSql` — **never** `step.agent`, which selects an LLM plugin.

For `databricks-job`, Mediforce orchestrates runs of a job that already exists
in the customer's workspace; job creation and deployment stay in their own
pipeline. v1 supports single-task jobs only. `databricks-sql` instead runs one
statement against a SQL Warehouse directly — no job or notebook — for
workflows that just need to read or write a table; `parameters` values are
bound server-side as Databricks named parameters, never concatenated into the
statement text. Both share `DATABRICKS_HOST` / `DATABRICKS_TOKEN` namespace
secrets, and secrets are deliberately not an interpolation source — a token
must never reach a Databricks run parameter, SQL parameter, or audit
snapshot.

## Code checks

`code-check.ts` runs a `code` Evaluator (ADR-0023) with the same runtime
images and spawn strategy as an inline script, but it is not a step: no run
worktree, no commit, `--network none`, no capabilities beyond `DAC_OVERRIDE`,
`no-new-privileges`, process, memory and CPU limits, and the step's workspace commit exported
read-only (`git archive`) at `/workspace`. The workspace sits beside the output
directory, never inside it, because the queued strategy ships the output
directory through Redis. A check that crashes or writes no
valid `result.json` throws — an Evaluator's defect is never scored as the
agent's.

## Shared machinery

`base-container-agent-plugin.ts` (spawn, mounts, git, MCP, output),
`docker-spawn-strategy.ts` (local vs queued), `docker-image-builder.ts`,
`git-clone.ts`, `resolve-env.ts`, `container-plugin.ts`,
`workflow-artifacts.ts`.

`workflow-artifacts.ts` writes the files a workflow carries (`artifacts` on the
definition) to a content-addressed host directory and both container plugins
mount it read-only at `/artifacts`. It is also where a carried `Dockerfile`
gets its build context — which is what lets a workflow authored in the app
run without a git checkout. Do not
resolve an artifact path by hand: `materializeArtifacts` refuses a path that
would escape the directory, and the tag/dir are keyed on file content so a
changed file never overwrites what a running step is reading.

Catalog Skills — the agent's (ADR-0025) and the ones the step adds (ADR-0027) —
are the only skills a step has (ADR-0028), and reach the container through the
`/plugin` mount. When a step is offered some and the plugin sets
`loadsAgentSkills` (`claude-code-agent` and `opencode-agent`),
`resolvePluginDir` in `container-plugin.ts` has `materializeAgentSkillsPlugin`
write them to a folder named by their content hashes; a step offered none
mounts nothing. Other runtimes log that they skip them. A step stored with a
retired file skill (`agent.retiredFileSkill`) refuses to start
(`RetiredFileSkillError`). In `MOCK_AGENT` Docker mode the canned step results
come from `MOCK_FIXTURES_DIR`.

Execution model in depth:
[`docs/reference/container-steps.md`](../../../../docs/reference/container-steps.md).
