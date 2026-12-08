---
status: living
audience: engineers
last_reviewed: 2026-08-18
---

# Architectural Decision Records

Short documents capturing significant architectural decisions, the rejected
alternatives, and the rationale.

**How to read these.** ADRs are inputs to your judgement, not scripture. We
wrote them; we can be wrong; the codebase moves and so does the team's
understanding. When a prior ADR's constraint would force a worse design, the
right move is to question it — supersede in part, supersede in full, or
amend in place if still `Accepted`. Defer to a past ADR only after you've
checked it still makes sense given what you know today.

**Default to standard solutions.** Most problems we hit at the API,
persistence, and HTTP-error layers are well-trodden — outbox patterns,
repository decorators, RFC-aligned error envelopes, transactional audit
trails. Reach for the boring industry answer before inventing a Mediforce-
specific one. Custom is justified only when the standard answer demonstrably
doesn't fit the constraint.

## Process

1. Propose an ADR as a PR (status: `Proposed`). Discussion happens in PR review.
2. Merge once the team agrees (status: `Accepted`). The ADR becomes the source
   of truth.
3. To change a decision, open a new ADR that **supersedes** the old one. The
   old one stays in place with status `Superseded by NNNN` — full audit trail.
4. Implementation lives in separate PRs that reference the ADR.

## Format

Every ADR is short and focused on the decision itself. Implementation detail
goes into a separate `PLAN-NNNN.md` companion file when it would otherwise
crowd the ADR. A plan lives next to its ADR while the work is in flight and
moves to [`../archive/`](../archive/) once it has been executed — a finished
plan is a record of how something was built, not instructions for building it.
Operator runbooks (`RUNBOOK-NNNN-*.md`) follow the same rule. Every plan and
runbook written so far has been executed, so they all sit in `archive/` today.

See [grill-with-docs/ADR-FORMAT.md](../../skills/grill-with-docs/ADR-FORMAT.md)
for the template.

Domain language used in ADRs is defined in [`../../CONTEXT.md`](../../CONTEXT.md).

## Numbering

Sequential, zero-padded to four digits (`0001`, `0002`, …). Never reuse a number.

## Status values

- `Proposed` — under discussion in a PR
- `Accepted` — merged; amendments allowed as implementation surfaces
  things the original decision didn't anticipate. Each amendment is a
  normal PR-reviewed change, no extra ceremony
- `Finalized` — implementation done; locked. Changes from here happen
  via supersession only
- `Superseded by NNNN` — fully replaced by a later ADR
- `Partially superseded by NNNN` — specific sections replaced; the rest
  is still binding. Predecessor stays unedited; only its status field
  changes. The successor names which sections it supersedes
- `Deprecated` — no longer applies, kept for history

When promoting `Accepted → Finalized`, do it in whatever PR wraps the
implementation. An optional `## Implementation notes (frozen YYYY-MM-DD)`
appendix can capture what actually shipped vs the original decision body.

## Index

| # | Decision | Status |
| --- | --- | --- |
| [0001](./0001-firestore-to-postgres.md) | Move primary datastore from Firestore to self-hosted Postgres (+ [PLAN](../archive/PLAN-0001.md)) | Accepted |
| [0002](./0002-firebase-auth-to-nextauth.md) | Move authentication from Firebase Auth to NextAuth (Auth.js v5) (+ [PLAN](../archive/PLAN-0002.md), [RUNBOOK](../archive/RUNBOOK-0002-staging-cutover.md)) | Partially superseded by [0019](./0019-workspace-scoped-roles.md) (§5, global `user_roles`) and [0036](./0036-deployment-admin.md) (§2, §8 `deployment_admin` column) |
| [0003](./0003-remove-firebase-storage.md) | Remove Firebase Storage: delete uploaded-skills, task attachments to a BlobStore (+ [PLAN](../archive/PLAN-0003.md)) | Proposed |
| [0004](./0004-scoped-data-access-authorization.md) | Authorization enforcement moves to a scoped data-access layer (§4 role-enforcement deferral taken up by [0019](./0019-workspace-scoped-roles.md)) | Finalized |
| [0005](./0005-headless-platform-api-ui-separation.md) | Headless platform: API/UI separation | Accepted |
| [0006](./0006-client-side-server-state.md) | Client-side server-state management | Accepted |
| [0007](./0007-llm-evaluation-observability.md) | LLM evaluation & observability: layered model, hybrid system of record | Partially superseded by [0023](./0023-step-evaluation.md) (§ Deferred) |
| [0008](./0008-step-executor-model.md) | Step Executor Model — separating agent from script execution | Accepted |
| [0009](./0009-workflow-import-scope-boundary.md) | Workflow git import is a one-time copy from public GitHub only | Accepted |
| [0010](./0010-durable-step-timeout-recovery.md) | Durable step timeout & stranded-run recovery | Accepted |
| [0011](./0011-triggers-detached-unified-resource.md) | Triggers are detached resources in a unified table; the Workflow Definition is trigger-free | Accepted |
| [0012](./0012-unified-trigger-input-contract.md) | Trigger Input is a workflow's total input contract; every trigger validates against it | Accepted |
| [0013](./0013-workflow-packages-outside-platform-repo.md) | Workflow packages live outside the platform repo | Accepted |
| [0014](./0014-control-mode-ui-concept.md) | Control mode is a UI concept | Accepted |
| [0015](./0015-output-files-on-run-branch.md) | Output Files live on the run branch of the git workspace | Partially superseded by [0030](./0030-agent-step-output-contract.md) (copy step, internal-file exclusion list) |
| [0016](./0016-unified-canvas-first-workflow-designer.md) | Unified canvas-first workflow designer (+ [PLAN](../archive/PLAN-0016.md)) | Proposed |
| [0017](./0017-retire-llm-maintained-wiki.md) | Retire the LLM-maintained wiki; docs live next to what they describe (+ [PLAN](../archive/PLAN-0017.md), executed) | Accepted |
| [0018](./0018-fan-out-is-child-workflows.md) | Fan-out over sub-graphs is child workflows; the engine stays linear | Accepted |
| [0019](./0019-workspace-scoped-roles.md) | Process roles are workspace-scoped (partially supersedes [0002](./0002-firebase-auth-to-nextauth.md) §5) | Accepted |
| [0020](./0020-built-in-roles-and-default-workflow-access.md) | Built-in roles carry their privilege as a default, not as an override (extends [0019](./0019-workspace-scoped-roles.md)) | Accepted |
| [0021](./0021-workspace-join-links.md) | A join link authorizes membership; the mailbox still authorizes the session (amends [0002](./0002-firebase-auth-to-nextauth.md) §4a) | Accepted |
| [0022](./0022-image-catalog.md) | The Image Catalog is an image the platform offers, keyed on its source | Partially superseded by [0026](./0026-mcp-servers-live-in-the-catalog.md) (§3–§4, Tool Catalog write gate) and [0036](./0036-deployment-admin.md) (Infrastructure / `system rmi` gate) |
| [0023](./0023-step-evaluation.md) | Step Evaluation: Evaluators, single-step Eval Runs, Step Qualification (partially supersedes [0007](./0007-llm-evaluation-observability.md) § Deferred; optimisation in [0024](./0024-optimisation.md)) | Partially superseded by [0029](./0029-agent-evaluation.md) (D2: an Agent can own an Evaluation) |
| [0024](./0024-optimisation.md) | Optimisation: a Variant is a patch run as its own Eval Run, a Comparison reads it against a baseline case by case, and reviewed runs become Eval Cases in bulk for the assistant to learn from on dev cases only (amends [0023](./0023-step-evaluation.md) D5, D10) | Accepted |
| [0025](./0025-skill-catalog.md) | A Skill is a Namespace resource an Agent owns (private or public), offered to Claude Code through the plugin folder; not something a Workflow carries | Partially superseded by [0027](./0027-step-adds-catalog-skills.md) (§4 last paragraph, §7 Fingerprint sentence), [0028](./0028-retire-file-skills.md) (§5 Step skill sentence, §6 merge paragraph) and [0034](./0034-cross-workspace-resource-sharing.md) (§3 `private` reachability row) |
| [0026](./0026-mcp-servers-live-in-the-catalog.md) | Every MCP server (stdio and HTTP) lives in the workspace catalog any member manages; an agent binding only references one (partially supersedes [0022](./0022-image-catalog.md) §3–§4) | Accepted |
| [0027](./0027-step-adds-catalog-skills.md) | A Workflow Step may add catalog Skills on top of its Agent's, offered not imposed (partially supersedes [0025](./0025-skill-catalog.md) §4, §7) | Partially superseded by [0028](./0028-retire-file-skills.md) (decision 6, first Consequence) and [0034](./0034-cross-workspace-resource-sharing.md) (decision 4 reachability rule) |
| [0028](./0028-retire-file-skills.md) | Skills come from the catalog only; a Skill in git is imported (`skill import`, workflow import), and `skill` / `skillsDir` / `externalSkillsRepo` are retired (partially supersedes [0027](./0027-step-adds-catalog-skills.md), [0025](./0025-skill-catalog.md) §5–§6) | Accepted |
| [0029](./0029-agent-evaluation.md) | An Agent can own an Evaluation; Agents are versioned, and an Agent's Eval Run assesses one Agent version, each trial a single-step run carrying its own Definition (partially supersedes [0023](./0023-step-evaluation.md) D2) | Partially superseded by [0031](./0031-agent-cases-from-workflow-runs.md) (D5) |
| [0030](./0030-agent-step-output-contract.md) | An agent step writes `result.json` and its Output Files into one folder (`.mediforce/output/<stepId>/`, mounted as `/output`); no closing message, file list from git (partially supersedes [0015](./0015-output-files-on-run-branch.md)) | Accepted |
| [0031](./0031-agent-cases-from-workflow-runs.md) | An Agent's Eval Case can start from a run of a Workflow that uses it, grouped by whether the step alters the Agent; an output under another output schema is not used (partially supersedes [0029](./0029-agent-evaluation.md) D5) | Accepted |
| [0032](./0032-personal-access-tokens.md) | A personal access token is its user: same caller as a session, every role gate applies, optionally narrowed to one workspace; `PLATFORM_API_KEY` stays the system actor (amends [0002](./0002-firebase-auth-to-nextauth.md) §6) | Accepted |
| [0033](./0033-outbound-event-webhooks.md) | Outbound event webhooks: thin signed events (ids and links only) from a per-workspace outbox, written by wrapping the run and task repositories, sent right after the run's status change (or the task event, when none follows) and retried by the heartbeat | Accepted |
| [0034](./0034-cross-workspace-resource-sharing.md) | A private Skill or Agent can be explicitly shared with specific other Namespaces, independent of `public`/`private` visibility (partially supersedes [0025](./0025-skill-catalog.md) §3, [0027](./0027-step-adds-catalog-skills.md) D4) | Proposed |
| [0035](./0035-deleted-workspace-is-a-tombstone.md) | A deleted workspace is a tombstone: its audit trail, runs and logs are kept, its handle is never re-issued, its in-flight work is stopped, and only the system actor reads it (amends [0032](./0032-personal-access-tokens.md) §4, [0034](./0034-cross-workspace-resource-sharing.md) storage) | Accepted |
| [0036](./0036-deployment-admin.md) | A per-user `deployment_admin` flag, granted only by the system API key, gates what every workspace shares — the Docker daemon and the email status (partially supersedes [0002](./0002-firebase-auth-to-nextauth.md) §2, §8 and [0022](./0022-image-catalog.md) Infrastructure gate) | Accepted |
