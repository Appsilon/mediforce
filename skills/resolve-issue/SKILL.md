---
name: resolve-issue
description: Takes a GitHub issue or a task description to an open PR — plan you approve, implementation, fresh-context review and fix loop — with each phase in its own subagent. Use when the user types /resolve-issue.
argument-hint: "<issue number | task description>"
disable-model-invocation: true
metadata:
  version: "1.3"
---

# Resolve issue

Run end to end in one thread, the context fills with research and test output,
and the fixes are made by an agent that has read everything except what
matters. Here the main thread only orchestrates: each phase runs in a fresh
subagent, and a short **intent note** carries the why between them.

Invoking this skill authorises: a branch, commits, a push and opening a PR.
Merging, force-pushing and closing issues need a fresh yes.

## Main-thread rules

- Don't read source files or run tests yourself; subagents do. Research
  returns at most ~30 lines with `file:line` refs; implement and fix return at
  most ~15: what changed, what ran, exit codes, open problems.
- Never paste diffs or full test output into the thread.
- Research is `Explore`; anything that writes or runs is `general-purpose`;
  never `fork`. Give every subagent the note's absolute path.
- When a `ponytail` skill is listed (e.g. `ponytail:ponytail`), tell every
  subagent that writes code to load it first; not listed → skip it.
- When `grug-grug:lead` is listed, review round 1 also runs it, so the code
  gets more compact, not just correct; not listed → skip it.

## 1. Understand and plan

- Issue number → `gh issue view <n> --json title,body,labels,comments` (plain
  `gh issue view` can print nothing), then the epic covering its area
  (`gh issue list --search 'Epic in:title'`); no epic matches → move on.
  Description → that is the spec.
- Research in parallel `Explore` subagents: affected code, ADRs and docs that
  bind it, existing tests at the level it needs. Bug → one `general-purpose`
  subagent follows `/diagnose` up to a red command and a ranked cause, with
  any repro file in the scratchpad, not the repo; no fix yet. Then confirm
  `git status` is unchanged.
- Write the intent note to the session scratchpad (`$TMPDIR` when there is
  none), never into the repo, as `intent-<issue or slug>.md`, under ~40 lines:
  1. **Goal** — issue link or the user's words; acceptance criteria, marked
     "derived" when the issue has none; the red command for a bug.
  2. **Plan** — the change in two sentences, then files and test level
     (`/new-test`). Fix the case that happened, not every case that could.
     Then **Proof**: how the change will be observed working beyond tests —
     the CLI via `/use-mediforce`, a UI change via `/run` and a screenshot,
     a bug's red command passing. Never production.
  3. **Decisions** — each choice with its reason; what was rejected.
  4. **Out of scope**.
- Show the note and stop: (a) go, (b) change the plan, (c) stop. Name every
  place the plan departs from what the issue asks. Can't explain the plan in
  two sentences → suggest `/grill-with-docs` instead of going on.
- On go: branch from fresh `origin/main` as `<type>/<issue>-<slug>`
  (`fix/1739-dry-run-schema`), or `<type>/<slug>` with no issue: `fix` for a
  bug, else the conventional type that fits; slug is 2–4 words from the title.

## 2. Implement

One subagent: "Read the intent note at `<path>` and implement it following
AGENTS.md: `/new-test` RED first (a bug's red command from the note becomes
the regression test), then GREEN, then `/sync-docs`, then get the note's
**Proof** yourself and report what you observed. Save every screenshot as
a PNG in the scratchpad and report each absolute path. Don't commit. A decision in the note turns out wrong →
stop and report, don't improvise."
Its stop-and-report goes to the user before anything else runs.

## 3. Review ⇄ fix, at most 2 rounds

- **Round 1 is full:** spawn the reviewer exactly as `/self-review` Step 1 —
  same prompt, nothing added. It returns findings, `## Gates`, `## Docs` and
  a verdict. When `grug-grug:lead` is listed, spawn a second
  `general-purpose` subagent at the same time, `run_in_background: true`:
  "Load the skill `grug-grug:lead` and run it on the uncommitted changes and
  the commits since `git merge-base HEAD origin/main`. Change no files.
  Return The list, Your call and Dropped verbatim."
- **Checkpoint** before the fix: `git add -A && git commit -m "wip: review
  round 1"` and keep the SHA; after the fix, `git add -A && git commit -m
  "wip: review fix"`. Both are squashed away in step 4.
- **Round 2 checks only changed code and open findings:** a fresh
  `general-purpose` subagent, `run_in_background: true`, with only this
  prompt: "Run /code-review `<sha>` — only the commits since it; read
  surrounding code only to judge those changes. Then check whether each of these findings is
  resolved: <verbatim open list>. Rerun the gates and answer what the delta
  made untrue in the docs (`pnpm check:doc-refs`, /sync-docs Step 1). Do not
  edit files. Return the findings, `## Gates`, `## Docs` and a one-line SHIP
  or ITERATE verdict; a non-zero gate, stale docs or an unresolved finding
  are an ITERATE."
- **Triage** each finding: blockers, should-fixes and stale docs → address;
  an item on grug's list → address, even when the other review calls it a
  nit: it already survived two reviewers; grug's "Your call" or any other nit
  → address when trivial, else skip; a finding that contradicts a
  **Decision** in the note, or a simplification that changes what users see
  (AGENTS.md §12) → skip as a conflict. Every skip gets a one-line reason.
- **Fix:** one fresh subagent: "Read the intent note at `<path>`. Address
  exactly these findings: <verbatim list>. A fix that would contradict a
  Decision → don't make it, report the conflict. Rerun the gates the findings
  touch, unpiped, and report exit codes. A fix that changes behaviour → get
  the note's Proof again and report it."
- Round 1 SHIP with grug's list empty or absent → step 4. Otherwise fix, then round 2. Round 2 SHIP → step 4;
  ITERATE → stop and show the user the open findings; no PR.

## 4. Ship

- Squash into one commit: `git add -A && git reset --soft $(git merge-base
  HEAD origin/main)`, then commit (conventional type, `(#<issue>)` in the
  subject). Not `reset --soft origin/main`: a subagent may have fetched, and
  the commit would then revert everything main gained since.
- `git fetch origin main && git rebase origin/main`. Main moved → one
  `general-purpose` subagent resolves any conflicts, reruns the gates
  unpiped and, when a conflict touched the change, gets the Proof again;
  it reports exit codes. A red gate → stop and show the user; no PR.
- Push and `gh pr create` with a body built from the note: summary,
  `Closes #<n>`, Decisions, **Proof** (what was observed), the last
  `## Gates` lines verbatim, and **Skipped review findings** with their
  reasons. The docs gate hook may block the push once — read it, don't
  just retry.
- Check the live PR: `gh pr view --json state,isDraft,baseRefName,mergeable,headRefOid`
  — open, not a draft, base `main`, not `CONFLICTING`, head is the SHA you
  pushed (`UNKNOWN` mergeable → ask again once). Anything else → report it.
- Reply with the PR link, the head SHA, the proof, the skipped findings, and
  one line: type `/steward` to watch CI and review comments.
- **Screenshots:** list every screenshot from the Proof as a bare `file://`
  URL on its own line, e.g. `file:///private/tmp/.../after.png` — a URL the
  user clicks to open, never a path or bare filename. No UI change → say
  "No screenshots: no UI change".
