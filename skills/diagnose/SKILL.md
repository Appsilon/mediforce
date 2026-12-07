---
name: diagnose
description: Finds the root cause of a bug, failing test, flaky run or slowdown with a reproduce-first loop, then fixes it with a regression test. Use when something is broken, throwing, failing or slow and the cause isn't obvious.
metadata:
  version: "1.0"
---

# Diagnose

Without a loop, debugging turns into reading code and guessing. The skill is
the loop: **one command that goes red on this bug.** Adapted from
mattpocock/skills `diagnosing-bugs` (MIT).

## 1. Is it the environment?

Many "bugs" here are the dev box. Before reading code, check the
Troubleshooting table in `docs/start/dev-quickref.md`: Docker down behind an
empty `db:migrate` error, Playwright reusing a stale server on :9007, `--`
swallowing Playwright flags, `tsc -b` trusting stale build info, a piped gate
that always exits 0.

Found a new trap? Add a row to that Troubleshooting table in the same PR.

## 2. Build the loop

Pick the cheapest command that reproduces the user's exact symptom: a vitest
test (L1/L2), an L3 API test (`pnpm test:e2e:api --grep X`), a `pnpm exec
mediforce …` call against `pnpm dev`, a script replaying a captured payload,
`git bisect run` between a good and a bad commit. Run it, see red, show the
output (redact secrets). Make it fast and deterministic; for a flake, raise
the reproduction rate (loop it, add load) until it fails often.

Can't build one? Stop and say what you tried. Ask for access, a captured
artifact (log, HAR, run id on staging — read-only), or permission to add
instrumentation. Don't theorise without a loop.

## 3. Minimise, hypothesise, probe

- Cut inputs and steps one at a time until every remaining part is needed to go red.
- Write 3–5 ranked, falsifiable hypotheses ("if X, then changing Y makes it
  pass"). Show them to the user before testing — they may know which is dead.
- One variable per probe. Tag debug logs `[DEBUG-<4 chars>]` so cleanup is one grep.

## 4. Fix

Turn the minimal repro into a failing test at the level that reaches the real
bug (`/new-test` picks it), watch it fail, fix, watch it pass, rerun the
original loop. No honest seam for a test? Say so — that is an architecture
finding, not a skipped step. Remove the `[DEBUG-` lines and put the confirmed
cause in the commit message.
