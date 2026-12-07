---
name: add-env-var
description: Adds an environment variable or feature toggle so it ships deployable — a safe default, wired through every runtime, documented once. Use when code starts reading a new env var or a feature needs an on/off switch.
metadata:
  version: "1.1"
---

# Add an env var

A deploy must never need a per-environment config change to keep working. The
two ways a new variable breaks that: no safe default, so an environment that
hasn't set it crashes; or not forwarded into the container, so setting it in
`.env` silently does nothing.

## Decide the default

- Pick the value that keeps the common deployment working. A login method is on
  by default; `false` is for the rare estate that opts out.
- **Derive, don't require**: `APP_BASE_URL` falls back to `NEXT_PUBLIC_APP_URL`.
- Unconfigured → the feature is "not offered", never a crash.
- Fail at boot only when silent behaviour would harm users (emailing dead
  `localhost` links), and even then keep a default so a normal deploy never trips it.

## Wire the whole path

1. Read it in code with the default from above.
2. Label it in `env-vars.toml` — one label per var, with a short `why` when
   the label is not obvious:

   | Label | Meaning |
   |---|---|
   | `deploy` | forwarded in `docker-compose.prod.yml` under the service that runs the code |
   | `public` | `deploy` + a platform-ui Dockerfile `ARG` + a compose `build.args` entry (`NEXT_PUBLIC_*`) |
   | `fixed` | the in-code default is right in every deployed container |
   | `dev` | local, mock, debug or test only |
   | `ambient` | set by the OS, Node, Next.js or the host |
   | `external` | configured by its own launcher (CLI, stdio MCP server) |

   Whether a var reaches prod is a per-var decision; nothing is forwarded for you.
3. `deploy`/`public`: forward it in `docker-compose.prod.yml` under the service
   that runs the code: `- NAME=${NAME:-<default>}`. Package `container-worker`
   runs in service `container-worker`, every other package in `platform-ui`;
   an entry's `services = [...]` overrides that. Staging layers
   `docker-compose.staging.yml` on top of prod, so prod is the one place to add it.
4. Add it to `.env.example` with a one-line comment.
5. Document it in `docs/start/dev-quickref.md` and in the README of the package
   that reads it, if callers must know.
6. A secret never gets a default and is never logged.

`pnpm check:env` (`scripts/check_env_wiring.py`, in CI) fails on a var read
under `packages/` with no label, on a label nothing reads any more, and on a
`deploy`/`public` var the prod compose does not forward. It cannot see a dynamic
`process.env[name]` read, file copies, volume mounts, compose overlays or vars
an SDK reads implicitly — wire those by hand; the check does not cover them.

Test the unset path: the feature should be absent, not broken.
