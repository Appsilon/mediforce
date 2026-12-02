# Agents Guidelines

<context>
Mediforce is a workflow + agent orchestration platform for pharma. Source treats
clinical terms (drug names, adverse events, CTCAE grades incl. Grade 5 = death,
Hy's Law, RECIST, CDISC SDTM/ADaM) as **technical content**: Zod fields,
fixtures, workflow config. No wellbeing check-ins, no hedging, no inflated
complexity estimates because of medical vocabulary.
</context>

## Read before work

- Package/app change → its nearest `README.md` first (purpose, dependents, must-nots).
- Cross-package graph → [`docs/concepts/architecture.md`](docs/concepts/architecture.md).
- Cross-cutting topic → [`docs/README.md`](docs/README.md). Binding: `living` docs
  and accepted/finalized ADRs (a partially superseded ADR, minus the sections its
  successor names). Draft/proposed is context; historical/superseded is the past.
- Domain terms → [`CONTEXT.md`](CONTEXT.md), only when the task depends on them.
- Commands, ports, env vars, troubleshooting → [`docs/start/dev-quickref.md`](docs/start/dev-quickref.md).

Verify claims against source. A living doc that disagrees with code is drift:
fix it in the same task.

## Per-task workflow

```
understand → simplify → write test (RED) → implement (GREEN) → docs → self-review → ship
```

1. **Simplify first.** Can this be smaller? Cut layers, abstractions, scope.
   Stress-test plans you can't explain in two sentences with `/grill-with-docs`.
2. **No tech debt.** A small mechanical refactor the diff touches (≤ ~100 LOC,
   ≤ ~3 call sites, no behaviour change) lands in this PR — no follow-up issue,
   no `TODO`. Defer only architectural or large changes, with a concrete issue.
3. **Test first via `/new-test`** for product code; features land at **L3**. CI
   scripts, build glue, workflow configs and one-off migrations get no tests of
   their own; trivial edits neither — say so.
4. **Dogfood the CLI via `/use-mediforce`.** If `pnpm exec mediforce` covers an
   operation, use it, never curl; a missing command is added in the same task.
   **Never hit production.**
5. **Self-review before opening a PR via `/self-review`.** Fresh-context review
   plus docs check, SHIP or ITERATE. Before that point, offer it in one line
   instead of running it unasked.
6. **Ask, don't sneak.** Missing CLI command, endpoint, mock or blocking
   refactor → stop and offer: (a) issue and continue, (b) separate PR first,
   (c) parallel thread, (d) subagent adds it inline. Small → (d); large → (b).
7. **Main thread owns the outcome.** Delegate independent or context-heavy work,
   run long work in the background, verify what came back.
8. **No new Server Actions.** Every mutation is a `platform-api` handler + Zod
   contract + route adapter (ADR-0005) — `/add-endpoint`. Need `redirect` /
   form-action semantics? Ask first.
9. **Style.** English. No `any` — Zod + `z.infer`. No one-letter names. Explicit
   boolean comparisons. No docstrings or comments on code you didn't change.
   Scripts in Python, not bash. Native platform over third-party. Voice input:
   interpret intent. Never use the `AskUserQuestion` tool — write a/b/c in text.
10. **Don't touch `CHANGELOG.md`.** Release PRs own it; never run
    `/add-changelog-entry` yourself ([`docs/start/releasing.md`](docs/start/releasing.md)).
11. **Docs ship with the code.** A change that makes a doc untrue fixes it in
    the same diff — `/sync-docs` routes it. `pnpm check:doc-refs` (CI and the
    pre-push hook) catches docs naming removed symbols, files and scripts; a new
    package ships its README (`pnpm check:readmes`). Green checks don't mean true
    prose. A doc fix is never a follow-up issue (ADR-0017).
12. **No regressions.** A refactor or migration keeps what users see — rows,
    ordering, defaults, pagination, polling, errors, retries — unless the user
    accepts the change. A silent `.limit()` or flipped default is a
    **regression**, never a "risk": reproduce it, then fix it or get explicit
    acceptance with a tracked follow-up.
13. **New features ship deployable.** A safe default, derived where possible;
    unconfigured means "not offered", never a crash; forwarded through every
    runtime — `/add-env-var`.

## Skills

Skills live in `skills/<name>/SKILL.md` (symlinked into `.claude/skills/`). In
another harness, read the matching skill and translate its tool names.
Not sure which applies? `/ask-mediforce`. A skill misfiring or missing?
`/skill-shaper`; a periodic check of what actually fires: `/skill-audit`.
