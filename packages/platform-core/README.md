# @mediforce/platform-core

The vocabulary every other package speaks. Zod schemas, repository and service
interfaces, and in-memory test doubles — no implementations, no I/O.

This package sits at the bottom of the dependency graph and has **zero
`@mediforce/*` dependencies**. Everything else depends on it, which is what
makes it the place a shared type belongs and a bad place for anything else.

## What lives here

| Directory | Holds |
|---|---|
| `src/schemas/` | Domain schemas — `WorkflowDefinition`, `ProcessInstance`, `StepExecution`, `HumanTask`, `AgentRun` and its Agent Trajectory, `Score`, the Evaluation domain (Briefs, Evaluators, Eval Cases, Datasets, MCP eval policies, Acceptance Criteria, Eval Runs, Step Qualifications — owned by a Step or an Agent, [ADR-0029](../../docs/adr/0029-agent-evaluation.md)), Agent versions, triggers, actions, MCP bindings, the Skill and its `SKILL.md` frontmatter rules ([ADR-0025](../../docs/adr/0025-skill-catalog.md)), the cross-Namespace Resource Share a private Skill or Agent can grant ([ADR-0032](../../docs/adr/0032-cross-workspace-resource-sharing.md)), and the built-in roles whose verbs the default workflow access and step `allowedRoles` derive from ([ADR-0020](../../docs/adr/0020-built-in-roles-and-default-workflow-access.md)) |
| `src/interfaces/` | Repository and service contracts the infra layer implements |
| `src/repositories/` | Repository-side shared types |
| `src/parser/` | YAML process-definition parsing |
| `src/mcp/` | MCP server resolution and tool-catalog validation |
| `src/validation/` | Cross-field workflow validation, graph and reference checks |
| `src/collaboration/` | Handoff registry |
| `src/evaluation/` | Pure Evaluation rules — the Evaluator trust gate (ADR-0023 D9: a  check counts once its source is approved), the MCP eval policy as step restrictions and the merging of MCP recordings for a replay (D6), Acceptance Criteria verdicts (D10), confidence calibration with its routing recommendation, and drift detection over production Scores |
| `src/testing/` | In-memory repositories and `build*` factories |

Three entry points: `.` for the domain surface, `./testing` for the doubles and
factories, `./workflow-examples` for the bundled tutorial definitions.

## Rules

**Nothing in here reaches the network or a database.** A schema, an interface,
and a pure function are the only shapes that belong. The moment this package
imports a driver, every consumer inherits it — including the CLI and the tests
that exist specifically to avoid one.

**`WorkflowDefinition` is the schema authority.** It is a discriminated union
over step variants (agent, review, cowork, script, action, terminal). Adding a
step kind means changing it here first; there is no second definition to keep
in sync.

**Schemas are the type source.** Infer with `z.infer`, never hand-write a
parallel `interface`, and never widen to `any` to make a consumer compile.

## Testing

`@mediforce/platform-core/testing` exports in-memory repositories and entity
factories so a test can build a realistic `ProcessInstance` or `HumanTask`
without a database. Prefer these over ad-hoc object literals — they track schema
changes, hand-written fixtures do not.
