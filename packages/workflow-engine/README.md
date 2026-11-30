# @mediforce/workflow-engine

Runs the workflow loop: execute a step, resolve which transition fires, track
review verdicts, evaluate `when:` expressions, fire triggers.

**The engine is stateless.** It holds no instance state between calls — every
fact it needs arrives as an argument, and every fact it produces goes back to a
repository. That is what makes a run resumable after a process restart and what
lets the same engine drive an HTTP request, a cron tick, and a test.

## What lives here

| Directory | Holds |
|---|---|
| `src/engine/` | `WorkflowEngine` (advance/pause/resume/abort, and `createEvalTrial`/`finishEvalTrial` for single-step eval trials), `StepExecutor`, `transition-resolver.ts`, `complete-human-task.ts`, `completion-schema.ts`, typed errors |
| `src/expressions/` | The `when:` DSL evaluator — `${variables.field} == "value"` |
| `src/review/` | `ReviewTracker` — verdict accumulation against review constraints |
| `src/triggers/` | `ManualTrigger`, `CronTrigger`, `WebhookRouter`, cron schedule utilities |

## Rules

**Graph validation lives in `platform-core`, not here.** `validateStepGraph` and
`validateWorkflowGraphAndReferences` are re-exported from this package so the
public surface is unchanged, but they are defined in `platform-core` so a
workflow can be validated at design time without taking a dependency on the
engine. Do not reintroduce a local copy.

**Transitions fan out; they do not short-circuit.** `resolveTransitions`
evaluates *every* outgoing `when:` and returns all that match — two matching
transitions mean two branches, not a priority contest. `when: 'else'` fires only
when nothing else matched. Writing overlapping conditions and expecting the
first to win produces a silent extra branch.

**No matching transition is an error**, never a quiet halt —
`NoMatchingTransitionError`. A workflow that can reach a state with nowhere to
go is a bug in the definition, and the engine's job is to say so loudly.

**Errors are typed and meaningful.** `StepFailureError`, `RoutingError`,
`InvalidTransitionError`, `MaxIterationsExceededError` — route on the type.
`MaxIterationsExceededError` in particular is the loop guard; raising the cap to
make a workflow pass is treating the symptom.

**The completion schema describes; the engine enforces.**
`buildCompletionPayloadSchema(task)` (`src/engine/completion-schema.ts`) is the
payload one task accepts: the `resolveTaskKind` variant of the core
`CompleteHumanTaskPayloadSchema`, narrowed to its verdicts, comment rules,
required params, option range and upload limits. `shapeCompletion` keeps its
own validation; the default verdicts and the empty-L3-review rule are shared
from `complete-human-task.ts`. Where the UI asks for more than the engine
checks (a required param, an option picked to approve a selection), the schema
follows the UI, so anything valid against it is a payload the engine accepts.
`completion-schema.test.ts` runs every case through both and names each
UI-only rejection. A new task kind or validation rule changes both files.

**An eval trial runs one step and stops** ([ADR-0023](../../docs/adr/0023-step-evaluation.md)
D4). `createEvalTrial` creates a run — under the id the Eval Run claimed the
trial with — already `running` at the target step with seeded variables, so the
auto-runner executes it like any other;
`finishEvalTrial` ends it after that step. An Agent's trial
([ADR-0029](../../docs/adr/0029-agent-evaluation.md)) passes its single-step
Definition instead of a stored one, and a Step's trial run with a Variant
([ADR-0024](../../docs/adr/0024-optimisation.md) D3) passes its patched one; the
run carries it as `evalDefinition`, and `loadDefinitionUnified` reads it from
there. Carrying one does not make a trial an Agent's —
`agentOfEvalDefinition` says whose it is. The agent step executor calls it for
any run carrying `evalRunId` instead of routing — nothing downstream of the
evaluated step ever runs.

## Testing

`src/**/__tests__/` runs the engine against `platform-core`'s in-memory
repositories — no database, no containers, so the full transition matrix is
cheap to exercise. Approach and conventions:
[`docs/testing/engine-testing.md`](../../docs/testing/engine-testing.md).
