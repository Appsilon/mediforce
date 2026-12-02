---
name: use-mediforce
description: Work with the mediforce CLI, the dev environment, and the platform API. Use when running the app locally, invoking the platform from a script, calling the API from client code, or adding a CLI command that's missing. Triggers include "use the CLI", "run mediforce", "start dev", "start the app", "call the API", "list/get/create via API", "the CLI doesn't have X", "add a CLI command". Enforces the dogfood rule: CLI > REST. Never targets production.
allowed-tools: Bash, Read, Write, Edit, Glob, Grep
metadata:
  author: Mediforce
  version: "1.2"
  domain: development
  complexity: intermediate
  tags: cli, dev-env, api, dogfood
---

# Using Mediforce — CLI, Dev Env, and Platform API

## Dogfood rule

**Any operation the `mediforce` CLI covers MUST go through the CLI.** Never curl REST when `pnpm exec mediforce` does the job. If the command is missing, add it in the same task — see "Adding a command" below.

```bash
pnpm exec mediforce --help                 # discover commands
pnpm exec mediforce workflow list          # example
pnpm exec mediforce workflow list --json   # machine-readable
```

Auth: `MEDIFORCE_API_KEY` from your shell. Base URL: `MEDIFORCE_BASE_URL` (default `http://localhost:9003`; staging = `https://staging.mediforce.ai`).

The key is the system `PLATFORM_API_KEY` (skips role checks, records no user) or a personal access token `mf_pat_…` (acts as its user, same role checks — ADR-0032). Tokens are minted in the UI only (Settings → Personal access tokens).

**NEVER hit production.** No env var, no flag, no exception.

## Operating runs headlessly

Drive a run end to end without the UI — start it, act on each waiting step, recover a failed one. Full walkthrough with HTTP equivalents and a webhook receiver: `docs/guides/headless-operation.md` (example workflow `docs/workflow-examples/13-external-integration.wd.json`).

```bash
pnpm exec mediforce run start --workflow <name> --namespace <ws> --input '{"studyId":"X"}'
pnpm exec mediforce task list --instance-id <runId> --status pending     # what is waiting
pnpm exec mediforce task context <taskId>        # evidence + JSON Schema of the payload it accepts
pnpm exec mediforce task complete <taskId> --payload '{"kind":"verdict","verdict":"approve"}'
pnpm exec mediforce task complete <taskId> --file a.csv --file b.pdf     # upload step
pnpm exec mediforce run get <runId>              # status, currentStep, pauseReason, error
pnpm exec mediforce run retry <runId> --step <stepId>                   # failed/escalated step
pnpm exec mediforce run cancel <runId> --reason "…"
```

- Build the payload from `task context`'s `completion.schema`; never guess the `kind`. L3 agent review = `verdict` with `approve` / `revise` (+ `comment`).
- A failed agent/script step **pauses** the run (`pauseReason` `step_failure` / `routing_error` / `agent_escalated` / `agent_paused`) and creates no task — check `run get`, then `run retry`.
- Event webhooks for an outside system: `webhook-subscription create|list|test|deliveries|disable` (workspace owner/admin; prints the `whsec_…` secret once). Webhook trigger: `workflow trigger-add <name> --type webhook --path /start`.

## REST fallback — only when no CLI command exists

### From the browser (`"use client"`)

```ts
// Preferred: typed contract client
import { mediforce } from '@/lib/mediforce';
const items = await mediforce.workflows.list();

// If the endpoint is not on the contract:
import { apiFetch } from '@/lib/api-fetch';
const res = await apiFetch('/api/custom-path');
```

**NEVER** use raw `fetch('/api/...')` from client components. `apiFetch` pins `credentials: 'same-origin'` so the session cookie always rides, and reports error responses to the UI; a raw `fetch` loses both.

### From Node (server-to-server)

```ts
import { Mediforce } from '@mediforce/platform-api/client';
const client = new Mediforce({ apiKey: process.env.MEDIFORCE_API_KEY!, baseUrl: process.env.MEDIFORCE_BASE_URL });

// or raw, if needed:
await fetch(`${baseUrl}/api/...`, { headers: { 'X-Api-Key': apiKey } });
```

Only `@mediforce/platform-api/client` (and `/contract`, `/services`) are exported subpaths — never deep-import from `@mediforce/platform-api/src/*`. The CLI commands themselves all use this client; copy them as templates.

## Dev environment

| Command              | What runs                                                | Port  | When to use                                |
|----------------------|----------------------------------------------------------|-------|--------------------------------------------|
| `pnpm dev`           | Postgres (auto-migrate) + Docker agents                  | 9003  | Default — most realistic local setup       |
| `pnpm dev:mock`      | Mocked agents + seeded demo data                         | 9007  | Fastest spin-up, no cloud keys             |
| `pnpm dev:no-docker` | Agents via host `claude` CLI (no Docker)                 | 9003  | Local agent debugging without containers   |
| `pnpm dev:queue`     | Queue mode: BullMQ worker + Redis (`docker compose up`)  | 9003 + bull-board on 3100 | Testing queue-based agent runs |

For `dev:queue`: run `docker compose up -d` first (Redis + worker + bull-board), `docker compose down` after.

For `dev` to actually start: one-time `.env.local` setup in `GETTING-STARTED.md`; ports, env vars and troubleshooting in `docs/start/dev-quickref.md`.

## Adding a CLI command

When you need an operation that the CLI doesn't have, add it in the same PR.

### Layout

```
packages/cli/src/
  commands/<domain>-<action>.ts        # one file per command
  cli.ts                                # dispatch table — wire here
  __tests__/<domain>-<action>.test.ts   # cover happy path + error
```

Existing examples: `workflow-list.ts`, `agent-get.ts`, `run-start.ts` — one file per command in `packages/cli/src/commands/`. Copy the closest one as a template.

### Steps

1. **Copy a template** — pick the closest existing command (e.g. `workflow-list.ts` for a read, `secret-set.ts` for a write).
2. **Rename + edit** — `defineCommand({ name, description, args, run })` (`src/define-command.ts`) builds the help text and parses flags from `args`; `run` receives a ready `mediforce` client from `@mediforce/platform-api/client`. Export it as `<domain><Action>Command`.
3. **Wire in `cli.ts`** — import the new function and add it to its group's `leaves` table (that also lists it in the group's help).
4. **Add a test** — co-located in `packages/cli/src/__tests__/`. Cover the happy path with `--json` output and at least one error case.
5. **Self-test** — `pnpm exec mediforce <domain> <action> --help` and a real invocation against `pnpm dev:mock`.

### When NOT to add a command

If the operation is:
- A one-off script for a single migration → write a Python script in `scripts/`, not a CLI command.
- UI-only (no value from terminal) → keep it in the UI.
- An internal handler called by the engine, not by users → keep it in `platform-api`.

## Missing capability decision tree

If the task needs something the codebase lacks (CLI command, endpoint, unmocked dep, blocking refactor), pause and pick:

- **a.** Open a GitHub issue, continue without it.
- **b.** Open a separate PR for the missing piece first.
- **c.** Spawn a new Claude Code thread / chip in parallel (desktop / web only).
- **d.** Spawn a subagent here to add it inline.

Default: small + mechanical → **d**. Larger or architectural → **b**.
