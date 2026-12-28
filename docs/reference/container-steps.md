---
status: living
audience: engineers
last_reviewed: 2026-12-02
---

# Container step execution

How a step actually runs: one Docker container per step, one git worktree per
run. This is the cross-package view — which plugins exist is
[`packages/agent-runtime/src/plugins/README.md`](../../packages/agent-runtime/src/plugins/README.md),
and the author-facing config surface is
[`workflow-capabilities.md`](workflow-capabilities.md).

## The model

Steps do not each get their own repo. A run gets **one** git worktree, shared by
every step in it, and each step commits into it at its boundary. The engine
drives git from the host — nothing inside the container knows about git, and
there is no entrypoint script.

Per workflow definition, the host caches a bare repo. Per run, it creates a
worktree on branch `run/<runId>`, branched from `main`. Every step of that run
bind-mounts the worktree at `/workspace`.

```
~/.mediforce/                       (or $MEDIFORCE_DATA_DIR)
  bare-repos/<namespace>/<name>.git
  worktrees/<namespace>/<name>/<runId>
```

`WorkspaceManager` owns this
([`workspace-manager.ts`](../../packages/agent-runtime/src/workspace/workspace-manager.ts));
path and branch conventions live in `workspace-paths.ts` so the read-only
`WorkspaceReader` can never drift from it.

The worktree is a disposable checkout; the run branch is the record. The cron
heartbeat removes the worktree of a `completed` run, and of a `failed` run 24
hours after it last changed, at most 25 per beat. The branch stays in the bare
repo, so Output Files, step history and Eval Cases, which all read the branch,
are unaffected. A failed run retried or resumed later checks its branch out
again with every earlier step's committed files. Only what was never committed
is lost: the leftovers of a step whose commit the secret scan refused.

## Mounts

| Path | Mode | Lifetime | Carries |
|---|---|---|---|
| `/workspace` | rw | the run | The git worktree; it is the working directory. Edits here are repository changes. |
| `/output` | rw | the step | The step's output folder, `<worktree>/.mediforce/output/<stepId>/` ([ADR-0030](../adr/0030-agent-step-output-contract.md)). The step writes `result.json` (required for an agent step) and its Output Files, optional `presentation.md` among them. Host seeds `input.json` and `previous_run.json` here and removes both before the commit. |
| `/engine` | rw (agent), ro (script) | the step | The engine's own files, never committed: `prompt.txt`, the agent CLI's config (`mcp-config.json` for Claude Code, `opencode.json` and `auth.json` for OpenCode), an eval trial's MCP tapes, spilled previous-step values, `script.<ext>`. A host tempdir, deleted when the step ends; it is what the queued strategy ships to the worker. |
| `/data` | ro | the step | Uploaded attachments the host downloaded for this step (agent and script steps). Each `files[].localPath` in the agent's prompt and `input.json` points here. |
| `/artifacts` | ro | the definition | The files the workflow carries (`artifacts` on the definition): scripts, a Dockerfile, skills. Materialized to a content-addressed host directory per file set, so every step of every run of an unchanged workflow shares one write. Absent when the workflow carries none. |
| `/plugin` | ro | the step | The plugin root (`skills/<id>/SKILL.md`), when an agent step is offered catalog Skills (its agent's or its own `agent.skills`; `claude-code-agent` via `--plugin-dir`, `opencode-agent` via `skills.paths` in `opencode.json`; [ADR-0025](../adr/0025-skill-catalog.md), [ADR-0028](../adr/0028-retire-file-skills.md)): a content-hashed folder under `mediforce-agent-skills/` holding them under `skills/<id>/`. |

The mounts are described in the header comment of
[`container-plugin.ts`](../../packages/agent-runtime/src/plugins/container-plugin.ts).
`/output` is a bind mount of the step's own folder in the worktree: nothing is
copied and nothing is deleted after the step. It is emptied when the step
starts, so a step that runs again (a loop, a retry) never inherits its earlier
files — those stay in git history. Before the commit, top-level dotfiles (tool
state such as `.Rhistory`) and every Output File over
`MEDIFORCE_OUTPUT_FILE_MAX_BYTES` are removed from it, the oversized ones
logged. `result.json` is never removed by the cap.
Previous-step and previous-run values too large to inline in an agent's prompt
are written to `/engine/previous-outputs/`. An agent's prompt has one entry per
earlier step (`## Previous Steps`): its result plus the paths of its Output
Files, read from the run branch's tree (`WorkspaceManager.listOutputFiles`).
Repository changes earlier steps made are listed apart (`## Repository Changes
From Previous Steps`), read back from the `Step-Id` trailers on the run branch
(`WorkspaceManager.listStepFiles`), with `.mediforce/output/` left out.

A dry run builds the image and mocks the step. Execution is swapped for
`MockAgentPlugin` — no agent runs, no container starts, nothing external is
called — but whether the image compiles is the one thing a mock cannot answer,
and it is the part that takes minutes and fails, so the build is real. A build
failure fails the dry run, which is what the person asked by running it.

A carried `Dockerfile` is also a build source. When a step sets `dockerfile`
and the workflow carries a file at that path, the image is built from the
materialized directory with no clone anywhere. `dockerfile` is a path from the
root of the carried files and the whole set is the build context, so `COPY
scripts/ /scripts/` from a `container/Dockerfile` works as it does in a
repository; a `context` on such a step is ignored. The tag is derived from the
carried files, the Dockerfile, and the workflow and namespace
(`mediforce-artifacts:<hash>`), so an edit to any carried file builds a new
image and a rerun of unchanged files finds the one already there. A
step that also names its own `image` keeps that tag, which says nothing about
the files, so the build labels the content hash (`mediforce.build.artifacts`)
and an existing image is reused only when the label matches — otherwise it is
rebuilt under the same tag, as a repo build is when its commit moves. An
explicit step-level `repo` + `commit` still wins. The first build takes as long as a `docker build` does, which is
minutes for a sizeable image. The image appears in the Image Catalog as a
`carried` entry ([ADR-0022](../adr/0022-image-catalog.md)).

In the step editor these are one choice, not six fields: **ready image**, **built
from workflow files**, or **built from a git repo**. The mode is read back from
the step with the same precedence the runtime applies, so the editor cannot
offer a combination that resolves to something else, and switching clears the
fields the new source does not use. A stored step that sets more than one
source keeps them until an author clears them — the editor says which are
ignored rather than dropping anyone's work on open. `image` is the one field
that changes meaning: in the two build modes it is the tag to build under, and
it is labelled as such.

A ready-image step that leaves `image` blank is given one when the workflow is
saved: the image its agent names, or `mediforce-golden-image` when the agent
names none or the step runs no agent. An agent's image is set on its page or
with `mediforce agent set-image`; the step keeps the image it was saved with
when the agent's changes later ([ADR-0029](../adr/0029-agent-evaluation.md)
decision 9).

A step that builds from a repository can be read without a checkout.
**Repository** in the version editor, beside **Files**, is a read-only explorer
over the whole commit a step pins: the container folder, the fixtures, whatever
the Dockerfile copies. Nothing it shows is ever copied into the workflow, so a
file that is git-backed stays git-backed and the definition cannot drift from
the repository it names.

It lists before it reads. The tree comes from a treeless fetch
(`--depth 1 --filter=blob:none`, no checkout) plus `git ls-tree -r`, which costs
the commit's directory structure rather than every byte it holds — and the
listing carries no sizes, because asking git for one means reading the blob.
A file's contents are fetched only when somebody opens it, and the read is
capped at `WORKFLOW_ARTIFACT_MAX_BYTES`: past that it is abandoned and the file
is refused rather than shown in part. Files a step names — its `dockerfile`, an
agent's `SKILL.md` — are marked in the tree, so the ones driving the workflow
stand out from the rest of the repository.

Two endpoints serve it. `GET /api/workflow-definitions/:name/repo-files`
(`mediforce.workflows.repoFiles`) reads through a **saved** step, resolving its
repo, commit and `repoAuth` from the stored definition — so what is shown is
what a run would build from. `GET /api/repo-files`
(`mediforce.workflows.draftRepoFiles`) reads a `repo` and `commit` named
directly, for a workflow being drafted or a step just repointed on the canvas.
The draft read clones **anonymously**: it carries no workflow secret and is
refused the deployment's deploy key, because `repo` there is caller-supplied and
unrelated to the namespace they name, and spending the platform key on it would
read out private repositories with no saved definition recording who asked. A
repository needing a credential is read after saving, and the panel says so
instead of offering a fetch that would fail.

A step pinned to an **image** has no repository of its own to explore: it runs
what the image holds, which can differ from any branch. Its files are read on
the **Images** page instead, under **Source files** on a version built by
Mediforce (or carrying its own OCI source labels), through the same
`draftRepoFiles` read pinned to the commit the build recorded — so the tree is
what the image was built from, never a moving ref. A source a member merely
declared on the entry gets no browser, since it is not derived from the image.
The Repository panel points such steps there.

Three refusals apply, because the server clones on a caller's behalf and hands
back what it read. A `repo` beginning `/` or `.` is a local path and is
refused; a host outside `github.com`, `gitlab.com`, `bitbucket.org` and
`MEDIFORCE_REPO_HOSTS` is refused, since a clone carrying `repoAuth` sends that
secret to the host as basic auth; and a *public* workflow belonging to another
workspace is readable but not previewable, because the clone uses the
platform's deploy key rather than the caller's credentials. There is no
checkout to walk out of: reads are `git show` against the object store, so a
symlink in the repository reads as the path it holds, never as the file it
points at.

A step that names a file the workflow does not carry is flagged before the run
(preflight, beside missing secrets and images): a command reading
`/artifacts/<path>` with no such file, or a `dockerfile` with neither a carried
file nor a repo to build from. A step that still names a retired file skill
(ADR-0028) is flagged too: it will not run until it is re-saved with Skills.

A step names a carried file by its container path: `python3
/artifacts/scripts/poll.py`. Files are written executable, so a command may be
the file itself. They are text and capped (64 KiB a file, 256 KiB the set) by
[`WorkflowArtifactSchema`](../../packages/platform-core/src/schemas/workflow-definition.ts);
data and installed dependencies belong in an image.

Containers run `--rm -i`, capped at 8 GB / 2 CPUs, named
`mediforce-<runId>-<stepId>`. Network is unrestricted. A **script** step may ask
for other limits with `script.resources` (`{ "memory": "16g", "cpus": 4 }`;
memory in whole `m`/`g`), granted up to the deployment's `SCRIPT_MAX_MEMORY` /
`SCRIPT_MAX_CPUS` — both default to 8g / 2, so a larger request is clamped (and
says so in the step's activity) unless the deployment raised them
([`script-resources.ts`](../../packages/agent-runtime/src/plugins/script-resources.ts)).
Agent steps stay at 8 GB / 2 CPUs.

**A stdio MCP server runs inside the step's image.** The agent's bindings resolve
to catalog entries whose `command` (`uvx`, `npx`, …) must exist in that image;
the default agent image has `npx` and no `uvx`. A Claude Code agent waits up to
120s for its stdio servers to connect before its first turn, so a cold
`uvx`/`npx` install has time to finish; a slower server needs `MCP_TIMEOUT`
(milliseconds) in the step's `env`. An OpenCode agent is passed the same value
(each local server's `timeout`), but OpenCode's MCP SDK caps the handshake at
60s, so on OpenCode a server slower than that has to be installed in the
image. A server that cannot start is
dropped by the CLI without failing the run, so the agent simply sees no
tools from it. The platform says so in three places, all advisory: the tool
catalog form and `mediforce images check-command` probe a command against an
image on demand (default: the golden image), and `mediforce tool-catalog add`
warns on stderr when the default image lacks the entry's command. Only a
resolution to a filesystem path counts as available: a shell built-in or alias
does not, because an MCP server is spawned directly, not through a shell
(`parseImageCommandCheck` in platform-core). The step editor warns when the
image the step will use is known to lack a bound server's command (a step that
builds its own image is not checked — there is nothing to probe until it is
built); and the run
records a `status` event naming each server the CLI reported `failed` — Claude
Code in its `system/init` event, OpenCode in its log under
`/engine/.local/share/opencode/log/`, the only place it reports MCP status.

The 120s is the plugins' default for a step that binds a stdio server and sets
no `MCP_TIMEOUT` in its workflow or step `env`; in local mode it also overrides
a value exported in the host shell, and the host's own `claude` decides whether
it waits at all. Every agent that binds an MCP server also gets an
`## MCP Servers` prompt section (`buildPrompt` in the base plugin) telling it to
wait about two minutes for tools not yet there — an older CLI image does not
hold the first turn — and `ClaudeCodeAgentPlugin` adds how, by calling
`WaitForMcpServers` until `ready`.

## Result and Agent Trajectory

An agent step's `/output/result.json` becomes the envelope's `result`
([ADR-0030](../adr/0030-agent-step-output-contract.md)). It must hold one JSON
object; a missing file, invalid JSON or a non-object fails the step (`agent
wrote no result.json`, `result.json is not a JSON object`). Its reserved keys
`confidence` (0.7 when absent) and `confidence_rationale` move onto the
envelope and out of `result`. The agent's final message is ignored, and token
usage comes from the CLI's own stream only. When the step
sets `agent.outputSchema` — or inherits its Agent's `outputSchema` by setting
none — the schema is added to the prompt and `AgentRunner`
checks `result` against it: a violation records a `status` event and is
reshaped by one LLM call on the step's model — the agent is not rerun — and a
result the reshape cannot fix escalates the run to a person with
`fallbackReason: output_schema`
([`agent-runner.ts`](../../packages/agent-runtime/src/runner/agent-runner.ts),
ADR-0023 D13). The container plugin reshapes through `context.conformResult`
before the step commit and writes the reshaped result back to `result.json`, so
the run branch holds the result later steps get. The reshape gets what is left
of the one step timeout; with nothing left the violation escalates straight
away. `agent.outputSchema` is valid on `executor: agent` steps only;
definition validation rejects it anywhere else.

A result that passes `outputSchema` is then checked by the step's production
Evaluators, when it has any: a failing critical `schema` or `code` one
escalates the run with `fallbackReason: production_evaluator`
([Step Evaluation](step-evaluation.md#production-evaluators), ADR-0023 D13).

Every agent step's Agent Run also keeps an Agent Trajectory: the same entries
its activity log gets (`agentLogEntries` for the plugin's `logFormat`, see
[below](#where-the-container-runs)). `TrajectoryRecorder` numbers them and writes them in
batches to `agent_trajectory_entries`, keyed by the Agent Run — live on the
local strategy, after exit on the queued one, both attempts of a retry in one
trajectory ([`trajectory-recorder.ts`](../../packages/agent-runtime/src/runner/trajectory-recorder.ts),
ADR-0023 D8). Entries always keep full content: the trajectory lives in the
platform's own Postgres, and `MEDIFORCE_OTEL_CAPTURE_CONTENT` governs only what
exported OTEL spans carry (ADR-0007 D5). Read it with
`GET /api/agent-runs/:id/trajectory` or `mediforce agent-run trajectory`.
The trajectory is the durable record Step Evaluation reads; the run view's
Step Log still shows the activity log. Script steps have no Agent Run and so no
trajectory.

## Commits

Every step commits, **always** — on success, on failure, and when nothing
changed (`--allow-empty`). The branch is meant to be isomorphic to the step
timeline, so an empty commit is signal, not noise.

```
◆ <step name> → +path/to/file               regular success
✓ <step name> → +path/to/file               last agent step of the run
✗ <step name> — failed: <first error line>  failure, commits what it produced
```

The body carries the change list plus agent reasoning; trailers (`Step-Id`,
`Run-Id`, `Step-Status`, `Step-Duration-Ms`, `Agent-Plugin`, `Agent-Image`,
`Start-Commit`) are structured metadata tooling can parse back out.

Before committing, the staged diff is scanned for secret-shaped content
(PEM keys, `AKIA…`, `ghp_…`, `sk-…`); a match resets the index and fails the
step. `.git/info/exclude` also carries a baseline ignore list for common secret
filenames.

**Run branches are never pushed.** They are local to the host, which is why
`GitMetadata.repoUrl` is the bare repo path rather than a remote URL — a GitHub
URL there would render `/commit/<sha>` links that 404. The step page shows the
metadata as plain text (`GitSection`); the review panel lists the changed files without links.

## Config

Two independent config surfaces, easy to confuse:

| Field | Schema | Means |
|---|---|---|
| `workspace.remote`, `workspace.remoteAuth` | `WorkflowWorkspaceSchema` (workflow level) | Where the run worktree comes from. Unset → the bare repo is local-only. |
| `image`, `dockerfile`, `context`, `repo`, `commit`, `repoAuth` | `ContainerSchema` (step level, merged into agent and script config) | Where the **image** comes from. `repo` + `commit` is what the Docker build clones, not the agent's working repo; `context` picks the directory inside it the build sees (default: the Dockerfile's own), and `dockerfile` is then read from it. |

Both live in
[`workflow-definition.ts`](../../packages/platform-core/src/schemas/workflow-definition.ts).
`commit` is an exact SHA in both cases — pinned, cannot drift.

With `dockerfile` + `repo` + `commit` set, the image is built lazily on first
use and tagged `mediforce-built:<hash>`, keyed on the build inputs — `context`
folds in only when set, so a step without one keeps the tag it always had; a rebuild
happens only when the pinned commit moves. No build lands on
the golden image: a step with a build source that names `mediforce-golden-image`
builds and runs under its derived tag. With `image` alone, it must already
exist locally or be pullable. Without either, the step fails unless
`ALLOW_LOCAL_AGENTS=true` — a dev-only escape hatch that runs the step on the
host with no isolation.

## Build provenance

The derived tag is a hash, so the image carries what the tag cannot say. Every
build writes `mediforce.build.repo`, `.commit`, `.dockerfile`, `.workflow` and
`.namespace`, and `.context` — written empty when the step named none, so it
overrides a context inherited from the base image — plus `org.opencontainers.image.source` and `.revision`
([`image-provenance.ts`](../../packages/platform-core/src/utils/image-provenance.ts),
emitted by both the in-process and the `container-worker` builder). Overriding
the two OCI keys is a correctness fix, not just interoperability: labels are
inherited from the base image, so without our own values an image built on
`rocker/tidyverse` reports *its* repository as the source.

The daemon listing reads them back into the optional `build*` fields of
`DockerImageInfoSchema`. `docker images` cannot emit labels, so this costs a
second `docker image inspect` over the distinct ids; a failure leaves every row
unannotated rather than failing the listing, and an image built before the
labels existed simply carries none.

A build from a carried Dockerfile writes `.workflow`, `.namespace`,
`.dockerfile` and `.context` as the step named them, and `.artifacts` (the
content hash) — what the Image Catalog keys a `carried` entry on — and writes
`.repo` and `.commit` empty, as an upload does, so an image built `FROM` a repo
build is not read back as a version of that repo.

`GET /api/workflow-definitions/by-image` recomputes the derived tag for
build-mode steps with the runtime's own `resolveStepImage`, so a
`mediforce-built:*` or `mediforce-artifacts:*` row still names the workflows and
steps that use it — matching only the stored `image` string would be blind to
exactly the steps that leave it unset.

Because both kinds rebuild on demand, the cron heartbeat deletes the ones
nothing needs any more once a day — no runnable version, agent or live run names
them and they are older than 14 days — with the same `resolveStepImage` scan
deciding what is named. A superseded version made the default again rebuilds
its image on its first run
([docker-image-setup](../guides/docker-image-setup.md#pruning-images-nothing-needs)).

## Uploaded build contexts

An uploaded folder ([docker-image-setup](../guides/docker-image-setup.md#uploading-a-local-folder))
reaches the daemon's builder as an `application/x-tar` body on
`POST /images/build`. It is extracted, not piped: `docker build -` reads a tar
from stdin but applies no `.dockerignore` inside it, so `buildImageFromUpload`
([`docker-image-builder.ts`](../../packages/container-worker/src/docker-image-builder.ts))
unpacks the archive into a `mkdtemp` directory with the host's `tar` and builds
that directory exactly as `buildImageFromRepo` builds a checkout — the same
symlink refusal, the same `finally rm`. The CLI and the Images view have already
left out what the `.dockerignore` excludes; Docker applying it again is what
stops a client's reading of the file from changing the image.

A path that is absolute, climbs out or runs through a symlink is refused three
times: by the platform (`checkBuildContextArchive`), by `tar`'s own defaults,
and by `assertInsideClone`. The build runs under a throwaway
`mediforce-upload-staging:*` tag, moved onto the requested tag only if the daemon
still has none there — **409** (`ImageTagTakenError`) when another upload took
it during the build ([ADR-0022](../adr/0022-image-catalog.md)). The check and
`docker tag` run back to back and synchronously, so no other upload in the same
process can land between them; only a second process tagging on the same daemon
in those milliseconds could. The body is counted as it unpacks and answered
**413** (`BuildContextTooLargeError`) past 100 MiB, for a caller that skipped the
platform's own check.

## Where the container runs

`getDockerSpawnStrategy()` picks one
([`docker-spawn-strategy.ts`](../../packages/agent-runtime/src/plugins/docker-spawn-strategy.ts)):

- **Local** (default) — `docker run` as a child process.
- **Queued** (`REDIS_URL` set) — enqueued to the BullMQ `container-worker`,
  which may run on another machine.
- **Kubernetes** (`SPAWN_MODE=kuber`) — each step is a Job, and its bind mounts
  become mounts of a volume shared with the platform. It cannot build images, so
  a step's image must already be in a registry. A step rides out up to two
  minutes without the Kubernetes API or its own log. Set up by the chart in
  [`deploy/`](../../deploy/README.md).

All write the step's activity log live, as the container produces lines. Which
process does the writing differs — the orchestrator locally and on
Kubernetes, the worker through the queue — so the *format* travels in the job payload (`lineFormat`) rather than
as a callback, and all apply the same `formatAgentLogLine` from `platform-core`.
A build that happens before the container exists is bracketed with `stage`
entries, so a cold image build reads as progress instead of an empty log.

A script step uses `raw`, since its stdout has no event structure. When caller
and worker are on different machines the worker's live writes land on its own
disk, so the queued strategy rebuilds the log from buffered stdout after exit —
that topology cannot stream through a file at all. Whether they share a disk is
settled by measuring: the strategy records the log's size before enqueueing and
rebuilds only if the file did not grow while the job ran. It must not be
inferred from `inputFiles`, which is never empty — a step ships at least its own
`input.json` — so that test rebuilt on every queued run and wrote every entry
twice on the shared-disk topology prod actually uses.

The agent's result envelope is still assembled from buffered stdout after exit;
only the activity log streams.

## Git auth

Cloning uses anonymous HTTPS first, then an SSH deploy key
(`$DEPLOY_KEY_PATH`, default `~/.ssh/deploy_key`) — a public repo needs no
credentials, a private one still reaches its key. A `git@github.com:` ref
tries the key first, as it asks, then anonymous HTTPS; an SSH ref to any other
host uses only the key, having no HTTPS form to derive. When every transport
fails, the error names each one's cause. For HTTPS, `repoAuth` /
`remoteAuth` name a workflow secret holding a token. Secrets are never an
interpolation source and never reach a commit or an audit snapshot.

## Not built

Run-branch GC and retention · automatic merge back to `main` · pushing run
branches to a remote · network restriction on step containers · shallow
worktree clones (full history is kept for audit).
