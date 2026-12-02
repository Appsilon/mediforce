---
status: living
audience: everyone
last_reviewed: 2026-12-02
---

# Mediforce

Mediforce is a single-tenant, on-prem-capable workflow + agent orchestration platform for pharma. This document is the glossary — canonical names for the concepts. **Not a spec, not implementation guide**: mechanics live in the docs routed from [`docs/README.md`](docs/README.md) and in the ADRs linked below.

## Language

### Deployment shape

**Deployment**:
One running Mediforce installation with its own database, Users and Namespaces. Production, staging and each customer instance are peer Deployments, not tiers: a Workflow is registered into each, never "promoted".
_Avoid_: "environment" for a slice of one Deployment; "the instance" when several are in play.

**Namespace** *(domain term; Workspace in UI/storage — [ADR-0001](docs/adr/0001-firestore-to-postgres.md))*:
An isolated scope of work inside a Deployment, owning its workflows, runs, agents, skills, secrets and catalogs; `personal` (one per User) or `organization` (shared).
_Avoid_: Workspace (UI term in transition), Tenant (= the whole Deployment).

**Handle**:
The URL-safe identifier of a Namespace, unique within a Deployment.

### Workflow domain

**Workflow**:
A named, reusable process identified by `(namespace, name)`, owning its Definitions, default version, visibility and Workflow Access.
_Avoid_: "Workflow" for one version (= Workflow Definition) or one execution (= Workflow Run).

**Workflow Definition**:
One immutable, numbered version of a Workflow's spec — steps, transitions, roles, env — that Runs are instantiated from. Declares no Triggers ([ADR-0011](docs/adr/0011-triggers-detached-unified-resource.md)).
_Avoid_: Process Definition (legacy), conflating with the parent Workflow.

**Workflow Run**:
One execution of one Workflow Definition version.
_Avoid_: "Workflow Instance", "Process Instance" (legacy), "Workflow" alone.

**Dry Run**:
A Workflow Run with every `agent` and `script` step mocked: it answers *"is the workflow structured as I intended?"*, never *"does the agent do what I want?"*.
_Avoid_: `workflow register --dry-run` (schema validation, runs nothing), "test run".

**Workflow readiness check** *(pre-run, static)*:
The check that a Definition's dependencies — images, Secrets, models, credits — are present, made without executing anything.
_Avoid_: "validation" (= schema-shape checking, an earlier gate).

**Trigger** *([ADR-0011](docs/adr/0011-triggers-detached-unified-resource.md))*:
What starts a Workflow's Runs — `manual`, `webhook` or `cron` — as a mutable resource attached to the Workflow, independent of its immutable Definitions.
_Avoid_: treating it as part of the Definition; conflating it with the Trigger Payload.

**Trigger Input** *(contract — [ADR-0012](docs/adr/0012-unified-trigger-input-contract.md))*:
The strict, trigger-agnostic contract of typed fields every firing is validated against, whichever Trigger fired.
_Avoid_: treating `triggerInput` as webhook-only or manual-only; carrying declared input in Trigger Context.

**Trigger Payload** *(runtime, on a Run)*:
The validated input a firing hands the Run, conforming to Trigger Input.
_Avoid_: putting transport metadata on it.

**Trigger Context** *(runtime, on a Run)*:
The trigger-specific transport metadata of a firing; a Step reading it couples to one Trigger kind.
_Avoid_: routing declared workflow input through it.

**Workflow Step** *(config)*:
A node in a Workflow Definition's graph with one executor: `human`, `agent`, `script`, `cowork` or `action`.
_Avoid_: "Step" alone when config vs runtime attempt is ambiguous.

**Step Execution** *(runtime)*:
One attempt to execute one Workflow Step inside a Workflow Run.

### What an agent / human / cowork produces

**Output** (`StepExecution.output`):
The structured result of one Step Execution; its shape depends on the executor.

**Variables**:
The accumulated Outputs of a Run's completed steps — the carry-forward state later steps and transitions read.

**Artifact** (`CoworkSession.artifact`):
The deliverable a human and an agent build together in a Cowork Session, promoted to Output when the step completes.
_Avoid_: conflating with Output, Variables or Output Files.

**Output Files** *([ADR-0030](docs/adr/0030-agent-step-output-contract.md))*:
The files a Step Execution leaves beside its Output, preserved per Run and downloadable.
_Avoid_: Artifact, "deliverable" / `deliverableFile` (removed), Output (= the structured result).

### Agent + human work

**Agent Run**:
One autonomous (L0–L4) attempt by one Agent to produce an `agent` step's Output — a workflow-domain record, immutable once created.
_Note_: autonomy levels are agent-only; script steps have none.

**Cowork Session**:
A real-time, human-in-the-loop `chat` or `voice-realtime` session attached to a `cowork` Step Execution.
_Avoid_: "Cowork" alone (say Cowork Session or Cowork Step).

**Conversation Turn**:
One `human`, `agent` or `tool` message in a Cowork Session.

**Human Task**:
A claimable work item for a human role in a Run, from a `human` step or an L3 agent review.

**Human actions** *(UI label)*:
The inbox of Human Tasks a viewer can act on; each opens the Run's step view. Formerly "New actions".
_Avoid_: "task inbox" / "task detail" for the step view — the step view is the canonical surface for human work.

**Handoff**:
A structured escalation from an Agent Run to a human, carrying agent context, a question and a resolution.
_Avoid_: conflating with Human Task (no agent context).

### Plugin / Skill / MCP

**Plugin** *(runtime strategy)*:
A pluggable Step executor — LLM-driven for agent steps, deterministic for script steps.
_Avoid_: conflating with Skill — Plugin is the runtime; Skill is data.

**Skill** *([ADR-0025](docs/adr/0025-skill-catalog.md))*:
A Namespace-owned folder of text (`SKILL.md` plus references) offered to an agent through an Agent or a Step ([ADR-0027](docs/adr/0027-step-adds-catalog-skills.md)); never imposed.
_Avoid_: conflating with Plugin; "catalog skill" (there is no other kind).

**Retired file skill** *([ADR-0028](docs/adr/0028-retire-file-skills.md))*:
A skill folder a Step once named by path; such a step does not run until re-saved with Skills.
_Avoid_: "step skill" for a Skill a Step adds — that is a Skill.

**Agent**:
A reusable, mutable agent configuration — prompt, model, image, output schema, Skills, MCP bindings — that many Steps can reference.
_Avoid_: Agent Definition (legacy code term for the Agent, not a version).

**Agent version** *([ADR-0029](docs/adr/0029-agent-evaluation.md))*:
One immutable, hashed snapshot of an Agent's behaviour-shaping configuration; a rename is not a new version.
_Avoid_: "agent revision", Step Fingerprint (a Step's identity).

**Agent Assistant**:
The AI agent on the Agents page that proposes how to find, extend or design an Agent; the person accepts each proposal.
_Avoid_: confusing with the Evaluation Assistant or the workflow editor's assistant — one assistant per subject.

**MCP Server**:
An external tool host (stdio or HTTP) an agent reaches over Model Context Protocol — bound to an Agent, only narrowed per Step.

**Tool Catalog Entry** *([ADR-0026](docs/adr/0026-mcp-servers-live-in-the-catalog.md))*:
A Namespace's curated MCP server definition that Agent bindings reference; a binding never spells out its own command or URL.

**Image Catalog** *([ADR-0022](docs/adr/0022-image-catalog.md))*:
A Namespace's curated shelf of container images offered for Steps, sibling of the Tool Catalog; cataloguing makes an image selectable, never required.

**Image Catalog Entry**:
One offered image, keyed by its source — `built`, `referenced` or `carried` — so a rebuild is a new Version of the same entry.
_Note_: a **Discovered Entry** is derived and undescribed; a **Catalogued Entry** has an Intent.

**Version** *(of an Image Catalog Entry)*:
One built artifact of an entry's source — a commit, tag or content hash — with its image tag; derived, never stored.

**Capability** *(of a Version)*:
The runtimes a probe found in the image; **agent-capable** when it can run an agent step, `unknown` when the probe could not run.

**Lineage** / **Base** *(of a Version)*:
Lineage is ancestry computed from shared layers; Base is the nearest ancestor in the same catalog. A **layer summary** is what a Version adds over its Base.
_Avoid_: "the Dockerfile" for a layer summary.

**Intent** *(of an Image Catalog Entry)*:
The one required sentence saying what an image is *for*, not what it contains; labelled **Description** in the UI.

### Identity / auth

**User**:
A human or service account authenticated to a Deployment.

**Session**:
A server-side, immediately revocable record that a User is signed in.
_Avoid_: "JWT" (we chose database sessions).

**Personal Access Token** *([ADR-0032](docs/adr/0032-personal-access-tokens.md))*:
A secret (`mf_pat_…`) letting a machine call the API as one User, with exactly that User's Membership and Roles.
_Avoid_: "API key" — the deployment-wide `PLATFORM_API_KEY`, which acts as the system and bypasses Roles.

**Webhook Subscription** *([ADR-0033](docs/adr/0033-outbound-event-webhooks.md))*:
A Workspace's URL that receives a signed POST on chosen task and run events; each event sent is a **Webhook Delivery**.
_Avoid_: "webhook" alone — a **webhook trigger** is inbound and starts a Run.

**Membership**:
The governance seat — `owner`, `admin` or `member` — a User holds in one Workspace.
_Avoid_: "Role" alone — overloaded with process-domain Roles.

**Output budget**:
A Workspace or member setting (`low | default | high | max`) that scales how many tokens each platform LLM call may write.
_Avoid_: "token limit" — that is what the budget resolves to for one call.

**Default model**:
The registry model a Workspace or member sets for calls nobody saved a model for, and that new agents, steps and judges start on.
_Avoid_: "provider" for the vendor part — nothing routes by vendor.

**Join Link** *([ADR-0021](docs/adr/0021-workspace-join-links.md))*:
A shared, expiring secret that lets whoever holds it join an organization Workspace as a plain `member`.
_Avoid_: "invite link" — an **Invite** names one known address; a Join Link names nobody.

**Roles** *([ADR-0019](docs/adr/0019-workspace-scoped-roles.md))*:
Free-form workflow functions (`reviewer`, `PI`) a User holds in one Workspace, optionally narrowed to one Workflow; they gate Steps and Workflow Access.
_Avoid_: confusing with Membership — see Flagged ambiguities.

**Built-in Roles** *([ADR-0020](docs/adr/0020-built-in-roles-and-default-workflow-access.md))*:
`editor`, `executor`, `reviewer`, `workflow-manager` — ordinary Roles the platform writes in by default; `workflow-manager` is the other three's union.
_Avoid_: "reserved", "protected" — a built-in Role holds a privilege only where a list names it.

**Workflow Access**:
Which Roles may `run` a Workflow and which may `edit` it, stored beside the Workflow, never in a Definition.
_Avoid_: confusing with `visibility` (cross-Workspace read) or the Definition's `roles` field (declares names, grants nothing).

**Caller Identity**:
The authorization subject of one request — a User with memberships, or a system actor.
_Avoid_: conflating with User (the account) or Session (the sign-in record).

**Account linking**:
Attaching a new sign-in provider to the existing User with the same verified email.

**OAuth Provider Config** *(per Namespace)*:
An authorization server's endpoints and credentials (GitHub, Google, custom OIDC).

**Agent OAuth Token** *(per Namespace + Agent + Server)*:
The token one Agent uses for one MCP server; two Agents connect separately, by design.

**Namespace Secret**:
A secret visible to every Workflow in a Namespace, referenced as `{{SECRET:name}}`.

**Workflow Secret**:
A secret scoped to one Workflow's versions; wins over a same-key Namespace Secret.

### Evaluation domain

*(One capability of Mediforce. Authors: [`docs/reference/step-evaluation.md`](docs/reference/step-evaluation.md); engineers: [`docs/reference/platform-api-llm-and-evaluation.md`](docs/reference/platform-api-llm-and-evaluation.md).)*

**Trace** *([ADR-0007](docs/adr/0007-llm-evaluation-observability.md))*:
The external telemetry span tree of one Agent Run — not a platform entity.
_Avoid_: Agent Event (transient emission), Audit Event (compliance ledger).

**Score**:
One external quality judgment — deterministic, LLM-as-judge or human — on an Agent Run, or on a Workflow Run in production.
_Avoid_: `confidence` (the agent's self-assessment); "evaluation" for one judgment.

**Agent Trajectory**:
The platform-owned record of the tool calls an Agent Run made and their results.
_Avoid_: Trace (external, optional), "transcript", "log".

**Evaluation** *([ADR-0023](docs/adr/0023-step-evaluation.md))*:
Measuring whether one subject — an agent Step or an Agent — in one configuration is trustworthy for its context of use.
_Avoid_: "validation" — in pharma that is Computer System Validation of the platform, and here it names schema checking.

**Evaluation Assistant**:
The AI agent that works with a user across a subject's whole Evaluation.
_Avoid_: "validation / fix / plan assistant" (it is one); the workflow editor's assistant.

**Evaluation Brief**:
A subject's short, versioned statement of what it is for and which failures matter most.
_Avoid_: "priorities", "instructions".

**Evaluator**:
One plain-language rule a subject's output must satisfy, backed by an executable check that produces Scores.
_Avoid_: "validation rule", "assertion", "metric", "grader".

**Eval Case**:
One input fixture for a subject, optionally with an Expected output to match (*positive*) or avoid (*negative*).
_Avoid_: "test case", "sample", "golden", "notes".

**Expected output**:
The output an Eval Case expects, compared *exactly* or *by meaning*.
_Avoid_: "label", "ground truth".

**Judge review**:
A person's accept/deny decision on whether one LLM judge verdict counts toward the Acceptance Criteria; it never reverses the verdict.
_Avoid_: "label", "override", "calibration".

**Eval Dataset**:
A versioned set of one subject's Eval Cases.
_Avoid_: "Dataset" alone, "Benchmark".

**Step Fingerprint**:
The identity of everything shaping one agent Step's behaviour, independent of the Definition version.
_Avoid_: "step version", "config hash".

**Acceptance Criteria**:
The pass thresholds an Eval Run is judged against, fixed before it starts.
_Avoid_: "threshold" alone, "target".

**Step Qualification**:
A person's signed confirm-or-overwrite of an Eval Run's verdict for one Step Fingerprint. It qualifies the Step only when it leaves the verdict passed, and goes stale once the Fingerprint changes.
_Avoid_: "validated", "certified", "approved step".

**Verified** *(Definition version)*:
A Definition version whose every agent Step passed validation — read, never signed. Otherwise the version is **failed** (any Step failed), **awaiting approval** (a Step waits for a signature) or **not verified**.
_Avoid_: "validated version", "qualified version" (only a Step is qualified).

**Eval Run**:
One execution of an Eval Dataset against a Step Fingerprint or an Agent version, producing Scores judged against Acceptance Criteria.
_Avoid_: "Experiment".

**Optimisation** *([ADR-0024](docs/adr/0024-optimisation.md))*:
Finding a better configuration of a subject by comparing Variants on its Eval Cases.
_Avoid_: "tuning", "fine-tuning" (no weights change).

**Variant**:
A patch over a subject — another model or prompt — run without minting a new version; the empty patch is the **baseline**.
_Avoid_: "challenger", "candidate", "config".

**Comparison**:
A baseline Eval Run and up to four Variant Eval Runs on the same cases, reported case by case.
_Avoid_: "Experiment", "A/B test".

### Audit / observability

**Audit Event**:
The immutable, human-readable record of who did what and why — the compliance backbone (21 CFR Part 11).

**Agent Event**:
Internal operational telemetry emitted during an Agent Run.
_Avoid_: conflating with Audit Event (user-facing, immutable).

## Relationships

- A **Deployment** contains many **Namespaces**; a **Namespace** owns its **Workflows**, **Runs**, **Agents**, **Skills**, **Secrets** and catalogs.
- A **Workflow** has many **Workflow Definitions**, 0..N **Triggers** and one **Workflow Access**.
- A **Workflow Run** belongs to one **Workflow Definition** version and has many **Step Executions**.
- A **Step Execution** has 0..1 **Agent Run**, 0..1 **Cowork Session**, 0..N **Human Tasks** and 0..N **Output Files**.
- An **Agent Run** may produce 0..N **Handoffs**.
- An **Agent** has 0..N **Skills** and **Agent OAuth Tokens**, and 1..N **Agent versions** once saved.
- An agent **Step** or an **Agent** owns its own **Evaluators**, **Eval Datasets** and 0..1 **Evaluation Brief**, shared with no other subject.
- An **Eval Run** executes one **Eval Dataset** version against one **Step Fingerprint** or **Agent version**.
- A **Step Qualification** cites one **Eval Run**, one **Step Fingerprint** and the **Evaluator** versions that judged it.
- Assistants propose; a human accepts, confirms every **Eval Run**, makes every **Judge review** and signs every **Step Qualification**.

## Example dialogue

> **Dev:** "Can the step read the caller's `orderId` from **Trigger Context**?"
> **Domain expert:** "Declare it in **Trigger Input**; every Trigger then hands it over as **Trigger Payload**. Context is for transport details only."
> **Dev:** "And a **Dry Run** proves the agent step is good enough?"
> **Domain expert:** "No — a Dry Run mocks the agent. That takes an **Eval Run** and a signed **Step Qualification**."

## Flagged ambiguities

- **"Is my workflow working?"** names four checks: schema validation (legal?), readiness (dependencies present?), Dry Run (graph runs?), Run (work good?). Only the Run answers the last.
- **Generated Files vs Output Files**: Generated Files are git paths a Step changed; Output Files are preserved deliverables. Neither is an Artifact.
- **L0 vs L2 with `result: null`**: L0 (Silent Observer) attempts no decision; L2 (Informed Agent) decided below the confidence threshold. Same shape, different meaning.
- **"role"**: Membership (`workspace_members.role`) administers a Workspace; Roles (`user_roles.role`) describe workflow function. Always say which.
