---
name: ask-mediforce
description: Maps a development task to the right Mediforce skill, or the order to run several in. Use when unsure which skill fits, or when planning a change that spans several steps.
metadata:
  version: "1.0"
---

# Ask Mediforce

A router, in the spirit of mattpocock/skills `ask-matt`. The lines below are
for orientation; read a skill's `SKILL.md` before saying what it does or
recommending that a step be skipped.

## Main flow: idea → merged PR

1. **Sharpen** — `/grill-with-docs` when the plan is fuzzy or adds a domain
   term. Skip it for a well-scoped change.
2. **Test first** — `/new-test` picks the level; `/e2e-test` for an L4 browser journey.
3. **Build** — by the shape of the change:
   - new or changed API operation → `/add-endpoint`
   - schema change → `/db-migration`
   - new env var or toggle → `/add-env-var`
   - a workflow package (`.wd.json`) → `/design-workflow`; written straight away, no design round → `/write-workflow`
   - calling the platform, running it locally, a missing CLI command → `/use-mediforce`
4. **Docs** — `/sync-docs`; the pre-push hook backs it up.
5. **Review** — in a fresh context: `/self-review` or a separate session;
   suggest it, don't run it unasked.

## On-ramps

- A GitHub issue or task to take all the way to a PR in one thread, with
  each phase in a fresh subagent → suggest the user types `/resolve-issue`.
- Filing a bug, task, feature or epic on GitHub, or splitting an epic into
  sub-issues → `/create-issue`.

- Something broken, flaky or slow → `/diagnose`, then back to step 2 with the
  regression test.
- Someone else's PR or branch → `/code-review`; a Renovate PR → `/renovate-review`.

## Between sessions

- Thread long, or work moving to a fresh session or a colleague → `/handoff`.

## Upkeep of the agent setup

- A skill fires on the wrong requests, never fires, or should exist → `/skill-shaper`.
- Periodic check of which skills and rules actually get used → `/skill-audit`.

## Human-triggered only

`/add-changelog-entry` (release), `/discord-update`, `/generate-pitch`,
`/resolve-issue` (pushes and opens a PR). Don't start them unasked.
