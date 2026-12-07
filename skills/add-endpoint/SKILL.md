---
name: add-endpoint
description: Adds a platform API operation end to end — Zod contract, framework-free handler, Next.js route adapter, typed client method, CLI command and L3 test. Use when adding or changing an API endpoint or any new mutation.
metadata:
  version: "1.0"
---

# Add an endpoint

Every client — UI, CLI, agents, tests — calls the same handler. An operation
that lives anywhere else (a `'use server'` file, logic in a route, raw `fetch`)
forks the contract (ADR-0005). The full pattern, pipeline and rules:
`docs/reference/api-architecture.md` — read "Rules handlers keep" before writing
the handler.

## Steps

1. **Test first.** An L3 API journey in `packages/platform-ui/e2e/api/`
   (`/new-test`); `tasks-claim.journey.ts` is a compact example. It proves auth,
   middleware and Postgres agree — a handler unit test can't.
2. **Contract** — input and output Zod schemas in
   `packages/platform-api/src/contract/<domain>.ts`, re-exported from the index.
3. **Handler** — `packages/platform-api/src/handlers/<domain>/<name>.ts`,
   `(input, scope) => Promise<output>`, exported from `handlers/index.ts`.
   Data only through `scope`; throw `HandlerError` subclasses. A trivial read
   needs no handler: wire `listAdapter` / `getByIdAdapter` from `_generic.ts`.
4. **Route** — `packages/platform-ui/src/app/api/<path>/route.ts`, ~15 lines
   around `createRouteAdapter` (`successStatus: 201` when it creates).
5. **Client** — a method on the `Mediforce` class in
   `packages/platform-api/src/client/index.ts`, parsing through the output schema.
   The UI calls it as `mediforce.<domain>.<op>()` from `@/lib/mediforce`.
6. **CLI** — a command for it, unless no user would script it
   (`/use-mediforce` has the recipe).

## Checks that bite

- A handler never imports Next.js, Drizzle or raw repositories
  (`no-raw-repo-imports.test.ts` fails CI).
- A `namespace` from the request narrows the caller's memberships; it never
  grants access.
- Role checks go through the predicates in `packages/platform-api/src/auth.ts`,
  not hand-written comparisons.
- Audit actors come from `actorFromCaller`, so token calls aren't logged as UI clicks.
- A list endpoint paginates; no unbounded read.
