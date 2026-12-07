#!/usr/bin/env python3
"""PreToolUse hook: check the docs before `git push` or `gh pr create`.

AGENTS.md asks for /sync-docs before shipping, but an instruction in context is
not a guarantee it runs. This hook makes the moment deterministic:

1. Docs still name a symbol, file or script the branch removed → block, every
   time, with the list (scripts/check_doc_refs.py).
2. The branch changed source but no Markdown at all → block once per commit
   with a nudge to run /sync-docs. Retrying the same command proceeds, so a
   change that genuinely needs no doc is one retry away.

Any failure of the hook itself lets the command through: a broken guard must
never stop a push.
"""

import json
import re
import subprocess
import sys
from pathlib import Path

SHIP_COMMAND_RE = re.compile(r"\bgit\s+push\b|\bgh\s+pr\s+create\b")
SOURCE_RE = re.compile(r"^(packages|apps)/[^/]+/src/.+\.(ts|tsx|py)$")
TEST_RE = re.compile(r"(\.test\.|__tests__/|/e2e/)")


def git(repo: Path, *args: str) -> str:
    return subprocess.run(
        ["git", *args], cwd=repo, capture_output=True, text=True, check=True
    ).stdout.strip()


def block(message: str) -> None:
    print(message, file=sys.stderr)
    sys.exit(2)


def main() -> None:
    event = json.load(sys.stdin)
    command = event.get("tool_input", {}).get("command", "")
    if SHIP_COMMAND_RE.search(command) is None:
        return

    repo = Path(git(Path(event.get("cwd", ".")), "rev-parse", "--show-toplevel"))
    refs = subprocess.run(
        [sys.executable, str(repo / "scripts/check_doc_refs.py")],
        cwd=repo, capture_output=True, text=True,
    )
    if refs.returncode == 1:
        block(f"docs_gate: stale doc references, fix them before shipping.\n{refs.stderr}")

    base = git(repo, "merge-base", "HEAD", "origin/main")
    changed = git(repo, "diff", "--name-only", base).splitlines()
    source_changed = any(SOURCE_RE.match(path) and TEST_RE.search(path) is None for path in changed)
    docs_changed = any(path.endswith(".md") for path in changed)
    if source_changed is False or docs_changed is True:
        return

    head = git(repo, "rev-parse", "HEAD")
    marker = Path(git(repo, "rev-parse", "--absolute-git-dir")) / "docs-gate-nudged"
    if marker.is_file() and marker.read_text().strip() == head:
        return
    marker.write_text(head)
    block(
        "docs_gate: this branch changes source but no Markdown. Run /sync-docs to "
        "check what the change made untrue. If it reports nothing to update, "
        "retry the same command: it goes through on the second attempt."
    )


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception:
        sys.exit(0)
