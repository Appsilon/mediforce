# Golden Standard Workflow

The production-shaped reference package for
[`workflow-authoring-golden-rules.md`](../../docs/reference/workflow-authoring-golden-rules.md):
one workflow that exercises a pinned `.wd.json`, a package Dockerfile, script
steps that run image code, agent steps with packaged skills, every current
Control Mode, and a governable MCP. Use it when the
[tutorial examples](../../docs/workflow-examples/README.md) are too small.

The golden rules link into this folder for the canonical layout, Dockerfile,
`setup/` shapes and the `mcpRestrictions` example — moving or renaming those
files breaks that doc.

## Must not

- **Do not extract it from this repo.** ADR-0013 moved real workflows out;
  this one stays so one end-to-end package remains testable in-repo.
- **No CM1/L2 steps, no step-level `mcpServers`.** The vitest suite fails on
  both; MCP access goes through Tool Catalog + Agent Definition (golden rules §7).
- **Nothing secret or graph-shaped in the Dockerfile** — it installs pinned
  runtime deps and copies `scripts/` and `mcp/`, nothing else.

## Control modes shown

| Mode | Steps |
|---|---|
| CM0 No agent (`human`, `script`, `action`) | `collect-intake`, `normalize-request`, `route-control-mode`, `quality-gate`, `human-disposition`, `notify-owner` |
| CM2 Cowork | `cowork-refine` |
| CM3 Human review (`agent`, L3) | `agent-review` |
| CM4 Autonomous (`agent`, L4) | `autonomous-package` |

Mode ↔ shape mapping is owned by the golden rules and ADR-0014. Business
decisions use `type: review` with explicit `verdicts`.

## Env and secrets

| Name | Secret | Scope | Used by | Meaning |
|---|---|---|---|---|
| `APP_BASE_URL` | no | namespace | `normalize-request`, `notify-owner` | Base URL for output metadata and notifications |
| `OPENROUTER_API_KEY` | yes | namespace or workflow | `agent-review`, `autonomous-package` | LLM key for the agent runtime |
| `CONTEXT_TOKEN` | yes | workflow | `readonly-context` MCP | Token for the example MCP server, referenced as `{{SECRET:CONTEXT_TOKEN}}` in the catalog entry |

## Setup

1. Build the image:
   `docker build -t mediforce-golden-standard-workflow:latest -f apps/golden-standard-workflow/container/Dockerfile apps/golden-standard-workflow`
2. Add `setup/tool-catalog-entry.json` on the MCP page (`/{handle}/mcp`) or with
   `mediforce tool-catalog add`.
3. Create the Agent `golden-standard-reviewer` from `setup/agent-definition.json`.

## Validate

```bash
pnpm --filter @mediforce/golden-standard-workflow test

pnpm exec mediforce workflow register \
  --file apps/golden-standard-workflow/src/golden-standard-workflow.wd.json \
  --namespace appsilon --dry-run
```
