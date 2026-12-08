# @mediforce/cli

The `mediforce` command — a server-to-server client for the platform, and the
supported way to drive Mediforce from a script, an agent, or your shell.

```bash
pnpm exec mediforce --help                  # every command group
pnpm exec mediforce <group> --help          # its commands, e.g. `images --help`
pnpm exec mediforce <group> <command> --help
pnpm exec mediforce workflow list --json    # every command takes --json
```

`--help` is the command inventory; this README does not repeat it.

**Credentials.** `MEDIFORCE_API_KEY` (else `PLATFORM_API_KEY`), environment
only, is sent as `X-Api-Key`. It holds either the system key, which bypasses
every role check, or a personal access token `mf_pat_…`, which acts as its user
and passes the same workspace and step-role gates that user passes in the UI
([ADR-0032](../../docs/adr/0032-personal-access-tokens.md)). Give an
integration a token, not the system key. Base URL: `--base-url`, else
`MEDIFORCE_BASE_URL`, else `http://localhost:9003` (`src/config.ts`). Driving a
run end to end from another system is
[`docs/guides/headless-operation.md`](../../docs/guides/headless-operation.md).

## Why it exists

**If the CLI covers an operation, use it — never hand-rolled REST.** Curling an
endpoint duplicates auth, error handling and output shaping that already exist
here, and it silently forks from the contract the moment a handler changes. When
a command is missing, add it in the same task rather than reaching for `fetch`.

Commands are thin: each one parses flags, calls the platform through the typed
client of [`@mediforce/platform-api`](../platform-api/README.md), and prints.
Business logic belongs in the handler, where the UI and agents get it too.

## Adding a command

Start at `src/define-command.ts` — it owns `--help`, `--json`, exit codes
(parse error → 2, API error → 1) and client injection — then add one file under
`src/commands/` and wire it in `src/cli.ts`. The full recipe, the dev
environment and the REST fallback ladder are the `use-mediforce` skill
([`skills/use-mediforce/SKILL.md`](../../skills/use-mediforce/SKILL.md)).

## Rules

**Never point it at production.** Development targets a local platform; staging
is explicit and deliberate.

**Every command supports machine-readable output.** Agents parse this. Adding a
command that only prints prose makes it unusable by half its callers. Warnings
go to stderr so `--json` stdout stays one document.

**A secret the platform shows once, the CLI prints first.**
`namespace create-join-link` leads with the URL and then says the token cannot
be shown again, because only its hash is stored
([ADR-0021](../../docs/adr/0021-workspace-join-links.md)). A command that buries
a once-only value under its metadata is a command whose output gets truncated
past the part that mattered.

**`images` is not `system images`.** `images` is a workspace's Image Catalog;
`system images` is the deployment-wide Docker daemon listing. Both are explained
in [`docs/guides/docker-image-setup.md`](../../docs/guides/docker-image-setup.md).
`system rmi` and `email status` need a deployment admin's token or the system
key; only the system key runs `system deployment-admin grant|revoke`
([ADR-0036](../../docs/adr/0036-deployment-admin.md)).
