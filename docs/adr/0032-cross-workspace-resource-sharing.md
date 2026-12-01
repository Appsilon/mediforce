---
status: proposed
audience: engineers
last_reviewed: 2026-11-30
---

# ADR-0032: A private Skill or Agent can be shared with specific other Namespaces

**Date:** 2026-11-30
**Deciders:** Dan Tataru
**Issue:** [#1742](https://github.com/Appsilon/mediforce/issues/1742)
**Partially supersedes:** [ADR-0025](./0025-skill-catalog.md) §3, the
reachability table's `private` row ("its own Namespace's Skills, and any
`public` Skill") and [ADR-0027](./0027-step-adds-catalog-skills.md) decision 4,
the equivalent rule for an Agent reference. Everything else in both ADRs
stays binding: `private` and `public` keep their exact meaning, this only adds
a third, independent path to reachability.

## Context

A Skill or Agent is today either `private` (reachable only by its own
Namespace) or `public` (reachable by every Namespace in the Deployment —
ADR-0025 §3). There is nothing in between. The Workflow copy and transfer
flow (`may-hold-skills.ts`, hardened in #1707 to name every blocking
reference) makes this gap concrete: a workflow that references a private
Skill or Agent cannot be copied or transferred to another workspace unless
that Skill or Agent is made fully public first.

Making something public is a one-way, Deployment-wide move: the content
(system prompt, skill files) becomes readable by every Namespace, not just
the one a team actually wanted to collaborate with. Teams that want to work
across two or three specific workspaces — for example a shared SDTM mapping
Skill used by two client teams and nobody else — have no option that does not
over-expose it.

Terms (**Skill**, **Agent**, **Namespace**, **Visibility**) are defined in
[`CONTEXT.md`](../../CONTEXT.md).

## Decision

### 1. A Share is an explicit grant from one owning Namespace to one target Namespace

`(resourceKind: 'skill' | 'agent', ownerNamespace, resourceId, targetNamespace)`
is the whole grant. No approval step on the target side: the owner decides,
the same trust model `public` already uses (anyone in the target Namespace
gains read/use, nobody is asked to accept). This mirrors document sharing —
pick a workspace, it can now see it, revoke any time — without the
Deployment-wide exposure `public` carries.

### 2. Reachability gains a third path; `private` and `public` are unchanged

The rule a holder's reachability check follows (ADR-0025 §3, ADR-0027
decision 4) becomes:

| Skill / Agent visibility | Reachable by |
| --- | --- |
| `public` | every Namespace |
| `private` | its own Namespace, and any Namespace it has been explicitly shared with |

`mayHoldSkill` (`platform-core`) and the Step-agent reachability check
(`collectStepAgentIssues` in `may-hold-skills.ts`) both gain the share lookup.
Every Skill check in the codebase routes through `mayHoldSkill`, so a Share
applies everywhere a Skill reference is validated — register, import,
make-public, copy, transfer, and the runtime's own
`resolveSkillsForStep` — with no caller changing its own logic.

Agent reachability is narrower: `collectStepAgentIssues` is wired only into
`assertStepsMayUseReferences` (copy and transfer). `register-workflow.ts`,
`import-workflow.ts` and `set-visibility.ts` call the skills-only
`assertStepsMayAddSkills` and have never validated a step's `agentId` against
its own or any other Namespace — that asymmetry predates this ADR and is
unrelated to sharing; it means a Share on an Agent only helps the copy/transfer
path today, not register/import/make-public. Tracked as a follow-up, not fixed
here: closing it changes what those three handlers accept, which is its own
regression surface to review independently of this ADR.

### 3. A Share is independent of visibility

Shares are not cleared when a resource is made `public`, and they are not
granted or implied by it. Flipping `public` → `private` re-activates whatever
shares already exist, with no extra step: the grant table is the single
source of truth for who a private resource reaches, regardless of how
visibility moved around it in between. Making something `public` while
shares exist is allowed; the shares simply become redundant until visibility
moves back.

### 4. Granting and revoking require write on the owner Namespace

The same gate visibility changes already use (`assertNamespaceWrite`). The
target Namespace has no say in receiving a share, the same way it has no say
in a resource becoming `public`. Sharing with a Namespace that does not exist
is refused.

### 5. A Share row exists only while it grants something

Same shape as `workflow_access` (ADR-0019): one row per
`(resourceKind, ownerNamespace, resourceId, targetNamespace)`, deleted on
unshare rather than flagged inactive. Deleting the Skill/Agent or either
Namespace cascades the delete — there is nothing left to grant.

### 6. Deleting a shared Skill/Agent keeps today's rule

ADR-0025 §7 already refuses deleting a Skill while an Agent holds it, and the
equivalent applies to Agents still referenced by a Workflow step. A Share by
itself does not "hold" anything — only an Agent or Step in the target
Namespace that actually references the resource does, and that case is
already covered. Revoking a Share never fails: any reference that depended on
it starts failing its next reachability check, the same way revoking `public`
already does.

### 7. Workflows are not shareable in v1

Only Skills and Agents get a Share. A Workflow's cross-Namespace path stays
`copyWorkflow` (ADR-0004 §5): copying produces an independent private copy at
the target, which is a different thing from granting the original. Sharing a
Workflow definition itself is out of scope here (tracked as a possible
follow-up in #1742 if demand shows up).

## Implementation surface

- `platform-core`: `ResourceShareSchema`; `mayHoldSkill` takes the share
  lookup instead of comparing Namespaces alone.
- `platform-infra`: `resource_shares` table + migration, repository
  (`grant` / `revoke` / `listGrantedBy`), mirroring `workflow-access.ts`. No
  `listGrantedTo` in v1 — nothing surfaces "what's been shared with my
  namespace" yet; add it when a concrete surface needs it.
- `platform-api`: `contract/shares.ts`; handlers
  `handlers/shares/{share,revoke,list}-resource.ts`; `may-hold-skills.ts`'s
  two reachability functions consult the share repository; `CallerScope`
  wires it. No new Server Actions (ADR-0005) — route adapters in
  `platform-ui/src/app/api/`.
- `cli`: `skill share|unshare|list-shares`, `agent share|unshare|list-shares`.
- `platform-ui`: a Share dialog on the Skill and Agent pages; the copy/transfer
  blocking-reference list (#1707) offers "share with `<namespace>`" next to
  "make public".

## Considered options

- **Approval-required shares** (target Namespace must accept). Rejected:
  doubles the state machine (pending/accepted/revoked) for no concrete
  requirement yet, and `public` already sets the precedent that the owner
  alone decides who reaches a resource.
- **Share groups of Namespaces** instead of one target per row. Rejected for
  v1: adds a second concept (group membership) before a single real use case
  needs it; one row per target Namespace is the smallest thing that works,
  and nothing stops adding a group later without touching this table's shape.
- **Model sharing as a third `visibility` value** (`shared`) with a target
  list on the resource row. Rejected: a resource would need an array of
  targets instead of a side table, which breaks the "row exists only while it
  grants something" invariant `workflow_access` already relies on, and
  couples an N-target list to the same row every edit touches.

## Out of scope for v1

Sharing with individual users rather than whole Namespaces; time-limited or
expiring Shares; sharing Workflows directly; a notification to the target
Namespace when a Share is granted or revoked.
