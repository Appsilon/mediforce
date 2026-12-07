#!/usr/bin/env python3
"""Create one GitHub issue with its type, labels, parent and Mediforce Backlog fields, then verify them.

`gh issue create` cannot set an issue type, a parent or project fields, so this
script does all of it through the GitHub API and reads the result back.

    python3 skills/create-issue/create_issue.py labels
    python3 skills/create-issue/create_issue.py create --title "..." --body-file body.md \
        --type Task --label area/dev-quality --size S --priority P2 [--parent 1752] [--dry-run]
"""

import argparse
import json
import subprocess
import sys

PROJECT_OWNER = "Appsilon"
PROJECT_NUMBER = 172
ISSUE_TYPES = ["Task", "Bug", "Feature", "Epic"]
STATUSES = ["Idea", "Todo", "In progress", "Done"]
PRIORITIES = ["P0", "P1", "P2"]
SIZES = ["XS", "S", "M", "L", "XL"]


def run_gh(arguments: list[str], stdin_text: str | None = None) -> str:
    completed = subprocess.run(
        ["gh", *arguments], input=stdin_text, capture_output=True, text=True, check=False
    )
    if completed.returncode != 0:
        sys.exit(f"gh {' '.join(arguments[:3])} failed:\n{completed.stderr.strip()}")
    return completed.stdout


def current_repo() -> str:
    return run_gh(["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"]).strip()


def list_labels(repo: str) -> list[dict[str, str]]:
    output = run_gh(["label", "list", "--repo", repo, "--limit", "500", "--json", "name,description"])
    return json.loads(output)


def project_fields() -> tuple[str, dict[str, dict[str, object]]]:
    project = json.loads(
        run_gh(["project", "view", str(PROJECT_NUMBER), "--owner", PROJECT_OWNER, "--format", "json"])
    )
    fields = json.loads(
        run_gh(["project", "field-list", str(PROJECT_NUMBER), "--owner", PROJECT_OWNER,
                "--limit", "100", "--format", "json"])
    )
    fields_by_name = {field["name"]: field for field in fields["fields"]}
    return project["id"], fields_by_name


def option_id(fields_by_name: dict[str, dict[str, object]], field_name: str, option_name: str) -> tuple[str, str]:
    field = fields_by_name.get(field_name)
    if field is None:
        sys.exit(f"Project field '{field_name}' not found in project {PROJECT_NUMBER}")
    for option in field.get("options", []):
        if option["name"] == option_name:
            return str(field["id"]), str(option["id"])
    sys.exit(f"Option '{option_name}' not found in project field '{field_name}'")


def read_back(repo: str, number: int) -> dict[str, object]:
    owner, name = repo.split("/")
    query = """
    query($owner: String!, $name: String!, $number: Int!) {
      repository(owner: $owner, name: $name) {
        issue(number: $number) {
          url issueType { name } parent { number }
          labels(first: 30) { nodes { name } }
          projectItems(first: 10) { nodes {
            project { number }
            fieldValues(first: 30) { nodes {
              ... on ProjectV2ItemFieldSingleSelectValue { name field { ... on ProjectV2FieldCommon { name } } }
            } }
          } }
        }
      }
    }"""
    output = run_gh(["api", "graphql", "-f", f"query={query}", "-f", f"owner={owner}",
                     "-f", f"name={name}", "-F", f"number={number}"])
    issue = json.loads(output)["data"]["repository"]["issue"]
    project_values: dict[str, str] = {}
    for item in issue["projectItems"]["nodes"]:
        if item["project"]["number"] == PROJECT_NUMBER:
            for value in item["fieldValues"]["nodes"]:
                if "field" in value:
                    project_values[value["field"]["name"]] = value["name"]
    return {
        "url": issue["url"],
        "type": (issue["issueType"] or {}).get("name"),
        "parent": (issue["parent"] or {}).get("number"),
        "labels": sorted(label["name"] for label in issue["labels"]["nodes"]),
        "project": project_values,
    }


def create(arguments: argparse.Namespace) -> None:
    repo = arguments.repo or current_repo()
    known_labels = {label["name"] for label in list_labels(repo)}
    unknown_labels = [label for label in arguments.label if label not in known_labels]
    if len(unknown_labels) > 0:
        sys.exit(f"Labels not in {repo}: {unknown_labels}. Create them with `gh label create` first, "
                 "or pick from `create_issue.py labels`.")
    if arguments.priority is not None and any(label.startswith("priority/") for label in arguments.label):
        sys.exit("Priority goes in the project field (--priority), not a priority/* label.")

    if arguments.parent is not None:
        run_gh(["issue", "view", str(arguments.parent), "--repo", repo, "--json", "number"])

    with open(arguments.body_file, encoding="utf-8") as body_handle:
        body = body_handle.read()

    project_id, fields_by_name = project_fields()
    wanted_fields = {"Status": arguments.status}
    if arguments.priority is not None:
        wanted_fields["Priority"] = arguments.priority
    if arguments.size is not None:
        wanted_fields["Size"] = arguments.size
    resolved_fields = {name: option_id(fields_by_name, name, value) for name, value in wanted_fields.items()}

    if arguments.dry_run == True:
        print(json.dumps({"repo": repo, "title": arguments.title, "type": arguments.type,
                          "labels": arguments.label, "parent": arguments.parent,
                          "project": wanted_fields, "body_chars": len(body)}, indent=2))
        return

    payload = {"title": arguments.title, "body": body, "type": arguments.type, "labels": arguments.label}
    issue = json.loads(run_gh(["api", f"repos/{repo}/issues", "--method", "POST", "--input", "-"],
                              stdin_text=json.dumps(payload)))
    number = issue["number"]
    print(f"Created #{number}: {issue['html_url']}", file=sys.stderr)

    if arguments.parent is not None:
        run_gh(["api", f"repos/{repo}/issues/{arguments.parent}/sub_issues", "--method", "POST",
                "-F", f"sub_issue_id={issue['id']}"])

    item = json.loads(run_gh(["project", "item-add", str(PROJECT_NUMBER), "--owner", PROJECT_OWNER,
                              "--url", issue["html_url"], "--format", "json"]))
    for field_id, field_option_id in resolved_fields.values():
        run_gh(["project", "item-edit", "--id", item["id"], "--project-id", project_id,
                "--field-id", field_id, "--single-select-option-id", field_option_id])

    result = read_back(repo, number)
    problems = []
    if result["type"] != arguments.type:
        problems.append(f"type is {result['type']}, wanted {arguments.type}")
    if result["parent"] != arguments.parent:
        problems.append(f"parent is {result['parent']}, wanted {arguments.parent}")
    if result["labels"] != sorted(arguments.label):
        problems.append(f"labels are {result['labels']}, wanted {sorted(arguments.label)}")
    for name, value in wanted_fields.items():
        if result["project"].get(name) != value:
            problems.append(f"project {name} is {result['project'].get(name)}, wanted {value}")
    result["number"] = number
    result["problems"] = problems
    print(json.dumps(result, indent=2))
    if len(problems) > 0:
        sys.exit(1)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    subcommands = parser.add_subparsers(dest="command", required=True)

    labels_parser = subcommands.add_parser("labels", help="List the repo's current labels")
    labels_parser.add_argument("--repo")

    create_parser = subcommands.add_parser("create", help="Create and verify one issue")
    create_parser.add_argument("--repo", help="owner/name; defaults to the current checkout")
    create_parser.add_argument("--title", required=True)
    create_parser.add_argument("--body-file", required=True)
    create_parser.add_argument("--type", required=True, choices=ISSUE_TYPES)
    create_parser.add_argument("--label", action="append", default=[])
    create_parser.add_argument("--parent", type=int, help="Parent issue number (makes this a sub-issue)")
    create_parser.add_argument("--status", default="Idea", choices=STATUSES)
    create_parser.add_argument("--priority", choices=PRIORITIES)
    create_parser.add_argument("--size", choices=SIZES)
    create_parser.add_argument("--dry-run", action="store_true", help="Validate everything, create nothing")

    arguments = parser.parse_args()
    if arguments.command == "labels":
        for label in list_labels(arguments.repo or current_repo()):
            print(f"{label['name']}\t{label['description']}")
    else:
        create(arguments)


if __name__ == "__main__":
    main()
