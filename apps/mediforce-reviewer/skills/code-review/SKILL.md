---
name: code-review
description: Reviews a diff — a GitHub PR, a branch, or the changes since a ref — for bugs, regressions, spec fit and repo standards, and reports findings by severity. Use when asked to review a PR, branch or diff. For changes you just wrote yourself, use /self-review.
allowed-tools: Bash, Read, Glob, Grep
metadata:
  version: "4.0"
---

# Code Review

A review without an order drifts into style nits and misses the bug. Rank by
what would hurt a user first, and report only what survives a second look.

## Pin the diff

- `/code-review` → own branch: `git diff main` (branch plus uncommitted work).
- `/code-review 42` → `gh pr diff 42`; intent from `gh pr view 42`.
- `/code-review <ref>` → `git diff <ref>...HEAD`.
- A diff handed to you inline, with no checkout (the mediforce-reviewer
  workflow) → review that text; say which checks needed the repo and were skipped.

Stop if the diff is empty. Find the spec: issue refs in commits or the PR body
(`gh issue view <n>`), else the PR description. None → say so and skip pass 3.

## Four passes, in this order

1. **Correctness.** Would this code do the wrong thing on an input it can
   already receive? Read callers and surrounding code, not just the hunk: empty
   and null cases, error paths, races, missing `await`, caller scoping
   (ADR-0004), auth on every new route.
2. **Regressions.** For every replaced read, write, endpoint or hook, compare
   what a user sees before and after: rows, ordering, defaults, pagination,
   polling, errors, retries. A silent `.limit()`, a flipped default or a missing
   parity branch is a **regression**, never a "risk": reproduce it or drop it.
3. **Spec.** Missing, partial, wrong, or not asked for. Quote the spec line.
4. **Standards and fit.** `AGENTS.md` rules, the repo mechanisms the diff should
   reuse ([references/review-checklist.md](references/review-checklist.md)),
   and whether it should exist at all: a duplicate of an existing helper or
   endpoint, an unused export (grep it), the old path a replacement left behind.

Skip what tooling enforces.

## Verify, then report

Try to refute each finding before keeping it: open the code, check the callers.
"Pre-existing" needs `git blame` showing the line predates the branch **and** a
diff that doesn't touch that function; otherwise the diff owns it.

**Summary** — one or two lines: what the change does and the worst finding.

**Findings** — one list, most severe first:

```
[blocker|should-fix|nit] file:line — what is wrong — the fix
```

Phrase "should this exist?" items as questions to the author.

**Verdict:**

- Someone else's PR → **APPROVE / REQUEST CHANGES / NEEDS DISCUSSION**.
- Own branch → **SHIP** only with no blocker or should-fix, gates green, and
  new behaviour tested at the right level (endpoint L3, pure logic L1, UI
  journey L4). Otherwise **ITERATE**.

## Own branch: run the gates

`pnpm typecheck` and `pnpm test:affected`; `pnpm test:e2e:api` when handlers or
middleware changed. A diff that changes a type other packages import also runs
`npx tsc --noEmit -p .` in each consuming package — root `tsc -b` can pass on
stale build info. If a gate fails for a reason that looks environmental, check
Troubleshooting in `docs/start/dev-quickref.md` before blaming the diff.

Run each gate yourself, unpiped (a pipe returns the last command's exit code),
and report it under `## Gates` as `command — exit code — first error line`.
"Green" means an exit code 0 you saw, never the author's claim.

The review edits nothing and commits nothing — findings go back to whoever asked.
