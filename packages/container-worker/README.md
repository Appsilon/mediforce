# @mediforce/container-worker

BullMQ worker that runs container steps off the request path. **Activated by
`REDIS_URL`** — unset, the platform spawns containers locally in-process and
this package is never loaded.

That switch is the whole point: a single-box development setup needs no Redis
and no worker, while a deployment that has them gets queued execution without
any workflow or plugin changing. `agent-runtime`'s `QueuedDockerSpawnStrategy`
enqueues a job (`src/queue-client.ts`); this worker runs the container, streams
progress back, and returns the output envelope — the same contract as a local
spawn. It also fronts the host daemon over HTTP: listing, builds, uploads,
pulls and probes.

Where it sits in step execution, its mounts and log streaming:
[`docs/reference/container-steps.md`](../../docs/reference/container-steps.md#where-the-container-runs).
Redis capacity, payload sizing, alerts and recovery:
[`docs/guides/redis-operations.md`](../../docs/guides/redis-operations.md).
Building, uploading and pulling images as a user does it:
[`docs/guides/docker-image-setup.md`](../../docs/guides/docker-image-setup.md).

## Rules

**Jobs must be idempotent.** BullMQ retries. A job that half-committed its
effects and re-ran duplicates work — for a workflow step, the audit trail.

**Payload schemas are a cross-process contract.** Platform and worker deploy
separately and briefly run different versions: change `src/schemas.ts`
additively. The build, upload and pull bodies (`BuildImageRequestSchema`,
`BuildUploadedImageRequestSchema`, `PullImageRequestSchema`) live in
`platform-core`, because the platform also builds in-process when the daemon is
local, and one shape stops the two paths drifting on a field.

**The worker must never lag the platform.** A worker ahead is safe: it writes
result keys only when the job says the caller reads them
(`payloadKeysSupported`; an `inputFilesKey` alone vouches only for output
files), otherwise it answers the old inline shape. A platform ahead is not: the
old worker's schema strips key fields it does not know and runs the container
with no prompt or no input files, exiting 0. So a live worker advertises
prompt-by-key support in a short-TTL Redis key, and a caller keeps an oversized
prompt inline until it sees it. Both deploy scripts bring `container-worker` up
in its own `up -d` first — keep that ordering.

**Bulk payloads never ride inside a job.** `src/file-payload-store.ts` moves
workspace files always, and stdin/stdout/stderr past `TEXT_INLINE_MAX_BYTES`
(64 KiB), to their own keys; the caller deletes them when the job settles, a
TTL covers a caller that died. Keep new large fields out of job data and
results the same way; anything over `JOB_DATA_MAX_BYTES` (256 KiB) is refused
before Redis. Why: [redis-operations](../../docs/guides/redis-operations.md#what-keeps-redis-small).

**Nothing in a job payload can be a function.** The job crosses Redis as JSON;
behaviour travels as a name resolved against a shared module (`lineFormat` →
`formatAgentLogLine` in `platform-core`). A dropped callback is silent: the
worker alone watches the container, so the step's log stays empty.

**Host paths in a job must resolve on the worker.** The platform writes
`/engine`, carried artifacts, the skills cache and agent Skills under the
system temp dir and passes only paths, so both compose files bind-mount
`/tmp:/tmp` into platform and worker; `/workspace` and `/output` live under
`MEDIFORCE_DATA_DIR`, mounted at the same host path. Shipping them over Redis
to a worker on another host is not built.

**Routes that act on the daemon carry the shared secret.** Reads (`/health`,
`/images`, `/disk`, `GET /images/:image/history`) are open. Anything that
deletes, starts a probe container (`/capabilities`, `/command-check`), builds or
pulls requires `X-Worker-Secret` once `CONTAINER_WORKER_SECRET` is set; the
platform sends the same value. A new acting route goes behind it too.

**The worker's Docker CLI has its own credentials** — `DOCKER_CONFIG_DIR`
mounted at `/root/.docker`, never the host user's `~/.docker`
([private registries](../../docs/guides/docker-image-setup.md#pulling-a-registry-image)).

**An uploaded context is extracted, not piped.** `docker build -` applies no
`.dockerignore` inside a tar; unpacking and building the directory is what keeps
Docker's own reading of the file authoritative. Path checks, tag race and size
limit: [container-steps](../../docs/reference/container-steps.md#uploaded-build-contexts).

## Testing

Vitest covers the pieces with real logic. The queue round trip is proven by the
container runs it serves; `queue-client.test.ts` mocks BullMQ only to pin the
two bounds an outage taught us — retention and the job-size ceiling.
