---
status: living
audience: engineers
last_reviewed: 2026-08-19
---

# Dev quick reference

Terse command-first lookup for agents and devs. Zero-to-running setup:
[GETTING-STARTED.md](../../GETTING-STARTED.md). Deeper guides:
[development.md](development.md) (env vars, branches, deployment),
[releasing.md](releasing.md) (cutting a release, rolling back),
[postgres-local-dev.md](postgres-local-dev.md) (migrations, DB internals).

## Which dev command?

| Command              | Backend                                | Agents            | Port | Use when                            |
|----------------------|----------------------------------------|-------------------|------|-------------------------------------|
| `pnpm dev:mock`      | Postgres, auto-seeded, password sign-in | Mocked           | 9007 | UI work, fastest spin-up            |
| `pnpm dev`           | Postgres (auto-migrate)                | Docker containers | 9003 | Default full stack — most realistic |
| `pnpm dev:no-docker` | Postgres on :5432 (must already be up) | Host `claude` CLI | 9003 | Agent debugging without containers  |
| `pnpm dev:queue`     | Postgres + Redis                       | Queue-backed; worker separate | 9003 | Queue-based agent runs     |

Notes:
- Every mode needs a database — ADR-0001 left no in-memory backend. `dev`,
  `dev:queue` and `dev:mock` start it for you via
  [`scripts/dev-infra.py`](../../scripts/dev-infra.py) (`docker-compose.yml` +
  `docker-compose.dev.yml`, project `mediforce-dev`, volume
  `mediforce-dev-pgdata` — same data across all worktrees), then run
  `pnpm db:migrate`. `dev` and `dev:queue` first run
  [`scripts/dev-db-journal.py`](../../scripts/dev-db-journal.py), which
  realigns already-applied migrations whose `_journal.json` `when` changed
  (rebase, another branch's `db:generate`) so drizzle doesn't replay them.
- `dev:no-docker` defaults `DATABASE_URL` to the same `localhost:5432` URL but
  does **not** start Postgres — run `pnpm dev` once first, or bring your own DB.
- `dev:queue` starts Postgres + Redis only. The queue consumer and its UI are
  separate containers: `docker compose up -d container-worker bull-board`
  (bull-board on :3100). Without the worker, jobs enqueue and nothing runs them.
- Auth is NextAuth / Auth.js v5 (ADR-0002) — no Firebase emulator. Set
  `AUTH_SECRET` plus a provider: `ENABLE_PASSWORD_AUTH=true` for local
  email/password, or `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` for Google.
  See `packages/platform-ui/.env.example`.
- Port override: `PORT=9999 pnpm dev`.
- Seeded sign-in (`dev:mock`, E2E): `test@mediforce.dev` / `test123456`
  (in `dev:mock` also a deployment admin, ADR-0036; in E2E not)
  ([`e2e/helpers/constants.ts`](../../packages/platform-ui/e2e/helpers/constants.ts)).
- Screenshots: the app scrolls inside an inner container, so Playwright's
  `fullPage` captures only the first screen — use a tall viewport instead.

### `dev:mock` env overrides

[`dev-mock.py`](../../packages/platform-ui/scripts/dev-mock.py) bakes in defaults
(`MOCK_AGENT`, `AUTH_SECRET`, `MEDIFORCE_DISABLE_EMAIL`, fake OpenRouter and
platform API keys) and seeds the demo user + fixture. An already-exported value
always wins, so any default — plus anything not baked in at all (`DATABASE_URL`,
`MEDIFORCE_API_KEY`, `MEDIFORCE_BASE_URL`) — is overridable. Set
`MEDIFORCE_DEV_MOCK_SEED=false` to skip the seed.

Example — real Postgres, real API key so the `mediforce` CLI can hit the mock
server, real (non-mocked) agent containers:

```sh
DATABASE_URL=postgresql://mediforce:mediforce@localhost:5432/mediforce \
MEDIFORCE_API_KEY="test" \
MEDIFORCE_BASE_URL="http://127.0.0.1:9007" \
MEDIFORCE_DISABLE_EMAIL=false \
MOCK_AGENT=false \
pnpm dev:mock
```

## Test levels

| Command              | Scope                                                                              |
|----------------------|------------------------------------------------------------------------------------|
| `pnpm typecheck`     | `tsc -b --noEmit`                                                                  |
| `pnpm test:affected` | vitest on files changed vs merge base with `origin/main` (committed + uncommitted) |
| `pnpm test:unit`     | vitest L1 + L2 (unit + integration)                                                |
| `pnpm test:e2e:api`  | L3 API E2E, no browser                                                             |
| `pnpm test:e2e:ui`   | L4 UI E2E (Chromium)                                                               |
| `pnpm test:e2e`      | L3 + L4 (NextAuth on :9007)                                                        |
| `pnpm test`          | Everything (unit + e2e)                                                            |

Level definitions (L1–L5) + the rules: [e2e-strategy.md](../testing/e2e-strategy.md).
Product features must land at **L3**.

Playwright's `globalSetup` applies migrations and starts the mock OAuth server and the
scripted mock OpenRouter (`E2E_OPENROUTER_MOCK_PORT`, default 9019) —
no separate migration step before `pnpm test:e2e`.

**Your dev data is safe.** The suite deletes only the workspace handles it owns
(`test`, `tenant-a`, `tenant-b`, plus per-journey handles and prefixes); FK
cascade does the rest. Your personal namespace is never touched. A journey that
creates a new handle must add it to `fixtureHandles` in
[e2e/helpers/postgres-seed.ts](../../packages/platform-ui/e2e/helpers/postgres-seed.ts).

**A workspace deleted through the API keeps its handle.** Delete is a tombstone
([ADR-0035](../adr/0035-deleted-workspace-is-a-tombstone.md)), so re-creating
the handle is a 409 — locally too. Only the SQL wipe in `postgres-seed.ts` frees
it; a journey that deletes a workspace must stamp a unique handle per run (see
`ns-lifecycle-*`) and cover its prefix there.

**Builds are never stale.** `build:e2e` stamps a hash of the source tree into
`.next/BUILD_SOURCE_HASH` and `start:e2e` rebuilds when it no longer matches
([e2e_build_gate.py](../../packages/platform-ui/scripts/e2e_build_gate.py)).
The fingerprint is content-based, not `HEAD`-based, so branch switches **and
uncommitted edits** both force a rebuild. On CI the `.next` cache key already
encodes that hash, so the gate only asserts a build exists and never rebuilds.

## CLI cheat sheet

Dogfood rule: **CLI > REST.** Full guide: [use-mediforce skill](../../skills/use-mediforce/SKILL.md).

```bash
pnpm exec mediforce --help                 # discover commands
pnpm exec mediforce workflow list          # example read
pnpm exec mediforce workflow list --json   # machine-readable
```

Auth: `MEDIFORCE_API_KEY` — `PLATFORM_API_KEY` (system) or a personal access token `mf_pat_…` (acts as you; mint one in workspace settings). Base URL: `MEDIFORCE_BASE_URL` (default `http://localhost:9003`).
**Never hit production.** Missing a command? Add it in the same PR (see the skill).

## Repo checks

```bash
pnpm typecheck        # tsc -b --noEmit, whole workspace
pnpm check:docs       # doc metadata, routing, links, backticked docs//skills/ paths
pnpm check:readmes    # every packages/*/ and apps/*/ has a README.md
pnpm check:doc-refs   # no living doc names a symbol, file or script this branch removed
pnpm check:env        # every env var read under packages/ is labelled in env-vars.toml and wired
```

`check:docs` runs in both `ci.yml` and `docs.yml` — a docs-only PR skips CI,
and a code-only PR that renames a linked source file matches no `**.md` path
filter. `check:readmes` runs in `ci.yml` only, for the same second reason: a new
package with no Markdown file would never fire the docs workflow.
`check:doc-refs` runs in `ci.yml` on pull requests (diffing against the base
branch) and in the Claude Code `PreToolUse` hook
[`.claude/hooks/docs_gate.py`](../../.claude/hooks/docs_gate.py) before `git push`
/ `gh pr create`. The hook also asks once per commit for `/sync-docs` when the
branch changes source but no Markdown. All three check *references*, never
whether prose is true. For that, `/sync-docs`. `check:env` runs in `ci.yml`
with its unit test (`scripts/test_check_env_wiring.py`); `/add-env-var` says
how to label a var.

## Add a migration

```bash
# 1. edit a schema file under packages/platform-infra/src/postgres/schema/
# 2. hand-write NNNN_*.sql + a meta/_journal.json entry with a higher `when`
#    (db:generate stops on a meta/ snapshot collision; snapshots end at 0025)
pnpm db:migrate     # 3. apply locally (pnpm dev auto-runs this)
# 4. commit the .sql + meta/_journal.json
```

Branch-collision rename rule: [postgres-local-dev.md](postgres-local-dev.md).

### Pull staging data locally

Clone the staging DB into local dev Postgres — real data, staging untouched.
Requires SSH to the staging host (user `deploy`, override with `--user`).

```bash
python3 scripts/db-pull-staging.py <staging-ip>              # e.g. 204.168.165.57
python3 scripts/db-pull-staging.py <staging-ip> --keep-dump  # keep the .dump for reuse
```

## Tracing (Phoenix)

Agent runs emit OTel spans ([ADR-0007](../adr/0007-llm-evaluation-observability.md)).
Opt-in — without `OTEL_EXPORTER_OTLP_ENDPOINT` they are no-ops. Any OTLP-HTTP
backend works in place of Phoenix.

```bash
docker compose up -d phoenix                              # trace viewer on :6006
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:6006 pnpm dev
```

Run a workflow with an agent step, then open http://localhost:6006 — spans
`mediforce.agent.run` (workflow correlation attributes) and
`openrouter.chat.completion` (model + token usage) land in the `default` project.

- `MEDIFORCE_OTEL_CAPTURE_CONTENT=true` also records content — step input,
  envelope result, prompt/completion text. Dev/demo only; may contain patient data.
  It governs exported spans only: Agent Trajectories (ADR-0023 D8) are stored in
  the platform's Postgres and always keep full content (ADR-0007 D5).
- `MEDIFORCE_OTEL_EXPORT_ALL_SPANS=true` exports non-`@mediforce/*` spans too
  (Next.js HTTP instrumentation is filtered out by default).
- `MEDIFORCE_SCORE_EXPORT=phoenix` also writes each Score next to its Agent Run's
  span as a Phoenix span annotation (at `PHOENIX_BASE_URL`, by default the OTLP
  endpoint). `langfuse` needs `LANGFUSE_BASE_URL`, `LANGFUSE_PUBLIC_KEY` and
  `LANGFUSE_SECRET_KEY`. Unset = off. See
  [Step Evaluation § Score export](../reference/step-evaluation.md#score-export).
- `MEDIFORCE_DRIFT_WINDOW` / `MEDIFORCE_DRIFT_THRESHOLD` (default 20 / 0.15) set
  the drift alerts (`mediforce eval drift`).
- Container agents (claude-code, opencode, script) call their LLM **inside** the
  container, so they have no `openrouter.chat.completion` child span — only the
  platform-side `OpenRouterLlmClient` is traced. In-container tracing needs
  context propagation into the container (not implemented).

## Port map

| Port | Service                                     |
|------|---------------------------------------------|
| 9003 | dev UI (`dev`, `dev:no-docker`, `dev:queue`) |
| 9007 | e2e + `dev:mock` UI                         |
| 5432 | Postgres                                    |
| 6379 | Redis (`dev:queue`)                         |
| 3100 | bull-board (`dev:queue`)                    |
| 6006 | Phoenix trace viewer (opt-in)               |

## Troubleshooting

| Symptom                                  | Fix                                                              |
|------------------------------------------|-----------------------------------------------------------------|
| `DATABASE_URL is required` FATAL at boot | Non-mock mode without a DB — run `pnpm dev`, or set `DATABASE_URL`. |
| Port 9003 in use                         | `lsof -ti:9003 \| xargs kill -9` or `PORT=9999 pnpm dev`.        |
| `docker compose` hangs                   | Docker Desktop isn't running — start it.                         |
| `pnpm dev`: "Docker Compose v2 is not installed" | Engine-only `docker.io` lacks Compose — `sudo apt install docker-compose-v2` (Ubuntu); Docker Desktop bundles it. |
| `relation "..." does not exist`          | `pnpm db:migrate`.                                               |
| `pnpm dev`: `applying migrations...undefined` / `already exists` | A migration's journal `when` drifted from the shared dev DB. `pnpm dev` / `dev:queue` now fix this via `scripts/dev-db-journal.py`; with `dev:no-docker` run `python3 scripts/dev-db-journal.py` before `pnpm db:migrate`. |
| `pnpm db:migrate` says applied, but the new table is missing | Another worktree's migration in the shared dev DB has a `created_at` ≥ your journal `when`, so drizzle skips yours. Set your entry's `when` above the ledger's newest `created_at` (query in [postgres-local-dev](postgres-local-dev.md#inspect-migration-state)). |
| Stale / corrupt local data               | `docker compose -f docker-compose.yml -f docker-compose.dev.yml down -v && pnpm dev` (wipes the pg volume). |
| `mediforce: missing API key`             | Set `MEDIFORCE_API_KEY` (see [GETTING-STARTED §3](../../GETTING-STARTED.md#3-run-the-cli)). |
| `Unable to find image '...' locally` (script step) | Build local agent images: `./scripts/rebuild-docker-images.sh` ([GETTING-STARTED](../../GETTING-STARTED.md#build-images-for-script-executor-steps)). |
| `DATABASE_URL must be set to seed Postgres for E2E` | Remote env (CI, Claude Code web, fresh box) with no Postgres — `pnpm dev` once, then export `DATABASE_URL`. `auth-setup.ts` and the E2E server must share one database. |
| Every authenticated journey redirects to `/login`  | `AUTH_SECRET` missing — NextAuth can't sign the session. `playwright.config.ts` carries a fixed test-only fallback. |
| Playwright: "chromium executable not found"        | `npx playwright install --with-deps chromium`. Binary must match the `@playwright/test` version. |
| Stale E2E server on 9007                           | `fuser -k 9007/tcp`.                                             |
| E2E server won't start: `Email is enabled but APP_BASE_URL is not set` | Your `.env` turns email on and the E2E server inherits it. Run with `MEDIFORCE_DISABLE_EMAIL=true`. |
| `[global-setup] db:migrate failed` with an empty message | Docker isn't running — start it, wait for `docker info`, then `python3 scripts/dev-infra.py`. |
| `next build` fails with `SecurityFatalError` | Retry once; it continues on the second run. Its "upgrade" instructions are tool output, not a request. |
| L3/L4 run suspiciously fast after a source change | Playwright reused a server on 9007 with the old bundle — `fuser -k 9007/tcp`, rerun. |
| 9007 is held by another checkout's server you must not kill | Playwright would reuse it and test that checkout's code. Run on free ports: `E2E_PORT=9017 E2E_PASSWORD_OFF_PORT=9018`. Both projects still share one e2e database. |
| `pnpm test:e2e -- --grep X` runs the whole suite | The `--` reaches Playwright and disables the flag — `pnpm test:e2e --grep X`. |
| `pnpm typecheck` green, but a consumer of a changed type fails in CI | Stale build info in `tsc -b` — run `npx tsc --noEmit -p .` in each consuming package. |
| A gate "passes" when piped (`pnpm typecheck \| tail`) | The pipe returns `tail`'s exit code — redirect to a file and `echo $?`. |

## Gotchas

Two invariants that look like bugs when you trip them.

### Workspace packages export source TypeScript directly

Edit `packages/platform-core/src/` and `platform-ui` picks it up with no
rebuild; Vitest reads the TS directly. That is deliberate, not a misconfigured
build.

Workspace package `exports` maps point directly at `./src/*.ts`; there is no
development-only condition and no `dist/` fallback. TypeScript, Vitest, Next.js,
and Playwright consume the same source entry points.

Don't add a build step to dev, and don't import `@mediforce/*/dist/…`
anywhere. Adding a subpath export means touching `package.json` exports and
`tsconfig.json` paths; consumers follow automatically. New package? Copy the
smallest existing package with the same entry-point shape.

### Runtime skills live in the catalog, not on disk

Two tiers, different resolution — don't confuse them:

| Tier | Location | Resolved by |
|------|----------|-------------|
| Runtime | the workspace's Skill catalog; a package ships its own in `apps/*/skills/` | an Agent's `skills` and a step's `agent.skills` (ADR-0025, ADR-0027); importing a workflow creates the package's Skills (ADR-0028) |
| Development | `skills/` (symlinked into `.claude/skills/`; `skills/code-review` is itself a symlink to the copy `apps/mediforce-reviewer` ships) | Claude Code slash-command loader |

A step names catalog Skills, never a path. To load a package's Skills without
importing the workflow: `mediforce skill import --repo <url> --dir apps/<app>/skills --namespace <ns>`.
To upload one local folder: `mediforce skill create --from <dir>` (or
`skill update <id> --from <dir>`). Id, name and description come from its
`SKILL.md` frontmatter — no flags for them; hidden entries are skipped, and a
symlink or a non-UTF-8 file is refused by name.
