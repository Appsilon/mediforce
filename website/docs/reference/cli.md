---
title: CLI reference
sidebar_label: CLI
sidebar_position: 8
---

# CLI reference

The CLI talks to the same API as the app and authenticates with whatever
`MEDIFORCE_API_KEY` holds: the deployment's `PLATFORM_API_KEY` (acts as the
system, bypassing step roles) or a personal access token `mf_pat_…` from
workspace settings (acts as you, held to every step's allowed roles). Anything
you can do in the app you can script.

```bash
pnpm exec mediforce <command> [options]
```

Almost everything is scoped to a workspace, but the flag that names it is not
uniform: workflow, run and secret commands take `--namespace <handle>`, while the
`namespace` family takes `--handle <handle>`. Listing commands take neither —
they return everything the key can see. Every command accepts `--help`, which
prints its real arguments; the tables below name the ones that are required.

## Workflows

| Command | Does |
|---|---|
| `workflow list` | Every workflow the key can see |
| `workflow get <name>` | One workflow, including its default version |
| `workflow list-versions <name>` | Every version |
| `workflow register --file <path>` | Validate a definition's schema and store a new version |
| `workflow validate <file>` | Schema validation only, stores nothing |
| `workflow schema` | The definition JSON schema |
| `workflow import --repo --path` | Import one definition from a git repo |
| `workflow copy <name> --target-namespace` | Copy into another workspace |
| `workflow trigger-list <name>` | Triggers attached to a workflow |
| `workflow trigger-add <name> --trigger` | Attach a `cron`, `webhook` or `manual` trigger |
| `workflow trigger-update <name> --trigger` | Change a cron schedule or its static payload |
| `workflow trigger-start` / `trigger-stop <name>` | Enable or disable one without deleting it |
| `workflow trigger-remove <name> --trigger` | Delete a trigger |
| `workflow trigger-export` / `trigger-import <name>` | Move triggers between deployments as a file |
| `workflow set-visibility <name>` | `public` or `private` |
| `workflow archive <name>` | Hide without deleting |
| `workflow delete <name>` | Remove |

## Runs

| Command | Does |
|---|---|
| `run start --workflow <name>` | Start a run. `--dry-run` mocks agent and script steps |
| `run list` | Runs, filterable |
| `run get <id>` | One run |
| `run watch <id>` | Follow live |
| `run logs <id>` | Step logs |
| `run files <id>` | Output files |
| `run download <id>` | Download outputs |
| `run cancel <id>` | Stop a run in flight |
| `run archive <id>` | Hide a finished run |
| `run bulk-cancel` / `run bulk-archive <ids>` | Act on comma-separated run IDs |

## Tasks

| Command | Does |
|---|---|
| `task list` | Tasks waiting on people |
| `task get <id>` | One task |
| `task context <id>` | What a reviewer sees — previous step output, agent output, files — plus the JSON Schema of the payload `task complete` accepts |
| `task claim <id>` | Take it |
| `task complete <id> --payload` | Submit a JSON payload — `{"kind":"verdict","verdict":"approve"}` |

## Agents and models

| Command | Does |
|---|---|
| `agent list` / `agent get <id>` | Browse agent definitions, by ID |
| `agent create --file` / `agent delete <id>` | Manage them |
| `agent set-visibility <id>` | `public` or `private` |
| `agent run-list` / `agent run-get <id>` | Agent run history |
| `model list` / `model get <id>` | The model registry |
| `model sync` | Refresh the registry |
| `model validate <ids>` | Check comma-separated model IDs against the registry |

## Secrets and config

| Command | Does |
|---|---|
| `secret set --key --value/--stdin` | Store a secret, encrypted at rest |
| `secret list` | Names only, never values |
| `secret delete --key` | Remove |
| `config get` / `config set` | Deployment configuration |
| `config test-webhook` | Send a test notification to the deployment's alert webhook |

## Workspaces and people

| Command | Does |
|---|---|
| `namespace create` / `namespace get --handle` / `namespace update` | Manage workspaces |
| `namespace update --handle --output-budget low\|default\|high\|max --reasoning-effort default\|low\|medium\|high --default-model <id>\|platform` | Set the workspace's LLM output budget, reasoning effort and default model (owners and admins) |
| `namespace set-my-model-settings --handle --output-budget low\|default\|high\|max\|workspace --reasoning-effort default\|low\|medium\|high\|workspace --default-model <id>\|workspace` | Set your own output budget, reasoning effort and default model in a workspace, overriding the workspace's |
| `namespace set-member-role --handle --uid --role` | Change someone's role |
| `namespace remove-member` / `namespace leave --handle` | Membership |
| `namespace reset --handle` | Empty a workspace |
| `namespace delete --handle` | Remove it |
| `audit list --namespace [--limit 1-100] [--cursor]` | A workspace's audit trail, newest first; with the platform API key, also a deleted workspace's |
| `users me` | Who the current key authenticates as |
| `users clear-must-change-password --uid` | Release someone stuck in first-password setup |
| `token list [--uid]` | Personal access tokens, live and spent (`--uid` with the system key) |
| `token revoke <id>` | Revoke a personal access token (system key only; a token cannot revoke tokens) |
| `webhook-subscription list\|create\|enable\|disable\|delete\|test --namespace` | Outbound event webhooks (owners and admins). `create --url --events task.created,run.failed [--workflow]` prints the signing secret once; `test <id>` sends one signed ping |
| `webhook-subscription deliveries --namespace [--subscription] [--status pending\|delivered\|dead]` | The delivery outbox: what was sent, what is retrying, what gave up |

## Images

See [Container images](../images/) for which path to take.

| Command | Does |
|---|---|
| `images list` / `images show <entry-id> --namespace` | The workspace's Image Catalog, and one entry's versions |
| `images create --namespace --name --intent` + `--repo` / `--reference` / `--workflow` | Catalogue an image |
| `images build --namespace` + `--repo --commit` or `--reference --context` | Build a version from a git repo, or upload a local folder |
| `images pull --namespace --reference --tag` | Pull a registry image and catalogue it |
| `images publish <entry-id> --namespace --version --reference` | Keep a workflow-built image as an entry of its own |
| `images update <entry-id> --namespace` | Change an entry's source, name or description |
| `images delete <entry-id> --namespace` | Remove an entry and its images |
| `images seed --namespace` | Catalogue the five default images |

## Cowork and system

| Command | Does |
|---|---|
| `cowork list` / `cowork get <id>` / `cowork get-by-instance <run-id>` | Cowork sessions |
| `cowork chat <id>` | Talk in a session |
| `system status` | Docker health, images and disk; the deployment-admin count, with a warning at zero |
| `system images` / `system rmi <id>` / `system disk` | Inspect and prune step images (`rmi` needs a deployment admin's token or the system API key) |
| `system deployment-admin grant\|revoke <email>` | Make a user a deployment admin, or stop them being one (needs the system API key) |
| `system prune-images [--dry-run]` | Delete workflow-built images nothing needs any more (also run daily by the heartbeat) |
| `system credits --namespace` | Model credit remaining |
| `email status` | Which mail transport is configured, and its from address (needs a deployment admin's token or the system API key) |
| `assistant ask <message> --definition [--conversation-id]` | Ask the workflow assistant about a canvas; `--conversation-id` continues a saved conversation |
| `assistant conversations-list --namespace [--kind] [--workflow-name] [--step-id] [--agent-id]` | Your saved assistant conversations, newest first (needs a personal access token) |
| `assistant conversations-get\|conversations-delete <id> --namespace` | Read or delete one of your saved assistant conversations |
| `processes agent-events <run-id>` | Agent events for a run |

:::note Never point the CLI at production by accident
Commands act on whichever deployment the CLI is configured against. Check with
`users me` before anything destructive.
:::
