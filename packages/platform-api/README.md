# @mediforce/platform-api

The headless platform. Every mutation and query lives here as a framework-free
handler: `(input, scope) => Promise<output>`. No HTTP, no Next.js, no JSON.

This is the package that makes the UI, the CLI, agents and tests peers rather
than a hierarchy — they all call the same function. A handler that knew about
`NextRequest` would be reachable from exactly one of them.

**Used by** `platform-ui` (route adapters), `cli` and `mediforce-mcp` (the typed
`Mediforce` client in `./client`), and apps that call the platform. **Builds
on** `platform-core`, `platform-infra`, `workflow-engine` and `agent-runtime`.
Subpath exports are in `package.json`.

```
UI route adapter ─┐
CLI command ──────┼─► handler(input, scope) ─► repositories ─► Postgres
agent / MCP ──────┘
```

A handler receives already-parsed input and an already-authenticated
`CallerScope`. It never authenticates, never parses a request body, and never
formats a response — the adapter does that. Pipeline, boundaries, errors and
the detail behind every rule below:
[`docs/reference/api-architecture.md`](../../docs/reference/api-architecture.md).
Evaluation, assistant and model-settings internals:
[`docs/reference/platform-api-llm-and-evaluation.md`](../../docs/reference/platform-api-llm-and-evaluation.md).

## Rules

**New mutations land here, not as Server Actions.** A handler plus a Zod
contract plus a route adapter
([ADR-0005](../../docs/adr/0005-headless-platform-api-ui-separation.md)).

**Authorization is the scope's job.** Data access is scoped through
`CallerScope` rather than filtered afterwards
([ADR-0004](../../docs/adr/0004-scoped-data-access-authorization.md)). A handler
that queries broadly and trims later has already read data the caller was not
entitled to.

**A client-supplied namespace is a filter, never a grant.** A list wrapper that
takes an optional `namespace` from the query string narrows it through
`narrowToMemberships`; passing it straight to the raw repository lets a caller
read any workspace's private rows.

**Role checks live in the handler, never in the wrapper** — and only through the
predicates in [`src/auth.ts`](src/auth.ts). The built-in roles are data the
predicate reads, never a name `auth.ts` knows. A handler that needs a new check
calls the predicate rather than writing its own.

**Only `previewJoinLink` and `redeemJoinLink` may ignore `scope.caller`** — the
join-link token is their authorization.

**Build audit actors with `actorFromCaller`**, or a personal access token's
actions are recorded as a click in the UI. A handler that drives the engine
passes the token on too — `engineTokenFields(actor)` / `tokenId` (see
[api-architecture](../../docs/reference/api-architecture.md)).

**Webhook events and Scores have one write path each.** Events come from the
repositories wrapped by `withWebhookEvents`, never from a handler or the engine;
every Score goes through `recordScore`.

**`getPlatformServices()` is the only composition root.** It wires repositories,
the workflow engine, the plugin and action registries. `platform-ui`'s
`src/lib/platform-services.ts` is a re-export shim scheduled for deletion.

## Testing

Handlers are directly unit-testable — no HTTP, no server; `./testing` provides
the doubles. Product features additionally need an L3 API E2E, which proves the
storage backend, middleware and auth actually agree; see
[`docs/testing/e2e-strategy.md`](../../docs/testing/e2e-strategy.md).
