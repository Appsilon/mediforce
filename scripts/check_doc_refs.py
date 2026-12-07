#!/usr/bin/env python3
"""Fail when a living doc still names something the branch deleted or renamed.

`check_doc_links.py` catches a broken Markdown link. It cannot catch prose that
names a removed export, a moved source file or a dropped `pnpm` script, which
is how docs go stale after a rename: the doc still renders, it is just wrong.
This check diffs the branch against its base and greps the docs for every name
that disappeared.

What counts as gone:
- a source file deleted or renamed away (its repo path, and its basename when
  no file of that name is left anywhere in the repo);
- an exported TypeScript symbol whose declaration was removed and which no
  longer appears in any `.ts`/`.tsx` file;
- a `package.json` script that no longer exists.

Skipped, like `check_doc_links.py`: `CHANGELOG.md`, `docs/archive/`, ADRs
(a decision record names what existed on its date) and any doc whose
frontmatter says `status: historical` or `status: superseded`.

Usage:
  python3 scripts/check_doc_refs.py                 # merge-base with origin/main → working tree
  python3 scripts/check_doc_refs.py --base origin/main --committed   # CI: merge-base → HEAD
"""

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent

SKIP_FILES = {"CHANGELOG.md"}
SKIP_PREFIXES = ("docs/archive/", "docs/adr/", ".claude/worktrees/")
FROZEN_STATUSES = {"historical", "superseded"}

SOURCE_SUFFIXES = (".ts", ".tsx", ".js", ".mjs", ".py", ".json", ".yml", ".yaml", ".sql", ".sh")
GENERIC_BASENAMES = {
    "index.ts", "index.tsx", "index.js", "route.ts", "page.tsx", "layout.tsx",
    "package.json", "tsconfig.json", "types.ts", "utils.ts", "schema.ts",
    "README.md", "SKILL.md", "vitest.config.ts", "__init__.py",
}
EXPORT_RE = re.compile(
    r"^-\s*export\s+(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?"
    r"(?:function\*?|class|const|let|type|interface|enum)\s+([A-Za-z_$][\w$]*)"
)
STATUS_RE = re.compile(r"^status:\s*(\S+)", re.MULTILINE)
MIN_SYMBOL_LENGTH = 6


def git(*args: str) -> str:
    return subprocess.run(
        ["git", *args], cwd=REPO_ROOT, capture_output=True, text=True, check=True
    ).stdout


def merge_base(base: str) -> str:
    for candidate in (base, "main"):
        try:
            return git("merge-base", "HEAD", candidate).strip()
        except subprocess.CalledProcessError:
            continue
    raise SystemExit(f"check_doc_refs: cannot resolve a merge-base with {base!r}")


def tracked_files() -> list[str]:
    return [line for line in git("ls-files").splitlines() if line]


def gone_paths(diff_target: list[str], current_files: set[str]) -> dict[str, str]:
    current_basenames = {Path(path).name for path in current_files}
    gone: dict[str, str] = {}
    for line in git("diff", "--name-status", "-M", *diff_target).splitlines():
        parts = line.split("\t")
        status = parts[0]
        if status.startswith("D") is False and status.startswith("R") is False:
            continue
        old_path = parts[1]
        if old_path.endswith(SOURCE_SUFFIXES) is False:
            continue
        reason = "deleted" if status.startswith("D") else f"renamed to {parts[2]}"
        gone[old_path] = reason
        basename = Path(old_path).name
        if basename not in GENERIC_BASENAMES and basename not in current_basenames:
            gone[basename] = f"{reason} ({old_path})"
    return gone


def gone_symbols(diff_target: list[str]) -> dict[str, str]:
    removed: dict[str, str] = {}
    current_file = ""
    diff = git("diff", "--unified=0", *diff_target, "--", "*.ts", "*.tsx")
    for line in diff.splitlines():
        if line.startswith("--- a/"):
            current_file = line[len("--- a/"):]
            continue
        match = EXPORT_RE.match(line)
        if match is not None and len(match.group(1)) >= MIN_SYMBOL_LENGTH:
            removed[match.group(1)] = f"export removed from {current_file}"
    gone: dict[str, str] = {}
    for symbol, reason in removed.items():
        still_used = subprocess.run(
            ["git", "grep", "-q", "-w", symbol, "--", "*.ts", "*.tsx"], cwd=REPO_ROOT
        ).returncode == 0
        if still_used is False:
            gone[symbol] = reason
    return gone


def scripts_at(revision: str | None, package_json: str) -> set[str]:
    try:
        if revision is None:
            text = (REPO_ROOT / package_json).read_text()
        else:
            text = git("show", f"{revision}:{package_json}")
        return set(json.loads(text).get("scripts", {}))
    except (subprocess.CalledProcessError, FileNotFoundError, json.JSONDecodeError):
        return set()


def gone_scripts(base_sha: str, diff_target: list[str], committed: bool) -> dict[str, str]:
    gone: dict[str, str] = {}
    changed = git("diff", "--name-only", *diff_target, "--", "package.json", "*/package.json")
    for package_json in changed.splitlines():
        before = scripts_at(base_sha, package_json)
        after = scripts_at("HEAD" if committed else None, package_json)
        for script in before - after:
            gone[f"pnpm {script}"] = f"script removed from {package_json}"
    return gone


def living_docs(files: list[str]) -> list[str]:
    docs = []
    for path in files:
        if path.endswith(".md") is False or Path(path).name in SKIP_FILES:
            continue
        if path.startswith(SKIP_PREFIXES):
            continue
        full = REPO_ROOT / path
        if full.is_file() is False:
            continue
        status = STATUS_RE.search(full.read_text(errors="ignore")[:500])
        if status is not None and status.group(1) in FROZEN_STATUSES:
            continue
        docs.append(path)
    return docs


def term_pattern(term: str) -> re.Pattern[str]:
    if term.startswith("pnpm "):
        script = re.escape(term[len("pnpm "):])
        return re.compile(rf"pnpm (?:run )?{script}(?![\w:-])")
    return re.compile(rf"(?<![\w/.-]){re.escape(term)}(?![\w-])")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base", default="origin/main", help="branch to diff against (default origin/main)")
    parser.add_argument("--committed", action="store_true", help="compare against HEAD, ignoring the working tree")
    args = parser.parse_args()

    base_sha = merge_base(args.base)
    diff_target = [base_sha, "HEAD"] if args.committed else [base_sha]
    files = tracked_files()

    gone = {
        **gone_paths(diff_target, set(files)),
        **gone_symbols(diff_target),
        **gone_scripts(base_sha, diff_target, args.committed),
    }
    if len(gone) == 0:
        print("Doc references OK. Nothing deleted or renamed on this branch.")
        return 0

    patterns = {term: term_pattern(term) for term in gone}
    findings = []
    for doc in living_docs(files):
        for number, line in enumerate((REPO_ROOT / doc).read_text(errors="ignore").splitlines(), start=1):
            for term, pattern in patterns.items():
                if pattern.search(line) is not None:
                    findings.append(f"  {doc}:{number}  `{term}` ({gone[term]})")

    if len(findings) == 0:
        print(f"Doc references OK. {len(gone)} removed names, none left in living docs.")
        return 0

    print("Living docs still name things this branch removed:\n", file=sys.stderr)
    print("\n".join(findings), file=sys.stderr)
    print(
        "\nUpdate each doc to the new name or drop the line (/sync-docs routes them).\n"
        "ADRs, docs/archive/ and status: historical docs are records and are skipped.",
        file=sys.stderr,
    )
    return 1


if __name__ == "__main__":
    sys.exit(main())
