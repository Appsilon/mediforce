# mediforce-fullstack

An autonomous **issue → PR** agent for `Appsilon/mediforce`. On a 15-minute
cron it triages open issues once against a clone of `main`, persists the verdict
as `fullstack:` labels (auto-closing issues it proves obsolete), implements the
selected issue as a ready-for-review PR, self-reviews with a bounded revise
loop, then watches CI and auto-fixes red checks before handing persistent
failures to a human. It escalates only genuine product/policy decisions to a
human gate. Never auto-merges.

Step graph, label state machine, recovery levers (`fullstack:retry`,
`FULLSTACK_REASSIGN`, `TRIAGE_ONLY`, `scripts/reset-labels.mjs`), the full
env/secret table, gate-reviewer resolution and accepted gaps →
[`docs/reference/mediforce-fullstack.md`](../../docs/reference/mediforce-fullstack.md).

## Depends on

- Platform: cron triggers, script/agent/human steps, `wait` + resume, the
  engine's `assignedTo` resolution (email → uid plus a workspace-membership
  check) — every user in the reviewer map must be a member of the workspace the
  pipeline runs in. No MCP, no Agent Definition.
- GitHub: a PAT in `GITHUB_TOKEN` with **`contents:write` + `pull-requests:write`**
  on the target repo. A read-only token makes every `implement` fail and leaves
  the issue `fullstack:in-progress` until a human adds `fullstack:retry`.
- Secrets `OPENROUTER_API_KEY`, `FULLSTACK_REVIEWER_MAP`, `FULLSTACK_DEFAULT_ADMIN`
  (must be a key in the map). Create the `fullstack:retry` label once by hand —
  the pipeline creates every other label on first use.

## Must not

- **Hand-edit `src/mediforce-fullstack.wd.json`.** It is generated: edit
  `scripts/*.mjs`, `prompts/*.md`, `build/env.example.json`, then rebuild.
- **Route on `needsHuman != true`.** The transition tests `== false`, so a
  missing or malformed value falls back to the human gate, never to autonomous
  code changes. Confidence is observability only — nothing routes on it.
- **Drop the GitHub cc comment in `notify-gate`.** The platform dispatches no
  `task_assigned` notification; that comment is the only human ping. And always
  set `assignedTo` explicitly — cron runs otherwise assign human tasks to the
  `cron-heartbeat` phantom.
- **Use `FULLSTACK_REASSIGN` to drain a backlog.** With `TRIAGE_BATCH_MAX` it
  re-processes the same first batch every tick. Reset labels instead.
- **Read env in a transition.** Expressions cannot; knobs that gate routing
  (`TRIAGE_ONLY`, CI budgets) are echoed into a script step's output
  (`triageOnly`, `nextAction`) for transitions to switch on.

## Build and register

```bash
python3 build/build_wd.py        # regenerates src/mediforce-fullstack.wd.json
node   tests/run_tests.mjs        # pure-logic tests, no secrets
for f in scripts/*.mjs; do node --check "$f"; done

pnpm exec mediforce workflow register \
  --file apps/mediforce-fullstack/src/mediforce-fullstack.wd.json --namespace appsilon
```

Register reads the working tree — no commit needed (inline scripts, golden
image, no pinning). Validate first with `--dry-run`. Config knobs wired as
`{{…}}` env refs change from the workflow/namespace panel without re-registering.
