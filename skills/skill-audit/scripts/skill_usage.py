#!/usr/bin/env python3
"""Count how often each repo skill fired in local Claude Code sessions.

Reads the session transcripts Claude Code keeps under
~/.claude/projects/<slug-of-this-repo>*/ and prints, for sessions that edited
code: how many there were, how many ran each skill, and which skills never ran.
Only the local machine's sessions are visible; teammates' are not.

Usage: python3 skills/skill-audit/scripts/skill_usage.py [--days 30] [--project-glob '*mediforce*']
"""

import argparse
import json
import re
import time
from collections import Counter
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
PROJECTS_DIR = Path.home() / ".claude" / "projects"
CODE_FILE_RE = re.compile(r"\.(ts|tsx|py|sql|json|ya?ml)$")
COMMAND_RE = re.compile(r"<command-name>/?([\w:-]+)</command-name>")


def repo_skills() -> list[str]:
    return sorted(path.parent.name for path in (REPO_ROOT / "skills").glob("*/SKILL.md"))


def transcripts(days: int, project_glob: str | None) -> list[Path]:
    pattern = project_glob or re.sub(r"[^A-Za-z0-9]", "-", str(REPO_ROOT)) + "*"
    cutoff = time.time() - days * 86400
    return [
        transcript
        for directory in PROJECTS_DIR.glob(pattern)
        for transcript in directory.glob("*.jsonl")
        if transcript.stat().st_mtime >= cutoff
    ]


def scan(transcript: Path) -> tuple[set[str], bool, bool]:
    used: set[str] = set()
    edited_code = False
    opened_pr = False
    for line in transcript.open(errors="ignore"):
        try:
            entry = json.loads(line)
        except json.JSONDecodeError:
            continue
        content = (entry.get("message") or {}).get("content")
        if isinstance(content, str):
            used.update(COMMAND_RE.findall(content))
            continue
        if isinstance(content, list) is False:
            continue
        for item in content:
            if isinstance(item, dict) is False:
                continue
            if item.get("type") == "text" and entry.get("type") == "user":
                used.update(COMMAND_RE.findall(item.get("text", "")))
            if item.get("type") != "tool_use":
                continue
            tool_input = item.get("input", {})
            if item.get("name") == "Skill":
                used.add(str(tool_input.get("skill", "")).lstrip("/"))
            if item.get("name") in ("Edit", "Write") and CODE_FILE_RE.search(tool_input.get("file_path", "")):
                edited_code = True
            if item.get("name") == "Bash" and "gh pr create" in tool_input.get("command", ""):
                opened_pr = True
    return used, edited_code, opened_pr


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--days", type=int, default=30)
    parser.add_argument("--project-glob", help="project folders to read, e.g. '*mediforce*' for every checkout")
    args = parser.parse_args()

    skills = repo_skills()
    runs: Counter[str] = Counter()
    code_sessions = 0
    pr_sessions = 0
    sessions = transcripts(args.days, args.project_glob)
    for transcript in sessions:
        used, edited_code, opened_pr = scan(transcript)
        if edited_code is False:
            continue
        code_sessions += 1
        pr_sessions += opened_pr
        runs.update(skill for skill in used if skill in skills)

    print(f"Last {args.days} days: {len(sessions)} sessions, {code_sessions} edited code, {pr_sessions} opened a PR.\n")
    print("Runs in code-editing sessions:")
    for skill in skills:
        print(f"  {runs[skill]:>4}  {skill}")
    never = [skill for skill in skills if runs[skill] == 0]
    if len(never) > 0:
        print(f"\nNever ran: {', '.join(never)}")


if __name__ == "__main__":
    main()
