---
name: write-workflow
description: Writes a Mediforce workflow package straight from the user's description, asking only blocking questions, then reports the decisions taken and how to register it. Use when the user wants a workflow written now, without a design session. Not for designing or reviewing one step by step; use /design-workflow.
allowed-tools: Read, Write, Edit, Bash, Glob, Grep
metadata:
  author: Mediforce
  version: "1.0"
---

# Write Workflow

The fast path of `/design-workflow`: same docs, defaults and checks, but no
proposal round. You decide, write, validate, then report what you decided.

## 1. Load

Read `skills/design-workflow/SKILL.md` — its §1 (docs to load), §2 defaults
table and pushback rules, §3 package layout and §4 checks apply here unchanged.
Its "propose, then ask" gate and "generate nothing until confirmed" do **not**.

## 2. Decide, don't ask

Fill every gap with the design-workflow default or the most plausible reading
of the user's words. Ask, in one message of lettered options with your pick
first, **only** when a wrong guess means rewriting the package:

- no target folder can be inferred from the conversation or open files;
- the core input or the external system (which API, which data source) is unknown;
- it is unclear whether a person must approve before a side effect (email,
  http, write to an external system).

Everything else — step split, model, runtime, schemas, field names, roles,
namespace — you pick. With no answer to a blocking question, stop; never write
against a guessed external system.

## 3. Write and validate

Write the package per design-workflow §3 and run its §4 checks. Fix failures and
re-run; report anything skipped and why.

## 4. Report

Keep it short:

1. **Files** written.
2. **Decisions** — one line each: what you chose and the alternative you
   rejected, e.g. `review step: L3 human approval (not L4 auto) — output goes to a sponsor`.
   Flag the ones the user is most likely to want changed.
3. **Checks** — pass / fail / skipped (why) per check.
4. **MANUAL setup** — secrets (names only, never a `secret set` command; see
   design-workflow §5), roles, tool-catalog entries, agents.
5. **Register** — design-workflow §5 command block filled with the user's
   values, placeholders for the rest, plus its pinned-default-version note.

Never commit, push or target production.
