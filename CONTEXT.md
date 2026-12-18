---
status: living
audience: everyone
last_reviewed: 2026-12-03
---

# Mediforce

Mediforce is a single-tenant, on-prem-capable workflow + agent orchestration platform for pharma. This is its glossary — canonical names only, no mechanics.

## Language

### Deployment + workflow

**Deployment**:
One running Mediforce installation with its own database, Users and Workspaces. Production, staging and customer instances are peers, not tiers: a Workflow is registered into each, never "promoted".
_Avoid_: "environment" for a slice of one Deployment; "the instance" when several are in play.

**Workspace**:
An isolated scope of work in a Deployment, owning its workflows, runs, agents, skills, secrets and catalogs; `personal` (one per User) or `organization` (shared). Deleting one keeps its audit trail and run history, and its handle is never re-issued.
_Avoid_: Namespace (code/CLI name), Tenant (= the whole Deployment).

**Workflow**:
A named, reusable process, unique by name in its Workspace, owning its Definitions, default version, visibility and Workflow Access.
_Avoid_: "Workflow" for one version (= Workflow Definition) or one execution (= Workflow Run).

**Workflow Definition**:
An immutable, numbered version of a Workflow's spec — steps, transitions, roles, env — that Runs start from. Declares no Triggers.
_Avoid_: Process Definition (legacy).

**Workflow Run**:
One execution of one Workflow Definition version.
_Avoid_: "Workflow Instance", "Process Instance" (legacy).

**Dry Run**:
A Workflow Run with every `agent` and `script` step mocked: it answers *"is the workflow structured as intended?"*, never *"does the agent do what I want?"*.
_Avoid_: the register dry-run flag (schema validation, runs nothing), "test run".

**Workflow readiness check** *(pre-run, static)*:
Checking that a Definition's dependencies — images, secrets, models, credits — are present, without executing anything.
_Avoid_: "validation" (= schema-shape checking, an earlier gate).

**Trigger**:
What starts a Workflow's Runs — `manual`, `webhook` or `cron` — a mutable resource on the Workflow, independent of its immutable Definitions.

**Trigger Input** *(contract)*:
The strict contract of typed fields every firing is validated against, whichever Trigger fired.
_Avoid_: treating it as webhook-only or manual-only.

**Trigger Payload** *(runtime, on a Run)*:
The validated input a firing hands the Run, conforming to Trigger Input.

**Trigger Context** *(runtime, on a Run)*:
A firing's trigger-specific transport metadata; a Step reading it couples to one Trigger kind.
_Avoid_: routing declared workflow input through it.

**Workflow Step** *(config)*:
A node in a Definition's graph with one executor: `human`, `agent`, `script`, `cowork` or `action`.
_Avoid_: "Step" alone when config vs runtime attempt is ambiguous.

**Step Execution** *(runtime)*:
One attempt to execute one Workflow Step in a Run.

### What a step produces

**Output**:
The structured result of one Step Execution, shaped by its executor.

**Variables**:
The accumulated Outputs of a Run's completed steps — the state later steps and transitions read.

**Artifact**:
The deliverable a human and an agent build together in a Cowork Session, promoted to Output when the step completes.

**Output Files**:
The files a Step Execution leaves beside its Output, preserved per Run and downloadable.
_Avoid_: Artifact (a Cowork Session's deliverable), "deliverable".

### Agent + human work

**Agent Run**:
One autonomous (L0–L4) attempt by an Agent to produce an `agent` step's Output; immutable once created.
_Note_: autonomy levels are agent-only; script steps have none.

**Cowork Session**:
A real-time, human-in-the-loop `chat` or `voice-realtime` session attached to a `cowork` Step Execution.
_Avoid_: "Cowork" alone (say Cowork Session or Cowork Step).

**Human Task**:
A claimable work item for a human role in a Run, from a `human` step or an L3 agent review.

**Handoff**:
A structured escalation from an Agent Run to a human, carrying agent context, a question and a resolution.

### Plugin / Skill / MCP

**Plugin** *(runtime strategy)*:
A pluggable Step executor — LLM-driven for agent steps, deterministic for script steps.
_Avoid_: conflating with Skill — Plugin is runtime, Skill is data.

**Skill**:
A Workspace-owned folder of text (`SKILL.md` plus references) offered to an agent through an Agent or a Step; never imposed. `private` (its Workspace plus any it is **Share**d with) or `public`.
_Avoid_: "catalog skill" (there is no other kind).

**Share** *(resource grant — ADR-0034)*:
An explicit, revocable grant letting one other Workspace reach a `private` Skill or Agent, independent of `public`/`private`; only the owner grants or revokes.
_Avoid_: confusing with `public` (every Workspace) or Workflow access roles (ADR-0019, inside one Workspace).

**Retired file skill**:
A skill folder a Step once named by path; such a Step does not run until re-saved with Skills.
_Avoid_: "step skill" for a Skill a Step adds — that is a Skill.

**Agent**:
A reusable, mutable agent configuration — prompt, model, image, output schema, Skills, MCP bindings — that many Steps can reference.
_Avoid_: Agent Definition (legacy code name for the Agent, not a version).

**Agent version**:
An immutable, hashed snapshot of an Agent's behaviour-shaping configuration; a rename is not a new version.
_Avoid_: "agent revision".

**Agent Assistant**:
The AI agent on the Agents page that proposes how to find, extend or design an Agent; the person accepts each proposal.
_Avoid_: confusing with the Evaluation Assistant or the workflow editor's assistant — one assistant per subject.

**Tool Catalog Entry**:
A Workspace's curated MCP server definition that Agents bind to, narrowed per Step; a binding never spells out its own command or URL.

**Image Catalog**:
A Workspace's curated shelf of container images for Steps; cataloguing makes an image selectable, never required.

### Identity / auth

**User**:
A human or service account authenticated to a Deployment.

**Personal Access Token**:
A secret letting a machine call the API as one User, with exactly that User's Membership and Roles.
_Avoid_: "API key" — the deployment-wide key that acts as the system and bypasses Roles.

**Webhook Subscription**:
A Workspace's URL that receives a signed POST on chosen task and run events; each event sent is a **Webhook Delivery**.
_Avoid_: "webhook" alone — a **webhook trigger** is inbound and starts a Run.

**Membership**:
The governance seat — `owner`, `admin` or `member` — a User holds in one Workspace.

**Deployment admin**:
A User who may act on what every Workspace shares — the Docker daemon, the email status; granted only with the deployment-wide API key.
_Avoid_: "platform admin", "admin" alone — owning or administering a Workspace, even every one, does not make a User a deployment admin.

**Join Link**:
A shared, expiring secret that lets whoever holds it join an organization Workspace as a plain `member`.
_Avoid_: "invite link" — an **Invite** names one known address; a Join Link names nobody.

**Roles**:
Free-form workflow functions (`reviewer`, `PI`) a User holds in one Workspace, optionally narrowed to one Workflow; they gate Steps and Workflow Access.
_Avoid_: "role" alone — Membership administers a Workspace, Roles describe workflow function; say which.

**Built-in Roles**:
`editor`, `executor`, `reviewer`, `workflow-manager` — ordinary Roles written in by default; `workflow-manager` is the union of the other three.
_Avoid_: "reserved", "protected" — a built-in Role holds a privilege only where a list names it.

**Workflow Access**:
Which Roles may `run` a Workflow and which may `edit` it, stored beside the Workflow, never in a Definition.
_Avoid_: confusing with `visibility` (cross-Workspace read) or the Definition's `roles` field (declares names, grants nothing).

**Caller Identity**:
The authorization subject of one request — a User with memberships, or a system actor.

### Evaluation

**Trace**:
The external telemetry span tree of one Agent Run — not a platform entity.

**Score**:
One external quality judgment — deterministic, LLM-as-judge or human — on an Agent Run, or on a Workflow Run in production.
_Avoid_: confidence (the agent's self-assessment); "evaluation" for one judgment.

**Agent Trajectory**:
The platform-owned record of an Agent Run's tool calls and their results.
_Avoid_: Trace (external, optional), "transcript", "log".

**Evaluation**:
Measuring whether one subject — an agent Step or an Agent — in one configuration is trustworthy for its context of use.
_Avoid_: "validation" — in pharma that is Computer System Validation of the platform; here it names schema checking.

**Evaluation Assistant**:
The AI agent that works with a user across a subject's whole Evaluation.
_Avoid_: "validation / fix / plan assistant" (it is one).

**Evaluation Brief**:
A subject's short, versioned statement of what it is for and which failures matter most.
_Avoid_: "priorities", "instructions".

**Evaluator**:
A plain-language rule a subject's output must satisfy, backed by an executable check that produces Scores.
_Avoid_: "validation rule", "assertion", "metric", "grader".

**Eval Case**:
One input fixture for a subject, optionally with an **Expected output** to match (*positive*) or avoid (*negative*), compared exactly or by meaning.
_Avoid_: "test case", "sample", "golden"; "label" or "ground truth" for the Expected output.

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
A person's signed confirm-or-overwrite of an Eval Run's verdict for one Step Fingerprint; stale once the Fingerprint changes.
_Avoid_: "validated", "certified", "approved step".

**Verified** *(Definition version)*:
A Definition version whose every agent Step passed validation — read, never signed.
_Avoid_: "validated version", "qualified version" (only a Step is qualified).

**Eval Run**:
One execution of an Eval Dataset against a Step Fingerprint or an Agent version, producing Scores judged against Acceptance Criteria.
_Avoid_: "Experiment".

**Optimisation**:
Finding a better configuration of a subject by comparing Variants on its Eval Cases.
_Avoid_: "tuning", "fine-tuning" (no weights change).

**Variant**:
A patch over a subject — another model or prompt — run without minting a new version; the empty patch is the **baseline**.
_Avoid_: "challenger", "candidate", "config".

**Comparison**:
A baseline Eval Run and Variant Eval Runs on the same cases, reported case by case.
_Avoid_: "Experiment", "A/B test".

### Audit / observability

**Audit Event**:
The immutable, human-readable record of who did what and why — the compliance backbone (21 CFR Part 11).

**Agent Event**:
Internal operational telemetry emitted during an Agent Run.

## Relationships

- A **Step Execution** has 0..1 **Agent Run**, 0..1 **Cowork Session**, 0..N **Human Tasks** and 0..N **Output Files**.
- An **Agent Run** may produce 0..N **Handoffs**.
- An agent **Step** or an **Agent** owns its own **Evaluators**, **Eval Datasets** and 0..1 **Evaluation Brief**, never shared in ownership with another subject — though a Step that changes its Agent may prepare an Eval Run that reads, without owning, the Agent's (ADR-0029 D10).
- A **Step Qualification** cites one **Eval Run**, one **Step Fingerprint** and the **Evaluator** versions that judged it.
- Assistants propose; a human accepts, confirms every **Eval Run**, makes every **Judge review** and signs every **Step Qualification**.

## Flagged ambiguities

- **"Is my workflow working?"** names four checks: schema validation (legal?), readiness (dependencies present?), Dry Run (graph runs?), Run (work good?). Only the Run answers the last.
- **Generated Files vs Output Files**: Generated Files are git paths a Step changed; Output Files are preserved deliverables. Neither is an Artifact.
- **L0 vs L2 with a null result**: L0 (Silent Observer) attempts no decision; L2 (Informed Agent) decided below the confidence threshold. Same shape, different meaning.
