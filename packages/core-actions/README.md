# @mediforce/core-actions

Handlers for `executor: 'action'` steps — the deterministic built-ins a workflow
gets without a container, an image, or an LLM: `http`, `reshape`, `email`,
`spawn`, `wait`, `collect`, `run-workflow`. What each kind does, its config
schema, handler nuances and the interpolation roots it sees are in
[`docs/reference/workflow-capabilities.md`](../../docs/reference/workflow-capabilities.md#actions--built-in-side-effects-this-is-where-fan-out-lives).

## Why these are not scripts

An action step needs no Docker image and no build. A workflow that only has to
call an API and reshape the response runs with nothing installed, which keeps
the cheap cases cheap — spinning up a container to make one HTTP request is
overhead a workflow author should not have to pay.

## Rules

**Handlers are pure functions.** They cannot pause or resume a run on
their own; lifecycle transitions belong to the auto-runner. A handler that needs
one returns a sentinel (see `wait` below).

**Secret references are validated before the run starts.**
`validateActionSecrets` walks every action config, extracts each
`${secrets.NAME}`, and reports the missing ones with the steps that need them —
a validation error with a list, rather than one `undefined` halfway through a run.

**Register in one place.** `ActionRegistry` is populated in
`packages/platform-api/src/services/platform-services.ts`. `email` registers only
when an email sender is configured — an unconfigured action is not offered
rather than failing at run time.

## How `wait` and `run-workflow` park a run

Fan-out is one child *workflow* per item, not one step repeated N times
([ADR-0018](../../docs/adr/0018-fan-out-is-child-workflows.md)).

`wait` returns a `__wait` sentinel and the auto-runner intercepts it. Resuming
is a separate `resumeWait` handler, not part of the auto-runner loop, because
that loop rejects non-running instances. It is event-driven: when a run stops
being driven (auto-runner, task, cowork session, cancel, or the heartbeat
failing it as orphaned), `settleRunWaits` re-checks the wait of its parent and
of the run itself; the cron heartbeat sweeps the same handler for plain
timers and missed events. Callers race, so `resumeWait` takes the run with a
guarded write (`updateIfPaused`) and exactly one resumes it.

`run-workflow` runs the `spawn` handler for one target and returns the same
sentinel with `child.instanceId` on it. Its step execution stays `paused` until
the auto-runner, picking the resumed run back up, closes it with the output —
which is what makes a loop returning to the step dispatch a new child rather
than reuse the last one's result.

A child never writes into its parent: `variables.*` never reflects child state.
A `condition` reads children only through the reserved `children` root, which
`resumeWait` fills by querying `parentInstanceId` on each check; `collect` reads
them on demand after the join.
