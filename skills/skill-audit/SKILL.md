---
name: skill-audit
description: Audits how the repo's skills and AGENTS.md rules perform in recent sessions — which fired, which never did, where the agent needed one and didn't load it — and proposes fixes. Use for a periodic agent-setup review or when a skill seems ignored.
metadata:
  version: "1.0"
---

# Skill audit

Instructions that sit in context are not the same as instructions followed.
Usage data shows the gap; this closes the loop.

## 1. Measure

```bash
python3 skills/skill-audit/scripts/skill_usage.py --days 30
```

It counts skill runs in this checkout's code-editing sessions;
`--project-glob '*mediforce*'` adds other checkouts and worktrees. It sees only
this machine's transcripts — say so in the report.

## 2. Look for misses

For each skill that ran rarely or never, ask: should it have fired? Grep recent
transcripts (`~/.claude/projects/<repo-slug>*/*.jsonl`) for the situations it
covers — a bug hunt with no `/diagnose`, a new route with no `/add-endpoint`, a
source change with no `/sync-docs`. Also look for repeated corrections from the user:
the same instruction given twice is a missing rule or skill.

## 3. Decide the lightest fix

- One right answer → a script, CI check or hook (the way `check:doc-refs` and
  `.claude/hooks/docs_gate.py` replaced "remember to sync docs").
- Wrong or missing trigger → reshape the description with `/skill-shaper`.
- Never needed → delete the skill, or make it `disable-model-invocation: true`.
- A rule in `AGENTS.md` that is a procedure → move it into a skill.

## 4. Report

A table — skill, runs, verdict (keep / reshape / enforce / delete), reason —
then the proposed edits. Change nothing until the user picks.
