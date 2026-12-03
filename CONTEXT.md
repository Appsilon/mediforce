---
status: living
audience: everyone
last_reviewed: 2026-11-03
---

# Mediforce

Mediforce is a single-tenant, on-prem-capable workflow + agent orchestration
platform for pharma. This document is the glossary — canonical names for the
concepts. **Not a spec, not implementation guide.**

## Language

### Deployment shape

**Deployment**:
A single running Mediforce installation. Typically dedicated to one customer
(single-tenant). Contains many Namespaces.
Each environment — Appsilon's own production instance, staging, and each
per-customer instance — is a **separate Deployment** with its own database,
Users, and Namespaces. They are **peers, not tiers of one installation**: a
Workflow does not "promote" from staging to production, it is registered or
imported into each Deployment independently.
_Avoid_: "environment" as a synonym for a slice of one Deployment (it isn't —
each is a whole Deployment), and "the instance" unqualified when more than one
Deployment is in play.

**Namespace** *(canonical domain term; Workspace is the UI/storage term per ADR-0001)*:
An isolated scope of work inside a Deployment. Owns workflow definitions,
workflow runs, agents, skills, OAuth providers, secrets, tool catalog, image
catalog, cowork sessions. Identified by a URL-safe `handle`. Two types: `personal`
(auto-created per user, linked via `linkedUserId`) and `organization`
(multi-member, shared — e.g. a department inside the customer tenant).
_Avoid_: Workspace (UI term in transition — see note below), Tenant (= the
whole Deployment, not an isolated scope inside it).

**Handle**:
URL-safe identifier for a Namespace (e.g. `acme-onco-trial`). Globally unique
inside a Deployment. Used in URL paths (`/{handle}/…`) and as Namespace's
storage key.

### Workflow domain

**Workflow**:
A named, reusable process. Identified by `(namespace, name)`. Owns many
versioned **Workflow Definitions**, a default-version pointer, visibility,
archive state, and **Workflow Access**. The named thing users create, edit,
share, and run.
_Avoid_: "Workflow" used loosely for one version (= Workflow Definition) or
for one execution (= Workflow Run).

**Workflow Definition**:
One versioned spec of a Workflow — the JSON content with steps, transitions,
declared roles, env, optional git workspace. **Trigger-free** (ADR-0011,
Issue #932): the Definition no longer declares triggers. Versioned (integer),
immutable once created. Belongs to one Namespace. Has
`visibility: public | private` on the parent Workflow — `public` discoverable
read-only across Namespaces, `private` members-only. The runnable artifact:
a Workflow Run is instantiated from one specific Workflow Definition (version).
_Avoid_: Process Definition (legacy schema name, replaced by Workflow
Definition), conflating with the parent Workflow.

**Workflow Run**:
One execution of a Workflow Definition. Tracks current step, status,
accumulated variables, trigger payload and trigger context, total cost,
deleted/archived flags.
_Avoid_: "Workflow Instance" (briefly proposed but inconsistent with the
project's "Run" vocabulary), "Process Instance" (legacy code term),
"Workflow" alone (ambiguous — Definition or Run?).

**Dry Run**:
A Workflow Run executed with `dryRun` set, in which **every** `agent` and
`script` step is swapped for the mock plugin. The graph, transitions, gates,
and human steps execute for real; only the expensive agent/script work is
faked. It answers *"is the workflow structured as I intended?"* — never *"does
the agent do what I want?"*, which only a real Run answers.
_Avoid_: `workflow register --dry-run` (that is **schema validation** of a
definition, not a Run — it executes nothing), and "test run" (unclaimed term;
the canonical name is Dry Run).

**Workflow readiness check** *(pre-run, static)*:
The static check run before a Run starts: missing container image, missing
Secret, low model credits, unknown model — each reported with a fix action.
Distinct from a **Dry Run**: readiness inspects the Definition without
executing anything; a Dry Run executes the graph.
_Avoid_: "validation" (that is schema-shape checking, a third, earlier gate).

**Trigger** *(detached mutable resource — ADR-0011)*:
What causes a Workflow to run, or makes it hand-startable. Three live kinds:
`manual` (a person starts a Run), `webhook` (an inbound HTTP call starts a Run),
`cron` (a schedule starts Runs). `event` is a reserved fourth kind with no
runtime yet. A Trigger is a **first-class mutable** resource keyed by
`(Namespace, Workflow, trigger name)`, stored on the unified `triggers` table
and attached to a Workflow **independently of its immutable Workflow Definition**
— managed like a Secret: added, toggled, retimed, and imported/exported without
registering a new Definition version. The Definition carries no triggers
(Issue #932).
_Avoid_: treating a Trigger as part of the Workflow Definition (it isn't — they
are detached resources), or conflating it with the **Trigger Payload** on a
Workflow Run (the data a firing hands the Run).

**Trigger Input** *(contract; on the Workflow Definition — `triggerInput`)*:
The **total, trigger-agnostic input contract** a Workflow declares — the named,
typed fields a firing must supply, regardless of which Trigger kind fires. Every
firing is validated against it: declared fields are required/typed, undeclared
fields are **rejected** (strict), and an empty/absent contract means the payload
must be **empty**. Opaque un-enumerable input (a proxied third-party JSON body)
is declared as a single field of `object` type. A field's `default` is part of
the contract, not of the manual form: it is filled in for every firing that
omitted the field, on every path, so a `required` field with a `default` is
satisfiable by a payload-less cron row.
_Avoid_: treating `triggerInput` as webhook-body-only or manual-only; using
**Trigger Context** to carry declared input.

**Trigger Payload** *(runtime; on a Workflow Run)*:
The **validated, trigger-agnostic** input a firing hands the Run — the caller's
fields plus the contract's defaults for the ones they omitted. It conforms to
the Workflow's **Trigger Input** contract and is read by Steps as
`${triggerPayload.<field>}` no matter which Trigger fired.
_Avoid_: putting transport metadata (HTTP headers, cron `firedAt`) on it — that
belongs on **Trigger Context**.

**Trigger Context** *(runtime; on a Workflow Run)*:
A reserved, **trigger-specific** escape hatch holding the transport metadata of
a firing (webhook `headers`/`query`/`method`/`path`, cron `firedAt`/`schedule`).
Webhook credential headers — `authorization`, `proxy-authorization`, `cookie`,
and `x-api-key` — are stripped before the remaining headers are persisted.
Steps that read `${triggerContext.*}` knowingly re-couple to a Trigger kind.
_Avoid_: routing declared workflow input through it — declared input is **Trigger
Payload**.

**Workflow Step** *(config; static)*:
A node in a Workflow Definition's graph. Defines `executor: human | agent |
script | cowork | action`, optional autonomy level (agent steps),
allowed roles, verdicts, params.
_Avoid_: "Step" alone (ambiguous — config or runtime instance?).

**Step Execution** *(runtime; one attempt)*:
One attempt to execute one Workflow Step inside a Workflow Run. Captures
input, output, verdict, gate result, iteration number, error. Optionally has
0..1 Agent Run, 0..1 Cowork Session, 0..N Human Tasks attached.

### What an agent / human / cowork produces

**Output** (`StepExecution.output`):
Immediate result of one Step Execution. Polymorphic — shape depends on
executor (form submission, agent envelope, script envelope, gate decision).

**Variables**:
Accumulated outputs across all completed Step Executions of one Workflow Run.
The carry-forward state used to resolve `${steps.stepId.output.key}`
in subsequent steps and transitions.

**Artifact** (`CoworkSession.artifact`):
Structured deliverable that a human and an agent build collaboratively across
the turns of a Cowork Session. **Not** the same as Output or Variables —
finalized artifact is promoted to Output only when the cowork step completes.

**Output Files** (per Step Execution):
Files a Step Execution leaves behind alongside its Output (reports, exports,
generated documents) — preserved per Workflow Run on success and failure
alike, listable and downloadable by Run members (UI + CLI). An agent step
writes them into its output folder, `.mediforce/output/<stepId>/` in the run
worktree (`/output` to the agent), next to the required `result.json` that
holds its Output; the list is read from git, never reported by the agent
(ADR-0030). Code the agent edits elsewhere in the worktree is not an Output
File.
_Avoid_: Artifact (= Cowork Session deliverable), "deliverable"/`deliverableFile`
(removed single-file mechanism, ADR-0030), conflating with Output (= the structured result
in `result.json`; Output Files are its file siblings).

### Agent + human work

**Agent Run**:
The execution of one `agent`-type Step inside a Workflow Run. An autonomous
(L0–L4) attempt by one Agent (the template the Step's `agentId` resolves to)
to produce the Step's Output. Belongs to the workflow domain — not an
agent-side concept. Result: an Agent Output Envelope. Immutable once created.
_Note_: Autonomy levels (L0–L4) are an agent-only concept. Script steps
have no autonomy level — they are deterministic and auto-applied.

**Cowork Session**:
A real-time, human-in-the-loop session attached to a Step Execution where
executor=`cowork`. Modes: `chat` (text via SSE) or `voice-realtime` (OpenAI
Realtime). Has turns and an Artifact.
_Avoid_: "Cowork" as a standalone noun without context (`Cowork Session`,
`Cowork Step` are the precise terms).

**Conversation Turn**:
A single message in a Cowork Session. Three role-discriminated subtypes:
`human`, `agent`, `tool` (MCP tool execution result).

**Human Task**:
Work item assigned to a human role inside a Workflow Run. Created when
`executor=human` or as L3 agent-review. Has soft claim (`assignedUserId: null`
visible to all role-matching users until claimed).

**Human actions** *(UI label)*:
The task inbox page. Opens scoped to the Workspace in the URL, with a
workspace filter that widens it to any set of the Workspaces the viewer belongs
to, or to all of them. Defaults to the Human Tasks the viewer can act on —
assigned to them, or unclaimed on a step whose `allowedRoles` they hold in that
Workspace — with an **All in workspace** toggle for every task in the
selection. Each row links into the Workspace its own Run belongs to, not the
one in the URL. Navigating to a task item deep-links directly to
the owning Workflow Run Step view (not a separate task detail page). Previously
labelled "New actions".
_Avoid_: using "task inbox" or "task detail" for the unified step view — the step
view is the canonical surface for human work, not a standalone task page.

**Handoff**:
Structured escalation from an Agent Run to a human (low confidence, error,
explicit escalation). Distinct from Human Task — Handoff has agent context,
question, resolution. Lifecycle: `created → acknowledged → resolved`.

### Plugin / Skill / MCP

**Plugin** *(runtime strategy)*:
A pluggable Step executor. Agent plugins are LLM-driven; script plugins are
deterministic. Plugins produce an Output; autonomy remains a workflow concern.
_Avoid_: conflating with Skill — Plugin is the runtime; Skill is data.

**Skill** *(Namespace resource — ADR-0025)*:
A named folder of text an agent can load — a `SKILL.md` plus any references,
scripts and templates — owned by one Namespace, identified there by the name in
its `SKILL.md`, and `private` (its Namespace only, plus any Namespace it has
been explicitly **Share**d with — ADR-0034) or `public` like an Agent.
Given to an Agent, or added by one Workflow Step on top of its Agent's
(`step.agent.skills`, ADR-0027). Offered, not imposed: the agent
loads one when its description fits the task.
_Avoid_: Conflating with Plugin — Plugin is the runtime; Skill is data.
"Catalog skill" (there is no other kind of Skill).

**Share** *(resource grant — ADR-0034)*:
An explicit, revocable grant that lets one Namespace reach a `private` Skill or
Agent owned by another, without making it `public` (which reaches every
Namespace). Independent of visibility: granted and revoked on their own, they
do not change when the resource flips `public` ↔ `private`. Owner-Namespace
write required to grant or revoke; the target Namespace has no say, the same
as `public`.
_Avoid_: confusing with `public` visibility — a Share names one Namespace, not
the whole Deployment. Confusing with Workflow access roles (ADR-0019), which
gate `run`/`edit` inside one Namespace a caller is already a member of, not
cross-Namespace reachability.

**Retired file skill**:
A skill folder a Workflow Step used to name by path (`step.agent.skill` +
`skillsDir`, from the workflow's files or its `externalSkillsRepo`), retired by
ADR-0028. A stored step that still names one keeps it as
`step.agent.retiredFileSkill` and does not run until it is re-saved with
Skills. A skill in git becomes a Skill by import (`mediforce skill import`, or
workflow import for the skills a package ships).
_Avoid_: "Step skill" for a Skill a Step adds — that is a Skill.

**Agent Assistant**:
The AI agent on the Agents page that helps a person find, extend or design an
Agent for the Namespace's own catalog: matching an existing one, adding a
catalog Skill to one that is close, drafting a new one, or proposing an
existing MCP server binding (wired onto the Agent only once a Namespace admin
approves it). Every change it suggests is a proposal the person accepts,
through the same create/update their own form makes.
_Avoid_: confusing with the Evaluation Assistant (proposes Evaluators and Eval
Cases) or the workflow editor's assistant (edits the Workflow Definition) —
three assistants, one per subject.

**Agent**:
A reusable, mutable agent configuration: system prompt, foundation model,
image, output schema and MCP server bindings. Workflow Steps reference Agents; one Agent can power many
Steps. Each configuration it is saved or evaluated with is an **Agent version**.
_Avoid_: Agent Definition (legacy code term for the Agent itself, not a version).
_Note_: A Step inherits three things from the Agent it names — `systemPrompt`
reaches the prompt as `agentIdentityPrompt`, `foundationModel` supplies the
run's model whenever the Step leaves `step.agent.model` unset, and
`outputSchema` is the run's output schema whenever the Step leaves
`step.agent.outputSchema` unset. A Step also
gets the Agent's Skills. Everything else the Step sets adds to the Agent:
`step.agent.prompt` follows the system prompt and `step.agent.skills` follow
the Agent's Skills. Only `step.agent.model`, `step.agent.outputSchema` (and `step.plugin`, which
the editor fills in from the Agent's `runtimeId`) replace what the Agent names.
A Step that names no image is given the Agent's `image` (golden when unset)
when its Workflow is saved, and keeps it after (ADR-0029 decision 9).

**Agent version**:
One immutable snapshot of what shapes an Agent's behaviour — runtime, image,
model, system prompt, output schema, MCP bindings, and each Skill it holds by content hash — with the
hash of that snapshot. A new one is recorded when a save or an Eval Run finds
the Agent's configuration changed; a rename is not a new version (ADR-0029).
_Avoid_: "agent revision", "Step Fingerprint" (that is a Step's identity, which
also covers what the Step adds to its Agent).

**MCP Server**:
External tool host (stdio or HTTP) accessible to an agent via Model Context
Protocol. Attached to an Agent via Agent MCP Binding; narrowed
per-step via Step MCP Restriction (subtractive).

**Tool Catalog Entry**:
Workspace-curated MCP server definition — stdio (command, args, env) or HTTP
(url, auth) — that agents reference by `catalogId`. An agent binding cannot
spell out a command or URL of its own, only point at an entry (prevents inline
RCE). Any workspace member manages entries on the MCP page. Namespace-scoped.

**Image Catalog**:
The per-namespace set of Image Catalog Entries — the curated shelf of container
images the platform offers for Steps. Sibling of the Tool Catalog, not nested
inside it: building an image makes it runnable, cataloguing it makes it
selectable ([ADR-0022](docs/adr/0022-image-catalog.md)). Curating an image never
restricts one — a Step may still name any image string.

**Image Catalog Entry**:
One image the platform offers, identified by its **source**: `built`
`(repo, dockerfile)`, `referenced` (an untagged image reference — also where an
uploaded build context or a registry pull lands), or `carried`
`(workflow, dockerfile)` for a Dockerfile a Workflow Definition carries in its
files. Not keyed on the commit, so a rebuild is another **Version** of the same
entry. Every fact on it is derived from the Docker daemon except its **Intent**.
Any Workspace member may create and edit one; deleting one takes its images with
it and needs Workspace admin.
_Note_: A **Discovered Entry** is one the platform derived from an image this
namespace built that nobody has described yet — recomputed on every read, not
stored; describing it registers it at the same id. A **Catalogued Entry** is one
somebody wrote an Intent for.

**Version** *(of an Image Catalog Entry)*:
One built artifact of an entry's source — a commit (`built`), a tag
(`referenced`) or a content hash (`carried`) — with the image tag that names it.
Derived on read from the daemon's build labels, never stored.

**Capability** *(of an Image Catalog Version)*:
The set of `claude`, `opencode`, `bash`, `sh`, `python3`, `Rscript` and `node`
binaries a network-isolated probe found in the image. A Version is
**agent-capable** when it has `bash` and either agent CLI; a probe that could not
run is `unknown`, which stays selectable without a suitability claim. `sh` and
`bash` are separate because a `runtime: bash` step runs as `sh <script>`.

**Lineage** / **Base** *(of an Image Catalog Version)*:
Lineage is image ancestry computed from layer-prefix containment, never parsed
from a `FROM` line, so it holds for images the platform did not build. Base is
the nearest ancestor **in the same namespace's catalog** (`none` for a root);
the catalog groups entries under it. A **layer summary** is the steps a Version
adds over its Base — never "the Dockerfile".

**Intent** *(of an Image Catalog Entry)*:
The single required human sentence: what the image is *for* — "R-based
interactive exploration of ADaM datasets" — not what it contains (contents go
stale on the next pin bump). Empty only on a Discovered Entry. Labelled
**Description** in the Images view.

### Identity / auth

**User**:
A human or service account authenticated to a Deployment.

**Session**:
A server-side record proving a User is currently signed in. Revocable
immediately.
_Avoid_: "JWT" (we explicitly chose database sessions, not JWT).

**Personal Access Token** *(a machine acting as one User)*:
A secret (`mf_pat_…`) a User mints from a signed-in Session so a machine can
call the API as them ([ADR-0032](docs/adr/0032-personal-access-tokens.md)). It
carries exactly that User's **Membership** and **Roles** — every step's
`allowedRoles` applies — optionally narrowed to one Workspace; it adds no
permission of its own. Shown once, stored as a hash, revocable, optionally
expiring. A token cannot mint or revoke tokens.
_Avoid_: "API key" — that is the deployment-wide `PLATFORM_API_KEY`, which acts
as the system and bypasses Roles.

**Webhook Subscription** *(outbound events)*:
A Workspace's URL that receives a signed POST when one of its chosen events
happens — `task.created`, `task.completed`, `run.paused`, `run.completed`,
`run.failed`, `run.cancelled` ([ADR-0033](docs/adr/0033-outbound-event-webhooks.md)).
The payload carries ids and links only; the receiver reads the rest with its
own **Personal Access Token**. Each event to each subscription is a
**Webhook Delivery**, retried for a day before it is `dead`.
_Avoid_: "webhook" alone — a **webhook trigger** is the inbound call that
starts a Run.

**Membership** *(workspace governance level)*:
The kind of seat a User holds inside one Workspace: `owner | admin | member`.
Owners can delete the Workspace and
manage other owners; admins can manage members and workspace settings; members
can use the Workspace.
_Avoid_: "Role" alone — that's overloaded with process-domain roles below.

**Output budget** *(how much an LLM may write per platform call)*:
A step — `low | default | high | max` — for each platform LLM call's max output tokens: half, the call's own default, double it, or the model's full limit. A Workspace sets one (owners and admins); a member may override it, up or down, for the calls they start in that Workspace. A raise stops at the model's own limit, never drops below the call's default, and doesn't apply to a model the registry doesn't know.
_Avoid_: "token limit" for the setting — the limit is what the budget resolves to for one call.

**Default model** *(the model a call nobody saved a model for uses)*:
A concrete registry model a Workspace sets (owners and admins) and a member may override for the calls they start. Assistants, cowork chat and voice synthesis run on it, and new agents, steps and judges start on it; saved ones keep the model they were saved with. Unset, or no longer live in the registry, it falls back to the platform default (the newest Claude Sonnet).
_Avoid_: "provider" for the vendor part — the settings only filter models by vendor; nothing routes by it.

**Join Link** *(a shared entrance to one Workspace)*:
A secret an owner or admin mints from workspace settings and hands to a room —
a workshop, a demo, a pilot cohort — for people whose addresses they do not
have in advance ([ADR-0021](docs/adr/0021-workspace-join-links.md)). Redeeming
one at `/join/<token>` grants the plain `member` **Membership** and nothing
else — never `admin`/`owner`, never a **Role**. It does **not** open a Session:
redemption sends the same activation email an invite does, so a photograph of
the link is not an account. Organizations only; carries an expiry and an
optional use cap; the token is shown once and only its hash is stored.
_Avoid_: "invite link" — an **Invite** names one address the admin already
knows; a Join Link names nobody and is redeemed by whoever holds it.
_Note_: Revoking a Join Link closes the entrance; it removes nobody who already
walked through it (`mediforce namespace remove-member` does).

**Roles** *(process-domain, plural)*:
Functional roles a User holds for workflow purposes — e.g. `reviewer`, `PI`,
`approver`. Free-form strings; there is no fixed vocabulary. A Role is held
**within one Workspace** and optionally narrowed to a single Workflow
([ADR-0019](docs/adr/0019-workspace-scoped-roles.md)); an unnarrowed grant
covers every Workflow in that Workspace. Roles drive task assignment, Step
access (`allowedRoles`), Workflow Access (`run` / `edit`), and notification
targeting.
_Avoid_: confusing with Membership. Both are per-Workspace and both are called
"role" in the schema — Membership (`workspace_members.role`) governs who
administers the Workspace, Roles (`user_roles.role`) describe workflow
function.
_Note_: Roles are granted from the **Roles** table in workspace settings
(separate from the members table's **Membership** column, which is a different
thing), from the CLI (`mediforce namespace set-member-roles`) or over the API
(`PUT /api/namespaces/:handle/members/:uid/roles`), read back
(`mediforce namespace list-members`, `GET /api/users/members`), and enforced on
task claim and complete against the run's pinned Workflow Definition, and on
starting or changing a Workflow against its Workflow Access.
_Note_: Four **Built-in Roles** ship with every deployment — see below.

**Built-in Roles** *(the starting set)*:
`editor`, `executor`, `reviewer` and `workflow-manager`
([ADR-0020](docs/adr/0020-built-in-roles-and-default-workflow-access.md)).
Ordinary Roles in every respect — free-form strings, granted and revoked like
any other; what makes them built-in is that the platform writes them in by
default: a Workflow's first version gets `run: [executor, workflow-manager]` /
`edit: [editor, workflow-manager]`, a new human Step gets `allowedRoles:
[reviewer, workflow-manager]`, and all four are offered in role pick-lists.
`workflow-manager` is the union of the other three, not a rank above them.
The defaults are a **floor**: a restricted Workflow verb always admits the
built-in roles that carry it (`run: [qa-lead]` is stored as `[executor,
workflow-manager, qa-lead]`), and a restricted Step always admits
`workflow-manager`, applied at the gate rather than written into the Definition.
`reviewer` has no such floor. An unrestricted verb or Step stays open to any
member.
_Avoid_: calling them reserved or protected — nothing in the gate treats these
four specially; a built-in Role holds a privilege only where a list names it.
_Note_: A Workspace's owner always holds `workflow-manager`, and whoever
registers a Workflow holds it narrowed to that Workflow — so a seeded gate is
never one nobody can pass.

**Workflow Access** *(workflow governance level)*:
Which **Roles** may `run` a Workflow (start a run) and which may `edit` it
(register a version, archive, delete, transfer, set visibility, move the
default version) — the workflow's **Access** tab
([ADR-0019](docs/adr/0019-workspace-scoped-roles.md)). Stored per
`(namespace, name)` beside the Workflow, never inside a Workflow Definition:
registering a new version must not silently rewrite permissions. Administered
by workspace owner/admin. An empty list means any member of the Workspace —
the state of every Workflow that predates
[ADR-0020](docs/adr/0020-built-in-roles-and-default-workflow-access.md), and of
every one registered by automation; a Workflow a person creates starts from the
Built-in Roles' defaults instead.
_Avoid_: confusing with `visibility`, which is the *cross-workspace* read
shelf — every member of the owning Workspace sees every Workflow in it
regardless of Access. And with the Workflow Definition's `roles` field, which
declares role names and grants nothing.

**Caller Identity** *(per-request authorization subject)*:
The authorization subject resolved for one request: either a signed-in User
with Workspace memberships or a system actor.
_Avoid_: conflating with User (the human/account) or Session (the sign-in
record) — Caller Identity is the per-request derivative used for scoping.

**Account linking** *(by verified email)*:
Attaching a new sign-in provider (e.g. Google) to an existing User when the
provider asserts the **same verified email**.

**OAuth Provider Config** *(per-Namespace)*:
Authorization-server endpoint + credentials. GitHub / Google built-in; custom
OIDC supported.

**Agent OAuth Token** *(per Namespace + Agent + Server)*:
Persisted token used by one Agent to authenticate to one MCP
server. Two Agents needing GitHub connect twice — by design.

**Namespace Secret** *(broader scope)*:
Key-value secrets visible to all workflows in a Namespace. Resolved via
`{{SECRET:name}}` template at runtime.

**Workflow Secret** *(narrower scope)*:
Secrets scoped to one Workflow across all its Definition versions. Wins over a
Namespace Secret with the same key.

### Evaluation domain

*(Layered model and system-of-record split defined in
[ADR-0007](docs/adr/0007-llm-evaluation-observability.md); the design of
Evaluators, Eval Runs and Step Qualification in
[ADR-0023](docs/adr/0023-step-evaluation.md); Agents as a second subject in
[ADR-0029](docs/adr/0029-agent-evaluation.md) and
[ADR-0031](docs/adr/0031-agent-cases-from-workflow-runs.md).)*

**Trace**:
The telemetry record of one Agent Run's execution — a tree of spans (LLM
calls, tool invocations) carrying model, token, latency and correlation
attributes. Lives in an external, per-deployment trace store — **not** a
platform entity. Whether prompt/completion content is included is a
per-deployment switch (off by default in production).
_Avoid_: confusing with **Agent Event** (transient runtime emission,
discarded after the envelope is built) and **Audit Event** (the compliance
ledger). A Trace is operational telemetry.

**Score**:
An external quality judgment attached to one Agent Run or one Workflow Run
(polymorphic subject). Three sources: deterministic check, LLM-as-judge,
human review. The unit of evaluation is the **Agent Run**; Workflow-Run-level
Scores arise only from production monitoring (e.g. a final human verdict) —
offline replay of whole workflows is explicitly out of scope.
_Avoid_: confusing with `AgentOutputEnvelope.confidence` — confidence is the
agent's **self-assessment**, a Score is an **external judgment**. Also avoid
"evaluation" for a single judgment (an evaluation is a process; a Score is
one data point).

**Agent Trajectory**:
The durable, platform-owned record of the tool calls one Agent Run made and
what they returned; its content is subject to the same capture switch as a
Trace.
_Avoid_: confusing with **Trace** (external telemetry, may not exist) and
"transcript" / "log" (the transient activity log it replaces).

**Evaluation**:
The activity of measuring whether one **subject** — an agent Workflow Step, or
an Agent on its own, outside any workflow — in one configuration, is
trustworthy for its context of use. Every Evaluator, Eval Case, Eval Dataset,
Brief and Acceptance Criteria belongs to exactly one subject; production-only
features (cases perturbed from a run, previews on past outputs, drift) are a
Step's.
_Avoid_: "validation" — in pharma that means Computer System Validation of
the platform itself (GAMP 5, 21 CFR Part 11), and here it already names
schema-shape checking of a Definition.

**Evaluation Assistant**:
The AI agent a user works with through a subject's whole Evaluation — suggesting
what to evaluate, drafting Evaluators and Eval Cases, running and explaining
Eval Runs, and proposing fixes.
_Avoid_: "validation assistant", "fix assistant" / "plan assistant" (one
assistant, not several); confusing with the workflow editor's assistant, which
edits the Workflow Definition.

**Evaluation Brief**:
A subject's short, versioned statement of what it is for, who relies on its
output, and which failures matter most — its context of use.
_Avoid_: "priorities", "instructions" (the workflow editor's assistant has
per-user instructions; a Brief belongs to the subject).

**Evaluator**:
One rule a subject's output must satisfy, stated in plain language and backed by
an executable check (`schema`, `code`, `llm_judge` or `expected_output`) that
produces Scores.
_Avoid_: "validation rule", "assertion", "metric", "grader".

**Eval Case**:
One input fixture for a subject, optionally with its **expected output** —
the output to match (a *positive* case) or one it must not return (a
*negative* case) — and the Evaluators that grade it (every one of the
subject's unless it names some). Source: `production` (from a run — for an
Agent, a run of a Step that used it), `manual`, or `synthesized`. A case from a
reviewed run is labelled by the review: an output sent back with `revise` is a
negative case, the reviewer's comment its agreement instructions; the approved
output a positive one.
_Avoid_: "test case", "sample", "golden" (an expected output is compared exactly
or by an agreement score, never assumed to be the only right answer), "notes"
(cases no longer carry free-text notes).

**Expected output**:
The output an Eval Case expects of the step, compared with each trial's output
by an `expected_output` Evaluator: an *exact match*, where any difference fails,
or an *output agreement score* (0–1) that the check's model gives, with the
case's own instructions on which differences are trivial or decisive. The
Evaluation tab labels the two *exactly* and *by meaning*.
_Avoid_: "label" (Scores already have labels), "ground truth".

**Judge review**:
A person's decision on one LLM judge verdict, or one **output agreement score**,
made after reading its rationale:
*accepted* counts the verdict toward the **Acceptance Criteria** whatever the
judge's confidence; *denied* leaves it out. A denial never reverses the verdict.
_Avoid_: "label", "override", "calibration" (judges are not calibrated).

**Eval Dataset**:
A versioned, saved set of one subject's Eval Cases; an Eval Run runs one
version. Namespace-scoped.
_Avoid_: "Dataset" alone (collides with generic data-engineering usage),
"Benchmark" (implies public/academic suites).

**Step Fingerprint**:
The identity of everything that shapes one agent Workflow Step's behaviour — its
config, the Skills it is offered and its Agent's instructions, its image and its
effective MCP tools — independent of the Workflow Definition version.
_Avoid_: "step version", "config hash".

**Acceptance Criteria**:
The pass thresholds an Eval Run is judged against, fixed before it starts;
overwriting an Eval Run's verdict when signing a Step Qualification records a
deviation with a written justification.
_Avoid_: "threshold" alone, "target".

**Step Qualification**:
A person's signed decision on an Eval Run's verdict — confirmed or overwritten —
for one Step Fingerprint; it qualifies the step only when it leaves the verdict
passed, and goes stale when the Workflow Step's current Fingerprint differs.
The step's **validation** — passed, failed, waiting for human approval or not
verified — is read from the newest finished Eval Run of the workflow version
(or of an applied **Variant** whose Fingerprint the step now has)
and that sign-off — or, for a step with no verdict of its own that runs a
validated Agent as it is, the Agent's (ADR-0029 D8).
_Avoid_: "validated", "certified", "approved step".

**Verified** *(Workflow Definition version)*:
A Workflow Definition version in which every agent Workflow Step's validation
passed; **failed** when any step's failed, **awaiting approval** when one waits
for a signature, otherwise **not verified**. Read, never signed. Archived versions are not evaluated, so they have none.
_Avoid_: "validated version", "qualified version" (only a step is qualified).

**Eval Run**:
One execution of an Eval Dataset against a Workflow Step — or an Agent, as one
Agent version — repeated per case, producing Scores judged against Acceptance
Criteria; it carries the Step Fingerprint it ran, and an Agent's run the Agent
version it assessed. A run of a **Variant** carries its patch and may belong to a
Comparison (ADR-0024). Fits the existing Run family (Workflow
Run, Agent Run).
_Avoid_: "Experiment" (vague, collides with nothing but explains nothing).

**Optimisation**:
The activity of finding a better configuration of an Evaluation's subject — by
comparing Variants on its Eval Cases, and by learning from the runs reviewers
sent back. Shares the subject's Eval Cases and Evaluators, on its own
**Optimization** sub-tab (ADR-0024). Applying a winning Variant creates a new
Workflow Definition or Agent version; learning from sent-back runs is not built yet.
_Avoid_: "tuning", "fine-tuning" (no model weights change).

**Variant**:
A patch over an Evaluation's subject as it is — another model or prompt — that
an Eval Run runs without minting a Definition or Agent version. The empty patch
is the **baseline**.
_Avoid_: "challenger" (the retired in-run design), "candidate", "config".

**Comparison**:
A baseline Eval Run and one to four Variant Eval Runs on the same cases,
Evaluators and criteria, prepared and confirmed as one, and reported case by
case against the baseline (ADR-0024).
_Avoid_: "Experiment", "A/B test".

### Audit / observability

**Audit Event**:
Immutable, human-readable log entry. Captures actor (user/agent/system),
action, basis (rule that triggered), input/output snapshot, entity context,
process+step context. The compliance backbone (21 CFR Part 11).

**Agent Event**:
Operational telemetry emitted during an Agent Run (status changes, custom
events). Distinct from Audit Event — Agent Event is internal; Audit Event is
the user-facing immutable log.

## Relationships

- A **Deployment** contains many **Namespaces**.
- A **Namespace** owns its **Workflows** (with their **Workflow Definitions**),
  **Workflow Runs**, **Agents**, **Skills**, **OAuth Providers**, **Secrets**,
  **Tool Catalog**, **Image Catalog**.
- A **Workflow** has many versioned **Workflow Definitions**; its `visibility`
  controls cross-Namespace read access.
- A **Workflow Run** belongs to exactly one **Workflow Definition**
  (`name`+`version` identifies which version of which Workflow).
- A **Workflow Run** has many **Step Executions**.
- A **Step Execution** has 0..1 **Agent Run**, 0..1 **Cowork Session**,
  0..N **Human Tasks** attached, and produces 0..N **Output Files**.
- An **Agent Run** may produce 0..N **Handoffs**.
- An **Agent** has many **Agent MCP Bindings** (per server) and
  many **Agent OAuth Tokens** (per server).
- An **Agent** has 0..N **Skills**: its own Namespace's, or any `public` one.
  A `public` **Agent** has only `public` **Skills**.
- An agent **Workflow Step** or an **Agent** owns 0..N **Evaluators** and 0..N
  versioned **Eval Datasets**; neither is shared with another subject (reuse is
  by copy, or by evaluating the Agent itself).
- An **Agent** has 1..N **Agent versions** once saved; an Agent's **Eval Run**
  assesses exactly one.
- An agent **Workflow Step** or an **Agent** has 0..1 **Evaluation Brief** (versioned); it
  guides the **Evaluation Assistant** and is not part of an **Eval Run** or a
  **Step Qualification**.
- An **Evaluation Assistant** proposes **Evaluators**, **Eval Cases** and
  diagnoses of failures;
  a human accepts them, confirms every **Eval Run**, and alone approves code
  checks, makes every **Judge review** and signs a **Step Qualification**.
- An **Evaluator** has many versions; a version that has produced a **Score**
  never changes.
- An **Eval Run** executes one **Eval Dataset** version against one
  **Workflow Step** or **Agent version**; each trial is a single-step
  **Workflow Run**.
- A **Step Qualification** cites exactly one **Eval Run**, one
  **Step Fingerprint**, and the **Evaluator** versions it was judged by.

## Flagged ambiguities

- **"Is my workflow working?"** names four checks: schema validation asks
  whether the Definition is legal; readiness asks whether dependencies are
  available; a Dry Run executes the graph with agent/script work mocked; a Run
  tests real behaviour. Only the Run answers whether the work is good.
- **Generated Files vs Output Files**: Generated Files are git-provenance paths
  changed by a Step. Output Files are preserved, downloadable deliverables.
  Neither is a Cowork Artifact.
- **L0 vs L2 with `result: null`**: Both allow null result. L0 = Silent
  Observer (annotations only, no decision attempted). L2 = Informed Agent
  (decision made, but confidence below threshold → null + fallback path).
  Their shapes can match; their semantics do not.
