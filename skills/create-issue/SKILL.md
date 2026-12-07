---
name: create-issue
description: Writes and files Mediforce GitHub issues with type, labels, parent epic and Backlog project fields set, splitting epic-size work into sub-issues. Use when asked to create, file or write up an issue, bug or epic. Not for working on an existing issue; use /resolve-issue.
metadata:
  version: "1.0"
---

# Create issue

Filed with `gh issue create`, an issue gets no type, no parent and no project
fields, and nobody fills them in later. `create_issue.py` sets all of them in
one call and reads them back. Invoking this skill authorises creating issues
and `area/*` labels; editing or closing existing issues needs a fresh yes.

## 1. Gather

- `python3 skills/create-issue/create_issue.py labels` — the live label list;
  never pick labels from memory.
- Duplicates: `gh issue list --state all --search '<key words>'`. A match →
  report it and stop, or comment there if the user wants.
- Parent: `gh issue list --search 'Epic in:title' --state open`. Attach to the
  epic whose scope covers the work; none fits → no parent, don't force one.
- Read the code the issue is about, enough to cite `path:line`.

## 2. Classify

| Field | Rule |
|---|---|
| Type | `Bug` broken behaviour · `Feature` new user-visible capability · `Task` refactor, tech debt, docs, infra · `Epic` anything sized L or bigger |
| Labels | Exactly one `area/*`. Plus `tech-debt`, `UX`, `infra`, `security fix`, `documentation` when they apply. Never `bug` / `new feature` (the type says it) or `priority/*` (the project field does). |
| Status | `Idea`, unless the user says it is committed (`Todo`) |
| Priority | `P0` security, data integrity, GxP or production broken · `P1` blocks planned work or users · `P2` worthwhile, not urgent. Omit when nothing in the request or code points either way. |
| Size | `XS` < 2 h · `S` ≤ 1 day · `M` 2–3 days (one PR) · `L` ≤ 1 week · `XL` more. L and XL become an `Epic`, which keeps its Size. |
| Leave empty | Estimate, Iteration, Start/Target date, milestone, assignee — unless the user gives a value |

Two areas fit → pick the one owning the code the fix touches. No `area/*`
fits → create one before filing, and say so in the report:
`gh label create area/<kebab-name> --description "<what it covers>" --color <hex>`.

## 3. Write

- **Title:** the outcome, specific and searchable ("Dry Run escalates on agent
  steps with an outputSchema"), no `[Bug]` prefix. Epics keep the `Epic: `
  prefix — `AGENTS.md` finds epics by it. Use `CONTEXT.md` terms with their
  meaning there; don't reuse a defined term for something else.
- Missing facts (environment, error text, cause) don't block filing: write
  "Unknown" or "Not reproduced yet" rather than guessing.
- **Body**, in this order, dropping empty sections:
  - **Problem** — who hits what, and why it matters. Problem before solution.
  - Bugs: **Steps to reproduce**, **Expected**, **Actual**, environment (local,
    staging, prod), error text verbatim.
  - **Proposal** — only constraints already known; leave the design to the
    implementer.
  - **Acceptance criteria** — `- [ ]` checkboxes, each one observable or
    testable; for features, the test that proves it (level per `/new-test`).
  - **Out of scope** — what a reader might assume is included but isn't.
  - **Context** — `path:line` refs, related issues/PRs/ADRs as `#123`.
- Epic body: Problem, goal and success criteria, Out of scope, Context. The
  sub-issue list is GitHub's own — don't hand-maintain a checklist.

## 4. Split epics

Every Epic gets sub-issues in the same run. Each sub-issue is a vertical
slice that lands as one PR (size ≤ M), is independently shippable, and has its
own acceptance criteria — not "backend", "frontend", "tests" layers. Order them
so the first slice delivers something usable; name dependencies in the body
("Needs #1731"). A slice still sized L is itself an Epic with its own split.

## 5. File

Write each body to the scratchpad, then:

```
python3 skills/create-issue/create_issue.py create --title "..." --body-file <file> \
  --type Task --label area/dev-quality [--label tech-debt] [--priority P2] [--size S] [--parent 1752]
```

Epic first, then each sub-issue with `--parent <epic number>`. The script
exits non-zero if a label doesn't exist or a field didn't stick; fix and
re-run only the failed step, never re-create the issue. `--dry-run` checks
labels, parent and field options without creating; dry-run sub-issues of an
unfiled epic without `--parent`.

Report one line per issue: link, type, area, priority, size, parent.
