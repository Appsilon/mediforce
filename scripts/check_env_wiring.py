#!/usr/bin/env python3
"""Fail when code under `packages/` reads an env var nobody decided how to deploy.

Every var read under `packages/` needs a label in `env-vars.toml`:

  deploy    forwarded in `docker-compose.prod.yml` under the service that runs the code
  public    deploy + a platform-ui Dockerfile `ARG` + a compose `build.args` entry
  fixed     the in-code default is right in every deployed container
  dev       local, mock, debug or test only
  ambient   set by the OS, Node, Next.js or the host
  external  configured by its own launcher (CLI, stdio MCP server)

The check forwards nothing. It fails on a var read but not labelled, a label
nobody reads any more, and a `deploy`/`public` var the prod compose does not
forward to every service that runs a package reading it. Package
`container-worker` runs in service `container-worker`; every other package runs
in `platform-ui`; an entry's `services = [...]` overrides that.

Known misses: dynamic `process.env[expr]` reads, file copies, volume mounts,
compose overlays, vars an SDK reads implicitly.

Usage:
  python3 scripts/check_env_wiring.py
"""

import os
import re
import sys
import tomllib
from dataclasses import dataclass, field
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent

LABELS = {"deploy", "public", "fixed", "dev", "ambient", "external"}
FORWARDED_LABELS = {"deploy", "public"}
DEFAULT_SERVICE = "platform-ui"
PACKAGE_SERVICES = {"container-worker": ["container-worker"]}
PUBLIC_SERVICE = "platform-ui"

SOURCE_SUFFIXES = {".ts", ".tsx", ".js", ".mjs", ".cjs"}
EXCLUDED_DIRS = {"node_modules", "dist", ".next", "coverage", "__tests__", "e2e", "fixtures", "__fixtures__"}
EXCLUDED_FILE_MARKERS = (".test.", ".spec.")
EXCLUDED_PATHS = ("packages/platform-ui/playwright.config.ts",)
EXCLUDED_PREFIXES = ("packages/platform-ui/scripts/",)

NAME = r"([A-Z][A-Z0-9_]*)"
QUOTED_NAME = r"""['"`]""" + NAME + r"""['"`]"""
ENV_READ_PATTERNS = (
    # process.env.NAME and an injected env object: env.NAME
    re.compile(r"\b(?:process\.env|env)\." + NAME + r"\b"),
    # process.env['NAME'] / env["NAME"]
    re.compile(r"\b(?:process\.env|env)\[\s*" + QUOTED_NAME + r"\s*\]"),
    # requireEnv('NAME') and friends
    re.compile(r"\brequireEnv\(\s*" + QUOTED_NAME),
)

COMPOSE_ENTRY = re.compile(r"^-\s*['\"]?([A-Za-z_][A-Za-z0-9_]*)(?:=.*)?['\"]?$")
COMPOSE_MAP_ENTRY = re.compile(r"^([A-Za-z_][A-Za-z0-9_]*)\s*:")
# const { NAME, OTHER: alias } = process.env / = env
ENV_DESTRUCTURE = re.compile(r"\{([^{}]*)\}\s*=\s*(?:process\.env|env)\b")
DESTRUCTURED_KEY = re.compile(r"^\s*" + NAME + r"\s*(?::|=|$)")
DOCKERFILE_ARG = re.compile(r"^\s*ARG\s+([A-Za-z_][A-Za-z0-9_]*)", re.MULTILINE)


def find_env_reads(source: str) -> set[str]:
    names: set[str] = set()
    for pattern in ENV_READ_PATTERNS:
        names.update(pattern.findall(source))
    for destructured in ENV_DESTRUCTURE.findall(source):
        for part in destructured.split(","):
            key = DESTRUCTURED_KEY.match(part)
            if key is not None:
                names.add(key.group(1))
    return names


def is_scanned(relative_path: str) -> bool:
    path = Path(relative_path)
    if path.suffix not in SOURCE_SUFFIXES:
        return False
    if any(part in EXCLUDED_DIRS for part in path.parts):
        return False
    if any(marker in path.name for marker in EXCLUDED_FILE_MARKERS):
        return False
    if relative_path in EXCLUDED_PATHS:
        return False
    return relative_path.startswith(EXCLUDED_PREFIXES) is False


def scan_packages(root: Path) -> dict[str, dict[str, list[str]]]:
    """Map var name -> package name -> files reading it."""
    reads: dict[str, dict[str, list[str]]] = {}
    for directory, subdirectories, filenames in os.walk(root / "packages"):
        subdirectories[:] = sorted(name for name in subdirectories if name not in EXCLUDED_DIRS)
        for filename in sorted(filenames):
            file_path = Path(directory) / filename
            relative = file_path.relative_to(root).as_posix()
            if is_scanned(relative) is False:
                continue
            package = relative.split("/")[1]
            for name in find_env_reads(file_path.read_text(encoding="utf-8", errors="replace")):
                reads.setdefault(name, {}).setdefault(package, []).append(relative)
    return reads


@dataclass
class ComposeService:
    environment: set[str] = field(default_factory=set)
    build_args: set[str] = field(default_factory=set)


def _strip_comment(line: str) -> str:
    if line.lstrip().startswith("#"):
        return ""
    return line.rstrip()


def parse_compose(text: str) -> dict[str, ComposeService]:
    """Read service environment and build.args names from a compose file.

    A hand parser for the shapes our compose files use: list form
    (`- NAME=value`, bare `- NAME`) and map form (`NAME: value`). No PyYAML on
    the CI runner.
    """
    services: dict[str, ComposeService] = {}
    in_services = False
    service_indent = -1
    current: ComposeService | None = None
    # (indent of the key that opened the block, which set it collects into)
    block: tuple[int, set[str]] | None = None
    build_indent = -1

    for raw_line in text.splitlines():
        line = _strip_comment(raw_line)
        if line.strip() == "":
            continue
        indent = len(line) - len(line.lstrip(" "))
        content = line.strip()

        if indent == 0:
            in_services = content == "services:"
            current = None
            block = None
            service_indent = -1
            continue
        if in_services is False:
            continue

        if block is not None and indent > block[0]:
            entry = COMPOSE_ENTRY.match(content) or COMPOSE_MAP_ENTRY.match(content)
            if entry is not None:
                block[1].add(entry.group(1))
            continue
        block = None

        if service_indent == -1:
            service_indent = indent
        if indent == service_indent:
            name = content.rstrip(":").strip()
            current = services.setdefault(name, ComposeService())
            build_indent = -1
            continue
        if current is None:
            continue

        if content == "build:":
            build_indent = indent
            continue
        if build_indent != -1 and indent <= build_indent:
            build_indent = -1
        if content == "environment:" and build_indent == -1:
            block = (indent, current.environment)
        elif content == "args:" and build_indent != -1:
            block = (indent, current.build_args)
    return services


def parse_dockerfile_args(text: str) -> set[str]:
    return set(DOCKERFILE_ARG.findall(text))


@dataclass
class Entry:
    label: str
    services: list[str] | None = None


def parse_registry(text: str) -> tuple[dict[str, Entry], list[str]]:
    errors: list[str] = []
    entries: dict[str, Entry] = {}
    for name, value in tomllib.loads(text).items():
        if isinstance(value, dict) is False:
            errors.append(f"{name}: entry must be a table with a `label`")
            continue
        label = value.get("label")
        if label not in LABELS:
            errors.append(f"{name}: label {label!r} is not one of {sorted(LABELS)}")
            continue
        services = value.get("services")
        if services is not None and (
            isinstance(services, list) is False or all(isinstance(service, str) for service in services) is False
        ):
            errors.append(f"{name}: `services` must be a list of service names, got {services!r}")
            continue
        entries[name] = Entry(label=label, services=services)
    return entries, errors


def services_for(entry: Entry, packages: dict[str, list[str]]) -> list[str]:
    if entry.services is not None:
        return entry.services
    wanted: list[str] = []
    for package in sorted(packages):
        for service in PACKAGE_SERVICES.get(package, [DEFAULT_SERVICE]):
            if service not in wanted:
                wanted.append(service)
    return wanted


def check(
    reads: dict[str, dict[str, list[str]]],
    registry: dict[str, Entry],
    compose: dict[str, ComposeService],
    dockerfile_args: set[str],
) -> list[str]:
    errors: list[str] = []
    for name in sorted(reads):
        files = sorted(file for package_files in reads[name].values() for file in package_files)
        where = files[0] if len(files) == 1 else f"{files[0]} (+{len(files) - 1} more)"
        entry = registry.get(name)
        if entry is None:
            errors.append(f"{name}: read in {where} but has no label in env-vars.toml")
            continue
        if entry.label not in FORWARDED_LABELS:
            continue
        for service in services_for(entry, reads[name]):
            if name not in compose.get(service, ComposeService()).environment:
                errors.append(
                    f"{name}: labelled `{entry.label}` but docker-compose.prod.yml does not forward it "
                    f"to service `{service}` (read in {where})"
                )
        if entry.label == "public":
            if name not in dockerfile_args:
                errors.append(f"{name}: labelled `public` but packages/platform-ui/Dockerfile has no `ARG {name}`")
            if name not in compose.get(PUBLIC_SERVICE, ComposeService()).build_args:
                errors.append(
                    f"{name}: labelled `public` but docker-compose.prod.yml has no build.args entry "
                    f"for service `{PUBLIC_SERVICE}`"
                )
    for name in sorted(set(registry) - set(reads)):
        errors.append(f"{name}: labelled in env-vars.toml but no code under packages/ reads it — remove the entry")
    return errors


def main(root: Path = REPO_ROOT) -> int:
    registry, errors = parse_registry((root / "env-vars.toml").read_text(encoding="utf-8"))
    compose = parse_compose((root / "docker-compose.prod.yml").read_text(encoding="utf-8"))
    dockerfile_args = parse_dockerfile_args((root / "packages/platform-ui/Dockerfile").read_text(encoding="utf-8"))
    errors += check(scan_packages(root), registry, compose, dockerfile_args)
    if len(errors) == 0:
        print(f"check:env OK — {len(registry)} env vars labelled")
        return 0
    print("check:env failed. Label each var in env-vars.toml (see /add-env-var):", file=sys.stderr)
    for error in errors:
        print(f"  {error}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else REPO_ROOT))
