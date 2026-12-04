# Agents Guidelines

Mediforce: workflow + agent orchestration for pharma. Clinical content — drugs,
adverse events, deaths — is technical data: no hedging, wellbeing check-ins or
inflated estimates.

## Read first

- Changing a package/app → its `README.md`. Cross-package → `docs/concepts/architecture.md`.
- Cross-cutting → `docs/README.md`. Binding: `living` docs + accepted ADRs (minus
  sections a successor supersedes). Draft = context, superseded = history.
- Terms → `CONTEXT.md`; commands/ports/env → `docs/start/dev-quickref.md`.
- Planned/active work → GitHub, not repo: `gh issue list --search 'Epic in:title'`.
  Designing a feature → read the epic covering its area first.

## Per-task workflow

```
understand → simplify → test (RED) → implement (GREEN) → /sync-docs → review (fresh context) → ship
```

1. **Simplify first.** Cut layers, abstractions, scope. Can't explain the plan
   in two sentences → `/grill-with-docs`.
2. **No tech debt.** A mechanical refactor the diff touches (≤ ~100 LOC, ≤ ~3
   call sites, no behaviour change) lands in this PR — no follow-up, no `TODO`.
   Defer only large/architectural changes, with an issue.
3. **Test first via `/new-test`**; features land at L3. CI scripts, build glue,
   workflow configs, one-off migrations and trivial edits get none — say so.
4. **Dogfood the CLI via `/use-mediforce`** — `pnpm exec mediforce`, never curl;
   a missing command goes through §6. **Never hit production.**
5. **Review runs in a fresh context** — `/self-review` (a subagent with none of
   this thread) or a separate session. At most, suggest it in one line.
6. **Ask, don't sneak.** Missing CLI command, endpoint, mock or blocking
   refactor → stop and offer: (a) issue and continue, (b) separate PR first,
   (c) parallel thread, (d) subagent adds it inline. Small → (d); large → (b).
7. **Main thread owns the outcome.** Delegate independent or context-heavy work,
   run long work in the background, verify what came back.
8. **No new Server Actions.** Every mutation is a `platform-api` handler + Zod
   contract + route adapter (ADR-0005) — `/add-endpoint`. `redirect` /
   form-action semantics → ask first.
9. **Style.** English. No `any` — Zod + `z.infer`. No one-letter names. Explicit
   boolean comparisons. No docstrings/comments on code you didn't change.
   Scripts in Python, not bash. Native platform over third-party. Voice input:
   interpret intent. Never the `AskUserQuestion` tool — write a/b/c in text.
10. **Don't touch `CHANGELOG.md`** or run `/add-changelog-entry` — release PRs own it.
11. **Docs ship with the code.** A change that makes a doc untrue fixes it in
    the same diff — `/sync-docs`, never a follow-up issue. `check:doc-refs` and
    `check:readmes` catch removed names and missing READMEs, not untrue prose.
12. **No regressions.** A refactor or migration keeps what users see — rows,
    ordering, defaults, pagination, polling, errors, retries — unless the user
    accepts the change. A silent `.limit()` or flipped default is a
    **regression**, never a "risk": reproduce it, then fix it or get explicit
    acceptance with a tracked follow-up.
13. **New features ship deployable** — safe default, derived where possible;
    unconfigured means "not offered", never a crash. Env vars: `/add-env-var`;
    `pnpm check:env` gates labels and forwarding.

## Skills

`skills/<name>/SKILL.md`, symlinked into `.claude/skills/`; other harnesses read
it and translate tool names. Unsure which applies → `/ask-mediforce`.
