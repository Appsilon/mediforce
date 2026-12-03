---
name: self-review
description: Reviews your own changes from this session in a fresh subagent, with none of this session's context, reruns the gates and returns SHIP or ITERATE, including stale docs. Use when the user asks to review or verify your changes. For someone else's PR or branch, use /code-review.
allowed-tools: Agent
metadata:
  version: "5.0"
  domain: development
  complexity: intermediate
  tags: review, quality, pre-pr
---

# Self-Review

## Step 1 — spawn the reviewer

A `general-purpose` subagent starts with no conversation history — the same
context as a new session. The only way this session leaks into the review is
the prompt, so run this exact `Agent` call: don't add what you changed, why,
or which failures you think are pre-existing, and never use a `fork`, which
inherits the whole thread. `run_in_background: true` is non-negotiable —
foreground blocks the harness.

```
Agent({
  subagent_type: "general-purpose",
  description: "Self-review current branch",
  run_in_background: true,
  prompt: "Run /code-review on the current branch. Then answer one more question: what did this diff make untrue in the docs? Run `pnpm check:doc-refs`, then follow /sync-docs Step 1 to route each change to the doc that owns it, and list each stale claim as `doc:line — claim — what is true now`. Do not edit files. Return the full review verbatim, the gate results under `## Gates`, the docs findings under `## Docs`, and a one-line SHIP or ITERATE verdict at the end; a non-zero gate or stale docs are an ITERATE."
})
```

While it runs, do not poll — you will be notified on completion.

## Step 2 — report back to the user

When the subagent returns, your reply MUST have two sections:

**What the reviewer said** — paste the subagent's findings verbatim (or a faithful summary if very long), and its `## Gates` lines always verbatim. Do not silently drop items you disagree with.

**My recommendations** — for each finding, state: address / defer / ignore, with a one-line reason. End with your own SHIP / ITERATE call.

The user decides what to act on. Your job is to surface everything the reviewer raised, then advise.
