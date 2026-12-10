---
status: living
audience: workflow-authors
last_reviewed: 2026-10-12
---

# How to create a workflow

This guide covers the *process* of authoring a workflow — which path to use, how
to import from git, and how to validate before sharing. For the rules a finished
workflow MUST satisfy, see
[workflow-authoring-golden-rules.md](../reference/workflow-authoring-golden-rules.md).

## Pick an authoring path

The product states this same fork: **Ways to author**, in the Workflow Designer
toolbar, names each path with a reason to pick it and the first move it takes.
It is the summary of the sections below, worded in
[`authoring-paths.ts`](../../packages/platform-ui/src/lib/authoring-paths.ts);
change one, change the other. Its footer opens this file on GitHub
(`CREATE_WORKFLOW_URL` in
[`docs-links.ts`](../../packages/platform-core/src/utils/docs-links.ts)) rather
than naming a path only a reader with a checkout could follow — so moving or
renaming this file breaks that link.

### AI Assistant (in the canvas)

The Workflow Designer canvas has a built-in **AI Assistant** pane — describe the
workflow in plain language and it edits the canvas for you, as an alternative to
placing and wiring blocks by hand.

- **When to use it.** Reach for it to scaffold a first draft or make a bulk edit
  ("add a finance-approval decision before the report step"); keep using the
  block picker + step editor for precise, one-field tweaks.
- **Requirement.** It needs an `OPENROUTER_API_KEY` **workspace secret** — the
  assistant calls a model via OpenRouter. Without it the pane reports the missing
  key. Pick the model in the pane's settings (only tool-capable, sufficiently
  large-context models are offered).
- **Width.** Drag the pane's left edge to widen it (double-click to reset); the
  width is remembered per browser.
- **What it can change.** The whole definition: it adds, updates and removes
  steps (with their transitions and verdicts), sets conditional routing on an
  edge, writes the workflow-level fields — `triggerInput`, `preamble`, `env`,
  `notifications`, `workspace`, `url` — and writes the
  files the workflow carries (a script, a Dockerfile), one file per call.
  Files appear in the **Files** panel, where you can edit them, upload more
  from disk (a folder keeps its structure, so a `scripts/` directory uploads
  whole) or drop them in, and a run reads them from `/artifacts`.
  Skills don't belong there: an agent step picks them from the Skill catalog,
  on top of its agent's own. It does not edit secrets or other workspace
  state, except the parts it can now set up for you: it can list the workspace's
  secret **keys** (never their values), list and create **agents** a step points
  at, and list the **Tool Catalog** servers an agent binds to. Those calls run
  as you, with your permissions — when one is refused it says so and names what
  an admin has to do, rather than working around it. A secret's *value* is never
  asked for in the chat, because anything typed there reaches the model: it
  tells you which key to set, and you set it in the Secrets tab (triggers are
  attached after registration; see below).
- **It plans before it builds.** Sending a message runs a short planning turn
  first: the assistant says what it is about to do in two or three lines, and
  asks only what it genuinely cannot infer — each question carrying the answer
  it would otherwise have used, so agreeing is one click. Nothing to ask means
  it says the plan and starts. While it builds, the pane shows the phases that
  planning turn named for *this* workflow, with the time elapsed, and a stop
  button beside them ends the turn — the request is aborted, and nothing is applied,
  since the canvas only changes when a turn returns.
- **A failed turn stays in the thread.** When the server refuses or fails a turn,
  its error stays in the pane as a warning with a **Retry** button, which re-sends
  that turn. A build that ran out of room also links to the Output budget in
  Settings → Models, in a new tab so the thread stays; raise it there, then Retry.
- **Validation & retry.** Every proposed change is validated against the same
  graph, reference, and schema gates as registration before it is applied; if the
  result would be invalid the assistant is told why and retries, so it does not
  hand you a workflow that cannot be saved. When it runs out of retries it asks
  you rather than failing — one or two questions with the answer it would take —
  and answering runs the build again from where it stopped.
- **Your own standing instructions.** The gear in the pane holds a document
  icon; select it to open the text box for how *you* want workflows built here
  — naming, house defaults, the shapes you always reach for. Every turn in that
  workspace reads it, including the
  planning turn, so it holds for a whole session, survives a reload, and is
  still there the next morning. It is per workspace and private to you from
  every other signed-in person: two people on the same canvas each get their
  own, and the same person keeps different conventions in different workspaces.
  (A deployment API key can read and write any user's, which is what the CLI
  below uses.) The assistant is told these refine choices and do not relax
  rules — an instruction that could only be followed by producing a workflow
  that fails the graph or schema gates should lose, and be named in the reply.
  That is instruction, not enforcement: the gates still refuse an invalid
  workflow either way, but whether it explains itself is the model's to honour.
  Keep it in a file and push it with
  `mediforce assistant instructions-set --namespace <handle> --file ./conventions.md`
  (`instructions-get` reads it back, `--clear` removes it); an apiKey caller
  passes `--uid` because a system actor has no identity of its own.
- **You still save.** The assistant edits the *unsaved* canvas. Nothing is
  persisted until you **Save** (or **Save & Start Run** / **Save & Dry Run**) —
  review the diagram, then save a version like any other edit.

### Agent — the `/design-workflow` skill

Deprecated for authoring. The skill exists for one reason: the canvas could not
author the *package* — the scripts a step runs, the Dockerfile its image is
built from, the skills its agents read — so anything past an inline script meant
a git checkout, a second tool and a CLI hand-off.

A workflow carries those files itself now
([container-steps.md](../reference/container-steps.md)), the **Files** panel
edits and uploads them, and the AI Assistant writes them, challenges the design
and sets up the agents and Tool Catalog entries a workflow needs. Reach for the
skill only for what still lives in a repository: generating a whole package into
the canonical layout, running the behaviour tests it writes under `tests/`, and
pinning `commit` SHAs. It is no longer listed in **Ways to author**.

### By hand — blocks on the canvas

**Workflows → New Workflow** opens the Workflow Designer canvas on a starter
template. Add blocks with **Add Block** (or the **+** on an edge to insert
between two steps), choose the step type and executor in the picker, and set the
block's fields in the step editor; **Workflow source code** shows the same
unsaved workflow as `.wd.json`. Reach for it when you want precise control over
one block. Which executor a block should be is decided in
[golden rules §5](../reference/workflow-authoring-golden-rules.md#5-choose-control-mode-executor-type).
Nothing is persisted until you **Save** (or **Save & Dry Run** / **Save & Start
Run**).

For an agent step, expand **Prompt & model** and choose a saved agent from the
**Agent ID** dropdown. The list contains the agents visible in the current
workspace; create or configure agents from the workspace's **Agents** page.

The step then runs on that agent's foundation model. Set **agent.model** only
to override it for this one step — leaving it blank keeps the step on whatever
model the agent is configured with, so changing the agent changes every step
that inherits from it.

### By hand — the package files

Write the `.wd.json` and its package yourself only when building a reusable
workflow package, maintaining built-in apps, or adding package assets that
Workflow Designer cannot create yet. Follow the package layout, pinning, and
validation rules in the golden rules.

## Learn the schema from examples

The tutorial examples live in
[`docs/workflow-examples`](../workflow-examples/README.md) — one concept per file
(review loops, script variants, action steps, triggers, validation gates,
anti-patterns). They are deliberately small and are **not** production packages.
For an end-to-end production-style package, read
[`apps/golden-standard-workflow`](../../apps/golden-standard-workflow).

## Define the input contract

Declare the workflow's complete external input under `triggerInput` — in the
editor's **Settings** panel, by asking the AI Assistant, or in the `.wd.json`.
It is a strict, trigger-agnostic contract: manual forms, webhook
bodies, cron payloads, and spawned child runs all validate against it. Steps read
validated values as `${triggerPayload.<field>}` regardless of how the Run was
started.

For webhooks, the JSON body's top-level keys must be the declared field names;
undeclared, missing, or mistyped fields are rejected with `400`. Use an
`object`-typed field when a third-party body is opaque, and nest that body under
the field name. An empty or absent `triggerInput` accepts only an empty payload.

Transport metadata is separate: webhook method, path, query, and non-sensitive
headers, plus cron schedule and `firedAt`, are available as
`${triggerContext.*}`. Credential headers are never copied into the Run.

## Attach triggers (not part of the definition)

Definitions are **trigger-free** — do not declare a `triggers` array in the
`.wd.json`. Manual hand-start works by default: a per-workflow `manual` trigger
is auto-seeded when you register. To add a schedule or webhook, attach a trigger
out-of-band after registering with `mediforce workflow trigger-add` (or the UI
**Triggers** tab); manage them with `trigger-list` / `trigger-update` /
`trigger-start` / `trigger-stop` / `trigger-remove`. See
[ADR-0011](../adr/0011-triggers-detached-unified-resource.md).

Cron triggers can carry a different static input per row. Supply it as a JSON
object whose keys satisfy `triggerInput`; the server validates it when the row
is added or updated and skips a due tick if a later workflow version makes the
stored payload invalid:

```bash
pnpm exec mediforce workflow trigger-add my-workflow \
  --trigger hourly-eu \
  --type cron \
  --schedule '0 * * * *' \
  --payload '{"region":"eu"}' \
  --namespace docs

pnpm exec mediforce workflow trigger-update my-workflow \
  --trigger hourly-eu \
  --payload '{"region":"us"}' \
  --namespace docs
```

## Import from git

Import is a **one-time copy**, not a live link, and currently supports public
GitHub repos only. Re-import to create a new version. The recorded
`source: { url, path, commit }` is provenance only — it does not drive runtime
cloning, Docker builds, skills, or sync.

Full reference, including the `workflows-index.json` manifest and CLI flags:
[`import-from-git.md`](import-from-git.md).

## Verify before sharing

Four checks answer four different questions — schema validation, the workflow
readiness check, a Dry Run, and a Run. Which one you want depends on what you
are asking; only a real Run answers "is the output any good?". The full ladder,
and how to reach each rung, is in
[`verify-a-workflow.md`](verify-a-workflow.md).

Start with schema validation — it exits non-zero and lists structured errors
when the definition is invalid:

```bash
pnpm exec mediforce workflow validate path/to/workflow.wd.json
```

`pnpm exec mediforce workflow schema` prints the schema the validator uses.
To schema-check registration against a specific namespace without writing a
version:

```bash
pnpm exec mediforce workflow register \
  --file path/to/workflow.wd.json \
  --namespace docs \
  --dry-run
```

That flag is schema validation and executes nothing — it is **not** a Dry Run.
A Dry Run is a real Run with agent and script steps mocked
(`run start --dry-run`, or the **Dry Run** button in the UI). Only those two step
kinds are mocked: `action` steps still send the email and issue the HTTP request
for real.

Then walk the production-ready checklist at the bottom of
[workflow-authoring-golden-rules.md](../reference/workflow-authoring-golden-rules.md).
