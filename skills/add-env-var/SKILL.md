---
name: add-env-var
description: Adds an environment variable or feature toggle so it ships deployable — a safe default, wired through every runtime, documented once. Use when code starts reading a new env var or a feature needs an on/off switch.
metadata:
  version: "1.0"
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
2. Forward it in `docker-compose.prod.yml` under the service that reads it:
   `- NAME=${NAME:-<default>}`. Staging layers `docker-compose.staging.yml` on
   top of prod, so prod is the one place to add it.
3. Add it to `.env.example` with a one-line comment.
4. Document it in `docs/start/dev-quickref.md` and in the README of the package
   that reads it, if callers must know.
5. A secret never gets a default and is never logged.

Test the unset path: the feature should be absent, not broken.
