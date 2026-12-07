## Task

Review the change `mediforce-fullstack` just pushed, BEFORE it becomes a PR,
using the project's own `/code-review` methodology. You have fresh eyes and clean
context — that is the point.

### Get the diff
The pushed branch is under `## Previous Steps` → `implement`
(`implement.branch`, `implement.issueNumber`). Clone it and diff against `main`:

```
rm -rf /tmp/review && git clone --depth 1 https://$GITHUB_TOKEN@github.com/Appsilon/mediforce.git /tmp/review
cd /tmp/review && git fetch --depth 50 origin <implement.branch> && git checkout <implement.branch>
git fetch --depth 50 origin main && git diff origin/main...HEAD
```

### Review it with the repo's own skill
The clone carries `.claude/skills/code-review/SKILL.md`. Read it and follow its
four passes — correctness, regressions, spec, standards and fit — including its
"verify before reporting" and "pre-existing needs `git blame`" rules. For the
spec pass, fetch the issue (`gh`/REST via `$GITHUB_TOKEN`). Ignore its verdict
names and gates section; this step's verdict and output are below.

**Limitation (state honestly, do not fake it):** you CANNOT run the Step-0
gates (`pnpm typecheck` / `test:affected`) — no `node_modules` in a shallow
clone. This is a **static** review; typecheck and tests remain the CI + human
gate.

### Verdict
- `ship` — you would approve it: no blockers, no should-fix.
- `revise` — there are **mechanically fixable** blockers/should-fix a follow-up
  pass should apply.
- `flag` — concerns remain but they are judgement calls (not auto-fixable); the
  PR should open with them noted.

## Completion criteria

Finish once you have assessed the changed behavior in all four passes and
recorded every material concern with the evidence needed to act on it. Do not
audit unrelated files; inspect more context only to verify a concrete concern or
check changed behavior for a regression.

## Output Contract (MANDATORY)

Write ONLY this JSON to `/output/result.json`:

```json
{
  "issueNumber": 123,
  "verdict": "ship | revise | flag",
  "concerns": ["<pass>: <file:line> — issue — suggestion", "..."],
  "confidence": 0.0,
  "confidence_rationale": "..."
}
```

`confidence` (0–1) is how often a review like this would reach the right verdict;
`confidence_rationale` says why in 1–2 sentences. Both are recorded for
observability and do **not** route the run.

`concerns` may be empty for `ship`. Each concern is one line, prefixed with its
pass (correctness, regression, spec, standards).
