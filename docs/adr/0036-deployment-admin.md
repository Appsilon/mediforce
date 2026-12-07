---
status: accepted
audience: engineers
last_reviewed: 2026-12-07
---

# ADR-0036: Deployment admin — a per-user flag gates what every workspace shares

- **Date:** 2026-12-07
- **Authors:** Krystian Zieliński (@krystianzielinski)
- **Issue:** #1389
- **Partially supersedes:** [ADR-0002](./0002-firebase-auth-to-nextauth.md) §2
  and §8 (the `deployment_admin` column dropped "for want of a reader"), and
  [ADR-0022](./0022-image-catalog.md) — the paragraph on the gate at
  **Admin → Infrastructure** and `mediforce system rmi`.

## Context

The Docker daemon is one per deployment: every workspace's steps run on the
images it holds. Removing an image from it (`DELETE /api/admin/docker-images`,
**Admin → Infrastructure**, `mediforce system rmi`) and reading the email
provider status (`GET /api/admin/email-status`) were gated on being owner or
admin of *any* workspace. Every user owns their personal workspace, so the gate
admitted everyone. #1375 put a live-pin refusal under the delete; it stops the
worst case but not a user removing an image some other workspace relies on
between runs.

## Decision

1. **`user_profiles.deployment_admin`** (boolean, default `false`) marks a user
   who may act on what every workspace shares. The route boundary loads it into
   `CallerIdentity.deploymentAdmin`; `callerIsDeploymentAdmin` /
   `assertCallerIsDeploymentAdmin` (`platform-api/src/auth.ts`) are the gate:
   the system API key, or a flagged user. A workspace role does not count. A
   personal access token restricted to one workspace never carries the flag.
2. **Its readers** are the image delete, the email status and the
   Infrastructure page — hidden, with every link to it, from everyone else.
   The catalog's "delete with images" keeps its own workspace-admin gate and
   calls the deletion core directly, so a workspace admin can still remove
   their own entry's images.
3. **Keyed on the uid, not an email.** An email env var would grant whoever
   signs up with that address; a uid flag cannot be claimed.
4. **Granted only by the system API key** —
   `mediforce system deployment-admin grant|revoke <email>`
   (`POST`/`DELETE /api/system/deployment-admins`), audited under `_system`.
   There is no bootstrap UI: the operator already holds `PLATFORM_API_KEY`, and
   a user minting more admins would make the flag self-propagating.
5. **Refusals say whom to ask.** `GET /api/system/deployment-admins` lists the
   admins' names and emails to any signed-in user; every deployment-admin 403,
   the email status page and the problems panel's note name them — or, when
   there are none, how the first is granted. The Images page, seen by nearly
   every user, only says that a deployment admin removes images from the
   shared daemon, and fetches no list.

## Consequences

- **Upgrade step.** After the migration nobody is a deployment admin; the
  Infrastructure page is offered to nobody and the image delete refuses every
  user until the operator runs `grant`. The API key keeps working.
  `mediforce system status` prints the count and warns at zero. The dev seed
  makes its demo user one.
- ADR-0019's rejection of a `deployment_admin` override on the *process-role*
  gate stands: this flag opens deployment-wide surfaces, not workflow steps.
- `GET /api/system/docker-info` still lists every image to every user, and a
  build step's target may name another workspace's `<handle>/` prefix. Neither
  is planned: scoping the listing needs an ownership signal the build labels
  cannot give, and both issues were closed as not planned
  ([#1812](https://github.com/Appsilon/mediforce/issues/1812),
  [#1813](https://github.com/Appsilon/mediforce/issues/1813), ex-#1390).
