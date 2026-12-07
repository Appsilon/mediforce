# Review checklist — what Mediforce reviews catch

Repo-specific items only. General review sense (injection, swallowed errors,
N+1) and the rules already in `AGENTS.md` are not repeated here.

## Reuse the mechanism that exists

Grep before accepting a new helper, and note the search in the finding.

| Diff does | Should use |
|---|---|
| `fetch` from the browser | `@/lib/use-mediforce` / `apiFetch` |
| curl / raw HTTP from node or scripts | the `Mediforce` client or `pnpm exec mediforce` |
| a new ad-hoc object shape | a Zod schema in `platform-core` |
| a new `'use server'` file | handler in `platform-api` + contract + route adapter (ADR-0005) |
| `setTimeout` / `setInterval` for background work | BullMQ via `container-worker` |
| its own run/step orchestration | `workflow-engine` + `agent-runtime` primitives |
| a bespoke UI control | existing components, shadcn, sonner |
| hand-rolled auth or namespace scoping | the existing route wrapper and scoped repositories |

## Boundaries

- Imports cross packages through the package entry point, never `src/` internals.
- Dependency direction matches `docs/concepts/architecture.md`.
- Repository reads are caller-scoped (ADR-0004): no broad query filtered in memory.

## Data and API

- No unbounded list read; a list endpoint paginates.
- A new env var is labelled in `env-vars.toml` (`/add-env-var`) and has a safe default; `deploy`/`public` vars are forwarded in `docker-compose.prod.yml`.
- Error responses keep the shared shape and don't leak internals.

## Tests

- New endpoint or handler → L3 API E2E. Pure logic → L1. UI journey → L4, a real
  multi-step flow, not "button is visible".
- A test changed only to go green is a finding.

## Comments

- Keep a comment only when it explains *why*: a constraint, invariant or gotcha.
- Cut restated code, section banners (`// ---- POST /api/foo ----`), plan or
  migration history (`// Phase 2.5`, `// replaces the old action`) and
  "used by X" notes — that belongs in the PR description.

## Removal

- A replacement deletes what it replaced, with its fixtures and config keys.
- Every removed function's call sites and doc mentions are gone too
  (`pnpm check:doc-refs`).
