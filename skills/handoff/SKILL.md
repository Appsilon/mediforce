---
name: handoff
description: Writes a handoff note so a fresh session can continue this work without the long thread. Use when the user asks for a handoff, wants to start a new thread, or the session is getting long.
argument-hint: "What will the next session do?"
metadata:
  version: "1.0"
---

# Handoff

Long threads degrade: early instructions fade and old tool output crowds the
context. A short note plus a fresh session beats pushing on. Adapted from
mattpocock/skills `handoff` (MIT).

Write the note to the session scratchpad, or `$TMPDIR/handoff-<branch>.md` when
there is none, never into the repo. Print its path and a one-line prompt to
paste into the new session.

Contents, in this order and under ~60 lines:

1. **Goal** — what done looks like, in the user's words. If the user passed an
   argument, scope the note to that.
2. **State** — branch, last commit, what is uncommitted, what is verified and how
   (command + result), what is not.
3. **Decisions** — what the user chose and why, so the next session doesn't
   reopen them.
4. **Next steps** — the first concrete action, then the rest.
5. **Traps** — what already failed, and dead ends not to retry.
6. **Skills** — which skills the next session should load.

Link to what already exists — issue, PR, ADR, plan file, commits — instead of
copying it. Redact secrets and tokens.
