---
status: living
audience: engineers
last_reviewed: 2026-12-01
---

# How to drive workflow runs from another application

This guide connects an outside system (a document system, an EDC, a CTMS, your
own service) to a Mediforce workflow. That system starts runs, does the work
each step waits for, and learns when the run ends, all over HTTP. Nobody opens
the Mediforce UI and nothing needs the Mediforce CLI. The UI is used once, to
set things up, and every setup step also has an HTTP alternative.

## How it fits together

Two connections, one in each direction:

```
                     ┌───────────── 1. start a run ─────────────▶┐
                     │   POST /api/triggers/webhook/…             │
                     │                                            │
  Your application ──┤◀──── 2. "step X needs you" ───────────────┤── Mediforce
  (has a public URL) │   POST https://your-app/… (signed event)   │
                     │                                            │
                     ├───── 3. read what the step needs ────────▶│
                     │   GET  /api/tasks/{taskId}/context         │
                     │                                            │
                     └───── 4. do the step ──────────────────────▶┘
                         POST /api/tasks/{taskId}/complete
```

- **Your application → Mediforce** uses the REST API with an **access token**.
  The token belongs to a Mediforce user, so your application may act only on
  the steps that user's roles allow.
- **Mediforce → your application** uses a **webhook subscription**. You give
  Mediforce a URL *inside your application*, and Mediforce sends an HTTP `POST`
  to it whenever something happens in a run: a step starts waiting, or a run
  finishes. That saves your application from asking Mediforce every few seconds
  whether anything changed.

A run moves on its own through script steps, actions and autonomous agents. It
**pauses** at each step that needs someone: a person, or your application acting
as one. Each pause creates a **task**. Your application's job is to complete the
tasks it is responsible for.

### Words used below

| Term | Meaning |
|---|---|
| Workspace | A team's space in Mediforce. Its **handle** is the first part of the UI URL: `https://mediforce.example.com/<handle>/…` |
| Workflow | The definition: steps, who may act on each (`allowedRoles`), transitions |
| Run | One execution of a workflow, with its own input |
| Task | One step of one run waiting to be done. It has an id, and the run stays paused until the task is completed |
| Access token | `mf_pat_…`. It authenticates your application as a Mediforce user |
| Webhook subscription | "Send these events from this workspace to this URL", plus a secret your application uses to check that a request really came from Mediforce |
| Webhook trigger | A URL on Mediforce that starts a run of one workflow when your application `POST`s to it |

### The example

The guide uses the example workflow
[`13-external-integration.wd.json`](../workflow-examples/13-external-integration.wd.json)
(`tutorial-external-integration`). The application side is
[`headless-operation/receiver.py`](headless-operation/receiver.py), a small
Python program that receives the events of step 6, prints each one, and
suggests the calls of steps 8–9. You make those calls yourself. Step 10
explains how to run it.

| Step | What happens | What your application does |
|---|---|---|
| `upload-evidence` | the run waits for 1–3 files (PDF, image, CSV), role `uploader` | uploads the study's files |
| `index-evidence` | a script lists the files | nothing |
| `draft-assessment` | an agent drafts an assessment, then the run waits for its review (L3), role `approver` | approves the draft, or sends it back with `revise` |
| `final-decision` | the run waits for a verdict, role `approver` | `approve` ends the run; `reject` (with a comment) asks for new evidence |
| `done` | the run ends | closes the case on its side |

All examples use these shell variables:

```bash
export MEDIFORCE_BASE_URL=https://mediforce.example.com   # your deployment; local dev: http://localhost:9003
export WORKSPACE=my-workspace                         # the workspace handle
export MEDIFORCE_API_KEY=mf_pat_…                     # the access token, from step 3 below
```

Every request carries the token as `X-Api-Key: $MEDIFORCE_API_KEY`;
`Authorization: Bearer $MEDIFORCE_API_KEY` works too.

Each HTTP call below is followed by its **CLI** equivalent. The Mediforce CLI
(`pnpm exec mediforce …`, run from a Mediforce checkout) calls the same
endpoints and reads the same two variables, `MEDIFORCE_BASE_URL` and
`MEDIFORCE_API_KEY`. Use it for scripts and manual checks. Your application
itself needs only HTTP. Decisions behind this:
[ADR-0032](../adr/0032-personal-access-tokens.md) (tokens) and
[ADR-0033](../adr/0033-outbound-event-webhooks.md) (event webhooks).

---

## Part 1 — one-time setup

A workspace owner or admin does this once per workflow. Each step lists the UI
path first, then the same thing over HTTP.

### 1. Put the workflow into the workspace

**UI:** on the workspace home page, **Import example workflows**, then pick
*External Integration*. For your own workflow, use **New workflow** on the same
page, or **Import from git**.

**HTTP:** send the definition file as the body:

```bash
curl -X POST "$MEDIFORCE_BASE_URL/api/workflow-definitions?namespace=$WORKSPACE" \
  -H "X-Api-Key: $MEDIFORCE_API_KEY" -H "Content-Type: application/json" \
  --data-binary @docs/workflow-examples/13-external-integration.wd.json
# {"success":true,"name":"tutorial-external-integration","version":1,…}
```

CLI:

```bash
pnpm exec mediforce workflow register --file docs/workflow-examples/13-external-integration.wd.json --namespace $WORKSPACE
```

### 2. Create a user for your application and give it its roles

Use a dedicated account, for example `epic-bot@your-company.com`. That way the
audit trail shows that the integration made a decision, and its access is only
what you grant it.

**UI:**
1. **Settings → Members → Invite user**, with the account's email. Sign in to
   that account once from the activation email.
2. **Settings → Roles → Assign role**: pick the member, type the role
   (`executor`, then again for `uploader` and `approver`), optionally limit it
   to the workflow under *Workflows*, then **Grant**.

**HTTP:** invite, find the new member's `uid`, then set its roles:

```bash
curl -X POST "$MEDIFORCE_BASE_URL/api/users/invite" \
  -H "X-Api-Key: $MEDIFORCE_API_KEY" -H "Content-Type: application/json" \
  -d '{"email":"epic-bot@your-company.com","displayName":"EPIC integration","namespaceHandle":"'$WORKSPACE'"}'

curl "$MEDIFORCE_BASE_URL/api/users/members?namespace=$WORKSPACE" -H "X-Api-Key: $MEDIFORCE_API_KEY"
# [{"uid":"<uid>","email":"epic-bot@your-company.com","grants":[…]}, …]

# PUT replaces all of this member's roles in the workspace
curl -X PUT "$MEDIFORCE_BASE_URL/api/namespaces/$WORKSPACE/members/<uid>/roles" \
  -H "X-Api-Key: $MEDIFORCE_API_KEY" -H "Content-Type: application/json" \
  -d '{"grants":[{"role":"executor","workflowName":"tutorial-external-integration"},
                 {"role":"uploader","workflowName":"tutorial-external-integration"},
                 {"role":"approver","workflowName":"tutorial-external-integration"}]}'
```

CLI:

```bash
pnpm exec mediforce users invite $WORKSPACE epic-bot@your-company.com --name "EPIC integration"
pnpm exec mediforce namespace list-members $WORKSPACE
pnpm exec mediforce namespace set-member-roles --handle $WORKSPACE --uid <uid> \
  --roles executor,uploader,approver --workflow tutorial-external-integration
```

`executor` lets the application start runs (step 7). A workflow registered by
a signed-in user or with a token gets the default access `run: [executor,
workflow-manager]`; without one of those roles, starting a run answers `403`.
The workflow's **Access** tab shows and changes that list.

The roles for the steps are in each step's `allowedRoles`. Grant only the
roles of the steps your application should do. Every other step stays with
people: your application gets `403` if it tries one.

### 3. Create the access token

**UI only, by design:** a token can be created only by someone signed in, so a
leaked token cannot create more tokens. Sign in **as the integration user**,
open **Settings → Personal access tokens → Create token**:

- **Name**: what uses it, e.g. `EPIC production`.
- **Workspace**: this workspace only, rather than *All my workspaces*.
- **Expires in (days)**: e.g. `90`.

Copy the `mf_pat_…` value straight away: it is shown once. Store it in your
application's secret store. Check that it works:

```bash
curl "$MEDIFORCE_BASE_URL/api/users/me" -H "X-Api-Key: $MEDIFORCE_API_KEY"
# the integration user, with the one workspace
```

CLI: `pnpm exec mediforce users me`

Revoke it on the same page. The next request with it gets `401`.

On local dev you can try everything with the system key (`PLATFORM_API_KEY` in
`packages/platform-ui/.env.local`) in place of a token. It works as
`X-Api-Key` only, and it **skips every role check** and records no user, so
never give it to an application. Tokens cannot
be created from the CLI. `mediforce token list` shows a user's tokens, and the
system key can revoke one with `mediforce token revoke <id>`.

### 4. Let your application start runs (webhook trigger)

A webhook trigger gives the workflow a URL that starts a run.

**UI:** open the workflow, tab **Triggers**, section **Webhook**: enter a path
such as `/start`, then **Create webhook trigger**. The panel shows the full URL and a ready `curl` example
whose body matches the workflow's input fields.

**HTTP:**

```bash
curl -X POST "$MEDIFORCE_BASE_URL/api/workflow-definitions/tutorial-external-integration/triggers" \
  -H "X-Api-Key: $MEDIFORCE_API_KEY" -H "Content-Type: application/json" \
  -d '{"namespace":"'$WORKSPACE'","triggerName":"webhook","type":"webhook","path":"/start"}'
# {"trigger":{…},"webhookUrl":"/api/triggers/webhook/my-workspace/tutorial-external-integration/start"}
```

CLI:

```bash
pnpm exec mediforce workflow trigger-add tutorial-external-integration --namespace $WORKSPACE \
  --trigger webhook --type webhook --path /start
```

A workflow has one webhook trigger.

### 5. Tell Mediforce where to send events (webhook subscription)

> **No receiver yet?** To follow along step by step, use the example
> application as your receiver: jump to
> [step 10 — Try it on local dev](#try-it-on-local-dev). It subscribes with
> `http://localhost:8788/mediforce-events` and starts `receiver.py`, which
> prints every event it receives. Then come back here for the details.

**First, decide the URL.** It is an endpoint **in your application** that
accepts `POST` requests with a JSON body, for example
`https://epic.your-company.com/mediforce/events`. You build it (step 6 shows
what it must do). Mediforce sends every event to that one URL, and your
application routes on what is inside.

- It must be reachable **from the Mediforce server**, not from your laptop.
  Use `https://`. Mediforce refuses addresses on its own private network
  (`10.x`, `192.168.x`, `localhost`, cloud metadata) in production.
  - On an on-prem install whose receivers live on the internal network, the
    operator sets `ALLOW_PRIVATE_WEBHOOK_URLS=true`.
  - On local dev (`pnpm dev`), `http://localhost:<port>/…` is allowed, so a
    receiver on your machine works.
- To try a receiver on your laptop against a shared deployment, expose it
  through a tunnel (for example `ngrok http 8788`) and subscribe the tunnel's
  `https://` URL.
- Redirects are not followed.

**Then subscribe.**

**UI:** **Settings → Webhooks → Add webhook**:

- **URL**: the endpoint above.
- **Events**: tick what your application reacts to. For this workflow that is
  `task.created`, `run.paused`, `run.completed`, `run.failed` and
  `run.cancelled`.
- **Workflow**: `tutorial-external-integration`. Leave it blank to get events
  from every workflow in the workspace.

After **Add webhook**, the page shows the **signing secret** (`whsec_…`) once.
Copy it into your application's secret store; step 6 uses it. The row's test
button sends a signed `ping` and shows what your endpoint answered. **Recent
deliveries** under it lists what was sent and what came back.

**HTTP:**

```bash
curl -X POST "$MEDIFORCE_BASE_URL/api/namespaces/$WORKSPACE/webhook-subscriptions" \
  -H "X-Api-Key: $MEDIFORCE_API_KEY" -H "Content-Type: application/json" \
  -d '{"url":"https://epic.your-company.com/mediforce/events",
       "events":["task.created","run.paused","run.completed","run.failed","run.cancelled"],
       "workflowName":"tutorial-external-integration"}'
# {"subscription":{"id":"<subscriptionId>",…},"signingSecret":"whsec_…"}

curl -X POST "$MEDIFORCE_BASE_URL/api/namespaces/$WORKSPACE/webhook-subscriptions/<subscriptionId>/test" \
  -H "X-Api-Key: $MEDIFORCE_API_KEY"
# {"delivered":true,"status":204,"error":null}
```

CLI:

```bash
pnpm exec mediforce webhook-subscription create --namespace $WORKSPACE \
  --url https://epic.your-company.com/mediforce/events \
  --events task.created,run.paused,run.completed,run.failed,run.cancelled \
  --workflow tutorial-external-integration
# Signing secret (shown once — store it now): whsec_…
pnpm exec mediforce webhook-subscription list --namespace $WORKSPACE        # ids
pnpm exec mediforce webhook-subscription test <subscriptionId> --namespace $WORKSPACE
```

Managing subscriptions needs a workspace owner or admin, so use your own token
here rather than the integration's. To change the secret, delete the
subscription and add it again: `DELETE …/webhook-subscriptions/<subscriptionId>`
(CLI: `webhook-subscription delete <subscriptionId> --namespace $WORKSPACE`).

---

## Part 2 — what your application does

### 6. Receive an event

Mediforce `POST`s JSON to your URL. The body holds ids and links, never step
output or clinical data. Your application fetches those with its token:

```json
{
  "id": "8edac89b-da2d-4798-8c0e-dbd1685ca7af",
  "type": "task.created",
  "occurredAt": "2026-12-01T13:55:34.541Z",
  "namespace": "my-workspace",
  "workflow": { "name": "tutorial-external-integration", "version": "1" },
  "runId": "475d3402-4c85-45a6-a0db-c3ff71596a00",
  "taskId": "d256221a-295e-4069-b05f-68e157fa7576",
  "stepId": "upload-evidence",
  "taskKind": "upload",
  "links": {
    "context":  "https://mediforce.example.com/api/tasks/d256221a-…/context",
    "complete": "https://mediforce.example.com/api/tasks/d256221a-…/complete",
    "run":      "https://mediforce.example.com/api/runs/475d3402-…",
    "taskPage": "https://mediforce.example.com/my-workspace/tasks/d256221a-…"
  }
}
```

| `type` | Means | React by |
|---|---|---|
| `task.created` | a step is waiting; `stepId` says which | routing on `stepId` to your handler (step 8) |
| `task.completed` | a task was done, by you or by a person | updating your own record, if you track it |
| `run.paused` | the run stopped; `pauseReason` says why | nothing for `waiting_for_human` / `awaiting_agent_approval` / `cowork_in_progress` / `waiting_for_timer`: a task or the engine takes it on. For `step_failure`, `routing_error`, `agent_escalated` / `agent_paused`, fix and retry (step 9). Any other reason (`missing_env`, `max_iterations_exceeded`) needs a person in Mediforce |
| `run.completed` | the run reached its end | closing the case (step 9) |
| `run.failed` / `run.cancelled` | the run stopped for good | flagging the case |

Your endpoint must:

1. **Verify the signature**, over the raw body bytes, before parsing:
   `Mediforce-Signature: t=<unix seconds>,v1=<hex>`, where `v1` is
   HMAC-SHA256 of `"<t>.<raw body>"` keyed with the `whsec_…` secret. Reject
   timestamps older than about five minutes, so a captured request cannot be
   replayed.
2. **Store the event, answer `2xx` within 10 seconds, then do the work.** A
   slower or non-`2xx` answer counts as a failure and the event is sent again
   later. A `2xx` is final: Mediforce does not send that event again, so keep
   it durably (a database row, a queue) before answering, and retry your own
   work from there until it succeeds.
3. **Ignore an event it has already handled.** The same event can arrive more
   than once; `id` (also in the `Mediforce-Event-Id` header) identifies it.
4. **Not rely on order.** For example, `run.paused` can arrive before the
   `task.created` that caused it.

Python:

```python
import hashlib, hmac, time

def signature_is_valid(header: str, raw_body: bytes, secret: bytes, tolerance: int = 300) -> bool:
    parts = dict(item.split("=", 1) for item in header.split(",") if "=" in item)
    timestamp, received = parts.get("t", ""), parts.get("v1", "")
    if timestamp.isdigit() is False or abs(time.time() - int(timestamp)) > tolerance:
        return False
    expected = hmac.new(secret, timestamp.encode() + b"." + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected.encode(), received.encode())
```

Node:

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

function signatureIsValid(header, rawBody, secret, toleranceSeconds = 300) {
  const parts = Object.fromEntries(header.split(',').map((part) => part.split('=', 2)));
  const timestamp = Number(parts.t);
  if (Number.isInteger(timestamp) === false || Math.abs(Date.now() / 1000 - timestamp) > toleranceSeconds) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(`${parts.t}.${rawBody}`).digest('hex'));
  const received = Buffer.from(parts.v1 ?? '');
  return expected.length === received.length && timingSafeEqual(expected, received);
}
```

### 7. Start a run

`POST` the run's input to the webhook trigger. The body's top-level keys are
the workflow's input fields; this workflow has one, `studyId`:

```bash
curl -X POST "$MEDIFORCE_BASE_URL/api/triggers/webhook/$WORKSPACE/tutorial-external-integration/start" \
  -H "X-Api-Key: $MEDIFORCE_API_KEY" -H "Content-Type: application/json" \
  -d '{"studyId":"CDISCPILOT01"}'
# 202 {"runId":"475d3402-…","statusUrl":"/api/runs/475d3402-…"}
```

CLI (starts the run through the workflow's manual trigger rather than the
webhook trigger; the run is the same):

```bash
pnpm exec mediforce run start --workflow tutorial-external-integration --namespace $WORKSPACE \
  --input '{"studyId":"CDISCPILOT01"}'
```

Keep `runId` next to your own record, so events can be matched to it. A body
that does not match the input fields gets `400`, naming each wrong field. The
run is recorded as started by the token's user, who needs the workflow's `run`
access.

Within a second or two the run reaches `upload-evidence` and your endpoint gets
`task.created`.

### 8. Do each step

Every `task.created` goes the same way: read the context, decide, complete.
Use the URLs from the event's `links`. The `<taskId>` below is the event's
`taskId` (when polling, the `id` of a pending task).

#### Read the context

```bash
curl "$MEDIFORCE_BASE_URL/api/tasks/<taskId>/context" -H "X-Api-Key: $MEDIFORCE_API_KEY"
```

It returns what a reviewer would see on the step page:

| Field | Holds |
|---|---|
| `task` | `stepId`, `status`, `allowedRoles`, `ui` (for an upload step: `minFiles`, `maxFiles`, `acceptedTypes`) |
| `run` | `status`, `currentStepId`, `triggerPayload` (the run's input, e.g. `{"studyId":"CDISCPILOT01"}`) |
| `previousStepOutput` | what the step before produced |
| `agentOutput` | for an agent review: `result` (the agent's output), `confidence`, `reasoning`, `model` |
| `files` | files of the run so far, each with a `downloadPath` |
| `completion` | `kind`, and `schema`: the JSON Schema of the exact body `complete` accepts for this task |

CLI:

```bash
pnpm exec mediforce task context <taskId>            # summary + the completion schema
pnpm exec mediforce task context <taskId> --json     # the full response
```

#### Read the files

`files` holds two kinds of entry, told apart by `source`:

- `"output"`: a file an agent step wrote under `.mediforce/output/<stepId>/`.
  It carries the `stepId` that wrote it, its `name`, its repo-relative `path`
  and `size`.
- `"attachment"`: a file uploaded to the run (in the example, at
  `upload-evidence`). It carries `attachmentId`, `name`, `contentType` and
  `size`.

At `final-decision` in the example workflow it looks like this:

```json
"files": [
  {
    "source": "attachment",
    "attachmentId": "<attachmentId>",
    "name": "adverse-events.csv",
    "contentType": "text/csv",
    "size": 61,
    "downloadPath": "/api/attachments/<attachmentId>/blob"
  },
  {
    "source": "output",
    "stepId": "draft-assessment",
    "name": "summary.md",
    "path": ".mediforce/output/draft-assessment/summary.md",
    "size": 212,
    "downloadPath": "/api/runs/<runId>/files/.mediforce/output/draft-assessment/summary.md"
  }
]
```

To download a file, send `GET` to `downloadPath` with the same header:

```bash
curl "$MEDIFORCE_BASE_URL/api/runs/<runId>/files/.mediforce/output/draft-assessment/summary.md" \
  -H "X-Api-Key: $MEDIFORCE_API_KEY" -o summary.md
```

To get only the files one step wrote, filter on `stepId`. This example uses
[`jq`](https://jqlang.org). For the files of the step just before this task,
whatever its id, use the filter
`. as $ctx | .files[] | select(.stepId == $ctx.previousStepOutput.stepId) | .downloadPath`.

```bash
curl -s "$MEDIFORCE_BASE_URL/api/tasks/<taskId>/context" -H "X-Api-Key: $MEDIFORCE_API_KEY" \
  | jq -r '.files[] | select(.stepId == "draft-assessment") | .downloadPath' \
  | while read -r downloadPath; do
      curl -s "$MEDIFORCE_BASE_URL$downloadPath" -H "X-Api-Key: $MEDIFORCE_API_KEY" \
        -o "$(basename "$downloadPath")"
    done
```

CLI. `run files` lists a run's output files grouped by step. `run download`
takes a `path` from that list, or downloads every output file into
`<dir>/<stepId>/<name>` when you leave the path out:

```bash
pnpm exec mediforce run files <runId>
pnpm exec mediforce run download <runId> .mediforce/output/draft-assessment/summary.md --output ./out
pnpm exec mediforce run download <runId> --output ./out    # every output file
```

The CLI does not download attachments. Use their `downloadPath`.

`completion.schema` is the source of truth for step 8's payloads. If you are
unsure what a step accepts, read it there rather than guessing.

#### Upload step (`upload-evidence`)

Two calls. First send each file as `multipart/form-data`, field `file`:

```bash
curl -X POST "$MEDIFORCE_BASE_URL/api/tasks/<taskId>/attachments" \
  -H "X-Api-Key: $MEDIFORCE_API_KEY" -F "file=@adverse-events.csv;type=text/csv"
# {"attachment":{"id":"<attachmentId>","name":"adverse-events.csv","contentType":"text/csv","sizeBytes":61,…}}
```

Then complete the task, listing what you uploaded:

```bash
curl -X POST "$MEDIFORCE_BASE_URL/api/tasks/<taskId>/complete" \
  -H "X-Api-Key: $MEDIFORCE_API_KEY" -H "Content-Type: application/json" \
  -d '{"kind":"upload","attachments":[
        {"name":"adverse-events.csv","size":61,"type":"text/csv","storagePath":"<attachmentId>"}]}'
```

CLI: both calls in one command. It deletes the uploaded files again if the
completion is refused:

```bash
pnpm exec mediforce task complete <taskId> --file adverse-events.csv
```

The step's rules (`minFiles`, `maxFiles`, `acceptedTypes`) are checked here: a
file type the step does not accept gets `400`.

#### Agent review step (`draft-assessment`)

The agent has run, and the run waits for its output to be accepted. Read
`agentOutput.result` from the context, here
`{"assessment":"1 file was indexed: adverse-events.csv.","fileCount":1}`, then
approve it, or send it back to the agent with a reason:

```bash
curl -X POST "$MEDIFORCE_BASE_URL/api/tasks/<taskId>/complete" \
  -H "X-Api-Key: $MEDIFORCE_API_KEY" -H "Content-Type: application/json" \
  -d '{"kind":"verdict","verdict":"approve"}'

curl -X POST "$MEDIFORCE_BASE_URL/api/tasks/<taskId>/complete" \
  -H "X-Api-Key: $MEDIFORCE_API_KEY" -H "Content-Type: application/json" \
  -d '{"kind":"verdict","verdict":"revise","comment":"Name every file, not only the count."}'
```

CLI:

```bash
pnpm exec mediforce task complete <taskId> --payload '{"kind":"verdict","verdict":"approve"}'
pnpm exec mediforce task complete <taskId> \
  --payload '{"kind":"verdict","verdict":"revise","comment":"Name every file, not only the count."}'
```

After `revise` the agent runs again, and a new `task.created` for the same step
follows.

#### Decision step (`final-decision`)

```bash
curl -X POST "$MEDIFORCE_BASE_URL/api/tasks/<taskId>/complete" \
  -H "X-Api-Key: $MEDIFORCE_API_KEY" -H "Content-Type: application/json" \
  -d '{"kind":"verdict","verdict":"approve"}'

curl -X POST "$MEDIFORCE_BASE_URL/api/tasks/<taskId>/complete" \
  -H "X-Api-Key: $MEDIFORCE_API_KEY" -H "Content-Type: application/json" \
  -d '{"kind":"verdict","verdict":"reject","comment":"The Grade 3 AE listing is missing."}'
```

CLI:

```bash
pnpm exec mediforce task complete <taskId> --payload '{"kind":"verdict","verdict":"approve"}'
pnpm exec mediforce task complete <taskId> \
  --payload '{"kind":"verdict","verdict":"reject","comment":"The Grade 3 AE listing is missing."}'
```

`reject` sends the run back to `upload-evidence`, so a new `task.created` for
the upload arrives.

Other workflows use other payload kinds: `params` (form values),
`verdict-with-params`, `assignment` and `rows`. Each task's
`completion.schema` spells out the body.

#### When `complete` refuses

| Status | Cause | What to do |
|---|---|---|
| `400` | the body does not match `completion.schema` (wrong `kind`, missing comment, wrong file type); `error.message` names the problem | fix the body; sending it again unchanged fails the same way |
| `401` | token unknown, revoked or expired | issue a new token (step 3) |
| `403` | the token's user lacks the step's role, or the workspace | grant the role (step 2), or leave the step to a person |
| `409` | the task is already done or the run has moved on, e.g. the same event handled twice | treat it as done |

### 9. Learn how the run ended, and handle failures

`run.completed` means the run reached its last step. Ask for the outcome:

```bash
curl "$MEDIFORCE_BASE_URL/api/runs/<runId>" -H "X-Api-Key: $MEDIFORCE_API_KEY"
# {"runId":"…","status":"completed","currentStepId":null,"error":null,"pauseReason":null,
#  "finalOutput":{"verdict":"approve"},…}
```

CLI: `pnpm exec mediforce run get <runId>` (`--json` for `finalOutput`).

`status` is `running`, `paused`, `completed` or `failed` (a cancelled run is
stored as `failed`). `finalOutput` is the
output of the last step before the end: here, the decision.

**A failing step pauses the run; it does not fail it.** When an agent or script
step errors (a container error or a timeout) or stops for review, or no
transition after a step matches, the run pauses, and Mediforce sends
`run.paused` with `pauseReason` `step_failure`, `routing_error`,
`agent_escalated` or `agent_paused`. No task is created, so an application that
only listens for `task.created` would wait forever. On those reasons, read
`error` from `GET /api/runs/<runId>` (it returns `pauseReason` too). Once the
cause is fixed, retry the step, or cancel the run:

```bash
curl -X POST "$MEDIFORCE_BASE_URL/api/processes/<runId>/steps/<stepId>/retry" \
  -H "X-Api-Key: $MEDIFORCE_API_KEY" -H "Content-Type: application/json" -d '{}'

curl -X POST "$MEDIFORCE_BASE_URL/api/processes/<runId>/cancel" \
  -H "X-Api-Key: $MEDIFORCE_API_KEY" -H "Content-Type: application/json" \
  -d '{"reason":"Study withdrawn"}'
```

CLI:

```bash
pnpm exec mediforce run get <runId>                       # status, current step, error
pnpm exec mediforce run logs <runId>                      # step history
pnpm exec mediforce run retry <runId> --step <stepId>
pnpm exec mediforce run cancel <runId> --reason "Study withdrawn"
```

People see the same failure on the run page and can retry it there.

### 10. Run the example receiver (`receiver.py`)

[`headless-operation/receiver.py`](headless-operation/receiver.py) is the
receiving end of step 6 in one file, using only the Python standard library.
It verifies each request's signature, prints the event, and prints the calls
you could make in reply: read the context, upload, complete, retry. It never
calls Mediforce itself, so every decision in the run is yours: copy a suggested
command, or make the call from your own application. It is not a production
server: it has no TLS, listens on `127.0.0.1` only, keeps the ids it has seen
in memory and stores nothing (step 6 asks your real endpoint to store each
event before answering).

| Variable | Value | Comes from |
|---|---|---|
| `MEDIFORCE_WEBHOOK_SECRET` | `whsec_…` | step 5, shown once when you subscribe |
| `PORT` | where it listens, default `8788` | your choice; it accepts events on any path |

The suggested commands read the token from `$MEDIFORCE_API_KEY` (step 3), so
export it in the terminal where you run them.

#### Try it on local dev

With `pnpm dev` running and steps 1–4 done in a workspace:

1. **Subscribe** (step 5) with the URL `http://localhost:8788/mediforce-events`
   and copy the signing secret.
2. **Start the receiver** in one terminal:

   ```bash
   MEDIFORCE_WEBHOOK_SECRET=whsec_… python3 docs/guides/headless-operation/receiver.py
   # Listening on http://localhost:8788; events are printed here, every reply is up to you
   ```

3. **Check the connection**: the subscription's test button in
   **Settings → Webhooks**, or `webhook-subscription test` (step 5). The
   receiver prints the `ping` event, and the test reports `204`.
4. **Start a run** in another terminal (step 7). The receiver prints the
   `task.created` for `upload-evidence`:

   ```
   === task.created  upload-evidence  (2026-12-01T13:55:34.541Z) ====================
   {
     "id": "8edac89b-…",
     "type": "task.created",
     "runId": "475d3402-…",
     "taskId": "d256221a-…",
     "stepId": "upload-evidence",
     "taskKind": "upload",
     "links": { "context": "…", "complete": "…", "run": "…", "taskPage": "…" },
     …
   }
   --- you could run:
   # What the step shows a reviewer, and completion.schema: the body 'complete' accepts
   curl "http://localhost:9003/api/tasks/d256221a-…/context" -H "X-Api-Key: $MEDIFORCE_API_KEY"
   # Upload a file, then complete with the attachment it returns
   …
   ```

5. **Do the step** in the second terminal, as step 8 describes, for example
   `pnpm exec mediforce task complete <taskId> --file adverse-events.csv`. The
   receiver prints `task.completed`, then the next `task.created`
   (`draft-assessment`, `taskKind: agent_review`). Repeat until it prints
   `run.completed`.
6. **Confirm** with `GET /api/runs/<runId>` (or `mediforce run get <runId>`):
   `status: completed`, `finalOutput: {"verdict":"approve"}`. The run page in
   the UI shows every step done by the token's user.

If the receiver prints `rejected a request … (401)`, the secret does not match
the subscription. A `run.paused` with a reason such as `step_failure` or
`missing_env` comes with the commands to read the error and retry (step 9).

To run it against a shared deployment, expose port 8788 through a tunnel (for
example `ngrok http 8788`) and subscribe the tunnel's `https://` URL instead.

### Without webhooks: polling

If your application cannot expose a URL, it can ask instead. Poll at a
reasonable interval, e.g. every 30 s, both the run and its waiting tasks. The
task list alone is not enough: it is empty while the engine works between
steps, and also once the run has ended or paused on a failure.

```bash
curl "$MEDIFORCE_BASE_URL/api/runs/<runId>" -H "X-Api-Key: $MEDIFORCE_API_KEY"
# {"runId":"…","status":"paused","pauseReason":"step_failure","error":"…",…}

curl "$MEDIFORCE_BASE_URL/api/tasks?instanceId=<runId>&status=pending" -H "X-Api-Key: $MEDIFORCE_API_KEY"
# {"tasks":[{"id":"<taskId>","stepId":"upload-evidence","status":"pending",…}]}

curl "$MEDIFORCE_BASE_URL/api/tasks?actionable=true&status=pending" -H "X-Api-Key: $MEDIFORCE_API_KEY"
# every waiting task the token's user may act on, across runs
```

CLI:

```bash
pnpm exec mediforce run get <runId>
pnpm exec mediforce task list --instance-id <runId> --status pending
pnpm exec mediforce task list --actionable --status pending
```

Branch on the run's `status` the way the webhook events do:

- `created` or `running`, or `paused` with `waiting_for_human`,
  `awaiting_agent_approval`, `cowork_in_progress` or `waiting_for_timer`: do
  step 8 for each pending task you own, and keep polling.
- `paused` with `step_failure`, `routing_error`, `agent_escalated` or
  `agent_paused`: fix the cause and retry, as in step 9.
- `paused` with any other reason (`missing_env`, `max_iterations_exceeded`): a
  person has to act in Mediforce; a retry does not help.
- `completed` or `failed`: the run has ended (a cancelled run is `failed`);
  read `finalOutput` (step 9) and stop polling it.

Webhooks are faster and cheaper; polling is the fallback.

---

## Part 3 — running it in production

- **Watch deliveries.** **Settings → Webhooks → Recent deliveries** shows each
  event, its status (`pending`, `delivered`, `dead`), the attempts and the last
  answer. Over HTTP:
  `GET /api/namespaces/$WORKSPACE/webhook-deliveries?status=dead&subscriptionId=<id>`.
  CLI: `webhook-subscription deliveries --namespace $WORKSPACE --status dead`.
- **Retries.** A failed delivery is sent again, with growing gaps from a minute
  up to a few hours. In production the platform heartbeat, every 15 minutes,
  sends the retries. If an event still fails 24 hours later it becomes
  **`dead`** and is not sent again. If your application was down longer than
  that, catch up with the polling calls above. Delivery records are kept for
  30 days.
- **Pause sending.** Disable the subscription in **Settings → Webhooks**, or
  `PATCH …/webhook-subscriptions/<id>` with `{"enabled":false}`
  (CLI: `webhook-subscription disable <id> --namespace $WORKSPACE`, and `enable`). Events raised
  while it is disabled are not stored for later.
- **Rotate or revoke.** Create the new token first, switch your application to
  it, then revoke the old one in **Settings → Personal access tokens**.
  Removing the user from the workspace also cuts it off at its next request.
- **Audit.** Everything your application does is recorded as the integration
  user, marked as done through a token, so a decision stays attributable.
- **Dry runs and evaluation trials** send no events.

## Endpoint reference

| Do | HTTP | CLI (`pnpm exec mediforce …`) |
|---|---|---|
| Register a workflow | `POST /api/workflow-definitions?namespace={ws}`, body: the definition | `workflow register --file … --namespace {ws}` |
| List members / set roles | `GET /api/users/members?namespace={ws}` · `PUT /api/namespaces/{ws}/members/{uid}/roles` | `namespace list-members {ws}` · `namespace set-member-roles` |
| Add the webhook trigger | `POST /api/workflow-definitions/{workflow}/triggers` | `workflow trigger-add … --type webhook --path …` |
| Start a run | `POST /api/triggers/webhook/{ws}/{workflow}/{path}`, body: run input | `run start --workflow … --namespace … --input …` |
| Subscribe | `POST /api/namespaces/{ws}/webhook-subscriptions` | `webhook-subscription create` |
| Test a subscription | `POST /api/namespaces/{ws}/webhook-subscriptions/{id}/test` | `webhook-subscription test` |
| List deliveries | `GET /api/namespaces/{ws}/webhook-deliveries` | `webhook-subscription deliveries` |
| Run status and outcome | `GET /api/runs/{runId}` | `run get` |
| Pending tasks | `GET /api/tasks?instanceId={runId}&status=pending` | `task list --instance-id … --status pending` |
| Task context | `GET /api/tasks/{taskId}/context` | `task context` |
| Upload files and complete | `POST /api/tasks/{taskId}/attachments` (multipart, field `file`), then `complete` | `task complete --file …` |
| Complete a task | `POST /api/tasks/{taskId}/complete`, body per `completion.schema` | `task complete --payload …` |
| Retry a failed step | `POST /api/processes/{runId}/steps/{stepId}/retry` | `run retry --step …` |
| Cancel a run | `POST /api/processes/{runId}/cancel` | `run cancel --reason …` |

Every command has `--help` and `--json`; `mediforce --help` lists the rest,
and [`packages/cli/README.md`](../../packages/cli/README.md) has the credential
and base-URL rules.
