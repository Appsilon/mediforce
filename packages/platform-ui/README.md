# @mediforce/platform-ui

Main web application for Mediforce — Next.js 16 (App Router): workspace pages,
the HTTP route adapters over `platform-api` handlers (`src/app/api/`), the
credential gate (`src/proxy.ts`: system API key, personal access token,
NextAuth session, CORS), and the L3 API / L4 UI Playwright suites (`e2e/`).

Top of the dependency graph: it consumes every other package and nothing
consumes it. That position is the reason its rules are about restraint — code
that lands here is reachable from the browser and from nowhere else.

## Rules

**Routes are adapters, not logic.** A route parses the request, builds the
caller scope, calls a handler in
[`@mediforce/platform-api`](../platform-api/README.md), and serialises the
result. Business logic in a route is unreachable from the CLI and from agents,
which call the same handler directly —
[`docs/reference/api-architecture.md`](../../docs/reference/api-architecture.md).

**No new Server Actions.** Every mutation is a handler plus a Zod contract plus a
route adapter ([ADR-0005](../../docs/adr/0005-headless-platform-api-ui-separation.md)).

**A public route brings its own guards.** `proxy.ts` exempts `/api/auth/*` and
`/api/join/*` because you cannot present a session while obtaining one. Those
routes supply a JSON content-type check (a cross-site form post can only send
the three form encodings, so demanding JSON blocks CSRF) and, for anything that
sends mail, a budget from `@/lib/rate-limit` in the same commit
([ADR-0021](../../docs/adr/0021-workspace-join-links.md) §6). A public route
without both is how an endpoint becomes a mail relay.

**Never call `fetch` directly from a client component.** Middleware 401s
silently because no auth header is attached. Use the typed `mediforce` client
from `@/lib/mediforce`, or `apiFetch` from `@/lib/api-fetch` for an endpoint
not on the contract — the `use-mediforce` skill has the full ladder.

**`src/lib/platform-services.ts` is a re-export shim, not an API.** The
composition root is `getPlatformServices()` in `@mediforce/platform-api/services`;
the shim exists only until its call sites migrate. Do not add symbols to it.

**The guide points at `data-tour`, not at class names.** A guide step names a
`data-tour` value; adding one means putting that attribute on the real element,
never a CSS selector a restyle silently breaks. A step whose element is absent
narrates centred, so a guide survives a panel that is not rendered. Chapters
(`src/lib/tour-content.ts`) are held by a test to ≥ 3 steps and at most two
rings per element; a chapter's `match` may end in `?tab=…` so each tab of a page
gets its own.

**Demo scenarios route through one pure function.** A scenario
(`src/lib/demo-content.ts`) walks one job across pages; every routing decision
is `nextRouteAction` in `src/lib/demo.ts` — keep it that way, because the bugs
here come from two rules disagreeing about one pathname. A step navigates once;
a later URL change on that page is the viewer's. The Guide and Demo are
deliberately ungated: static copy in the bundle, no privileged data behind it.

## Running and testing it

Commands, ports, env vars and troubleshooting live in
[`docs/start/dev-quickref.md`](../../docs/start/dev-quickref.md); first-time
setup in [`GETTING-STARTED.md`](../../GETTING-STARTED.md). The authority on this
package's environment is [`.env.example`](.env.example) — copy it to `.env.local`.

`vercel.json` gives every pull request a preview deployment against the staging
database, and runs the `/api/cron/model-sync` cron.
