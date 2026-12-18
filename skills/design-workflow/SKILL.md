---
name: design-workflow
description: Designs, writes or edits a Mediforce workflow package (.wd.json, scripts, mock input) from the user's description, validates it, and gives the commands to register and dry-run it. Use when the user wants a Mediforce workflow built, changed or checked against the golden standards.
allowed-tools: Read, Write, Edit, Bash, Glob, Grep
metadata:
  author: Mediforce
  version: "2.0"
---

# Design Workflow

Without this skill an agent writes a workflow from memory: it misses capabilities
that live in code nobody opened (fan-out via `spawn` + `forEach`, dynamic
`assignedTo`), and it hands over files nobody validated. The docs below are the
authority. Cite them when you push back, and never restate their rules here.

## 1. Load

Before proposing anything, read:

- `docs/reference/workflow-capabilities.md` — what is possible, with the source
  file behind each capability. Read its `##` headings, then the sections your
  design touches. Always read "Actions" (fan-out lives there) and "Scripts".
  Open the cited source before you claim something can't be done.
- `docs/reference/workflow-authoring-golden-rules.md` — always read §5 (control
  mode, executor) and §9 (production checklist); read other sections when the
  design touches them.
- The `CONTEXT.md` glossary: say Workspace (`namespace` in code and CLI), and
  Workflow vs Definition vs Run.
- The capability index in `docs/workflow-examples/README.md` only. Open just the
  1–2 examples whose capability your design uses. CI parses them, so the schema
  is current, but their model IDs and plugins are illustrative: take those
  from this skill's defaults.

Edit mode (the user points at a folder with `src/*.wd.json`): read the package,
recap what it does now, and change only what was asked. Before handoff, list
every user-visible behaviour that changed (steps, transitions, verdicts, env,
output contracts) and call out any regression.

## 2. Propose, then ask

Write a draft proposal straight away from the user's description:

- the step graph (`id — executor/plugin — what it does`)
- transitions and verdicts
- `triggerInput` fields
- secrets and roles
- package files

Fill gaps with the defaults below and mark each one `(default)`. Then ask, in one
message as lettered options with your pick first, only what the docs, the code
and the workspace can't settle. Always ask for the target folder (no default)
and the namespace. Never use the `AskUserQuestion` tool. Generate nothing until
the user confirms the final proposal.

Push back on the design, citing golden-rules §5 / ADR-0008:

- **No human judgment, review or branching** → propose a script, an `action`
  or a one-step cron workflow instead of a full workflow.
- **Parsing, validation, conversion, API glue** → `script`. A built-in side
  effect (`http`, `email`, `reshape`, `spawn`, `wait`) → `action`. Only
  judgment, synthesis or language work stays `agent`.

| Choice | Default | Offer instead when |
|---|---|---|
| Agent runtime | `"plugin": "opencode-agent"`, any provider via OpenRouter | the user wants `claude-code-agent`. It runs Anthropic models only and needs `ANTHROPIC_API_KEY`, or `OPENROUTER_API_KEY` + `ANTHROPIC_BASE_URL` |
| Agent key | `OPENROUTER_API_KEY` **workspace secret**; the plugin reads it, so no step `env` | the key is per workflow: a workflow-scoped secret, which the user sets |
| Model | a concrete ID, e.g. `anthropic/claude-sonnet-5.5`. Never a `~…-latest` alias, nor `sonnet` / `opus` / `haiku` | `model list` shows a better fit |
| Agent image | `mediforce-golden-image` | it needs tools the image lacks |
| Agent contract | `agent.outputSchema` + `timeoutMinutes`; `L3` when a person approves | `L4` for low-risk steps |
| Script | **inline** `inlineScript` + `runtime` on the default image (below) | it needs packages that image lacks, or is long enough to deserve its own test |
| Roles | `allowedRoles` on each human step; check someone holds each role | — |

Default inline images (`DEFAULT_SCRIPT_RUNTIME_IMAGES` in
`packages/platform-core/src/utils/container-defaults.ts`):

- `python` → `python:3.12-slim` (standard library only)
- `javascript` → `mediforce-node`
- `r` → `rocker/r-ver:4` (base R)
- `bash` → `alpine:3.19`

Prefer the standard library over a dependency, so the step stays inline. If a
package is unavoidable, the order is:

1. a carried script with a stock `image` that already has it;
2. a carried `Dockerfile`;
3. a repo-pinned build, only when the user names a real repo.

**Workspace lookups** (when the user has a deployment). These are the CLI
versions of the in-app AI Assistant's tools:

```bash
pnpm exec mediforce secret list --namespace <ns>
pnpm exec mediforce agent list
pnpm exec mediforce tool-catalog list
pnpm exec mediforce model list
pnpm exec mediforce workflow schema
pnpm exec mediforce namespace list-members
```

Run these read-only commands so the proposal uses real names. Creating agents,
catalog entries or triggers changes the workspace, so put those commands in the
handoff and never run them yourself. With no deployment, skip the lookups and
say so.

## 3. Write the package

```text
<target>/
  workflows-index.json          # repo-level; MERGE if it exists; paths are target-relative
  <name>/
    README.md                   # env/secrets table, agents, MCPs, images, output contracts,
                                #   MANUAL setup, register commands, which mock to use
    src/<name>.wd.json
    mock/                       # ALWAYS when it takes input: trigger-input.json (valid
                                #   against triggerInput) + files an upload step expects.
                                #   Synthetic, realistic, no real patient data
    scripts/  Dockerfile        # ONLY for carried scripts / images
    tools/embed_artifacts.py    # ONLY with carried files
    tests/                      # ONLY for carried scripts: fixtures/, test_<step>.py,
                                #   run_tests.py (skips tests missing secrets), TEST_SUMMARY.md
```

Facts the schema dry-run will not catch:

- **Carried files.** `artifacts: [{path, contents}]` holds them, mounted read-only
  at `/artifacts`. The step runs
  `"command": "python3 /artifacts/scripts/<file>.py"`.
- **Command mode needs an image.** A `command` step needs either
  `"dockerfile": "<carried path>"` or an `image`. With neither it fails at run
  time.
- **Carried Dockerfile build context.** It builds with all carried files as its
  context (any layout works). A repo-pinned Dockerfile builds from its own
  directory unless `context` is set: see golden-rules §3.
- **Keep `artifacts` in sync.** `tools/embed_artifacts.py` copies `Dockerfile`
  and `scripts/*` into every `src/*.wd.json` `artifacts`. `--check` exits
  non-zero when one is stale; a stale copy validates but runs the old script.
- **Script I/O.** Scripts read `/output/input.json` and write
  `/output/result.json`. Files uploaded at an earlier step arrive as
  `files[].localPath` under `/data/<i>/`.
- **Platform setup is MANUAL.** Tool Catalog entries, Agent MCP bindings, secrets
  and roles live outside the `.wd.json`. Document them in the README and never
  claim you configured them.

## 4. Validate

Run every check and report each as pass, fail or **skipped (why)**:

1. `python3 <name>/tools/embed_artifacts.py && python3 <name>/tools/embed_artifacts.py --check`,
   when the package carries files.
2. `mock/trigger-input.json` fills every `required` `triggerInput` field with
   the declared type.
3. `pnpm exec mediforce workflow register --file <…>.wd.json --namespace <ns> --dry-run --json`.
   `--json` is needed: without it a failure prints only `Invalid workflow
   definition`. Quote the exact error, fix it and re-run until it's clean.
4. Syntax check each script, writing inline ones to a scratch file first:
   `python3 -m py_compile`, `node --check`, `bash -n`, or
   `Rscript -e 'invisible(parse(file="…"))'`.
5. Behaviour check. Run each non-trivial script against a sample `input.json`
   in a scratch dir, with `/output/` rewritten to that dir, and assert the
   `result.json` keys downstream steps read. Carried scripts keep the test in
   `tests/`; for inline ones, report the run.
6. Walk the golden-rules §9 checklist.

None of this builds an image or runs the workflow. Say so, and leave the Dry Run
and the Run to the handoff.

**Repo-pinned build contexts only.** Registration refuses an all-zeros `commit`,
including on `--dry-run`, so never write a placeholder SHA:

1. Ask the user to commit the package; you never commit.
2. Write the real SHA into each `commit` field and re-run step 3.

A filled `.wd.json` registers from the working tree with no second commit.
Never use `--amend`: it orphans the SHA the definition points at.

## 5. Handoff

Report the files written, what was verified versus only templated, the remaining
MANUAL setup, and this block filled with the user's values. Leave placeholders
for anything they did not give you. Register child workflows before the parent
that spawns them.

**Never write a `secret set` command** in the handoff, README or anywhere else,
not even with placeholders or behind a "once per workspace" comment. A pasted
`secret set` silently overwrites a secret the workspace already holds, and
there is no undo. List the secrets the workflow needs, by name only, under
MANUAL setup, and point to the read-only `secret list` below. The user sets any
missing ones themselves.

```bash
export MEDIFORCE_BASE_URL=<https://your-mediforce-host>   # default http://localhost:9003
export MEDIFORCE_API_KEY=<mf_pat_… personal access token from workspace settings>

# read-only: which of the README's secrets the workspace already has
pnpm exec mediforce secret list --namespace <ns>

pnpm exec mediforce workflow register --file <target>/<name>/src/<name>.wd.json --namespace <ns>

# Dry Run: graph, gates, human steps and actions run for real, agent/script steps are mocked.
# email/http actions DO fire, so point them at test targets first.
pnpm exec mediforce run start --workflow <name> --namespace <ns> \
  --input-file <target>/<name>/mock/trigger-input.json --dry-run

# the real Run
pnpm exec mediforce run start --workflow <name> --namespace <ns> \
  --input-file <target>/<name>/mock/trigger-input.json
```

After that block, tell the user:

- **Pinned default version.** `register` does not move a default version pinned
  earlier. If one is pinned, run
  `pnpm exec mediforce workflow set-default-version <name> --namespace <ns> --version <n>`.
- **Readiness check.** `run start` skips it (missing image, secret, model or
  credits). Open the workflow in the app once and read the start-run dialog.
- **Importing from git** is the alternative to `register`: push, then run
  `workflow import --repo <url> --path <name>/src/<name>.wd.json --ref <sha> --namespace <ns>`
  (public GitHub only).

Never run `git commit` or `git push`, never target production, and never present
a Dockerfile or script you didn't run as verified.
