# Mediforce K8s images

`Dockerfile.k8s` produces the Mediforce UI image used by the Helm chart in
[`deploy/charts/mediforce/`](../charts/mediforce/). It's a thin layer over
the upstream `packages/platform-ui/Dockerfile` that bakes the `apps/` tree
into the image so the workflow engine can resolve plugin skills at runtime
via `MEDIFORCE_ROOT`.

Migrations run from the same image, in an init container. The chart does not
need the worker image unless `worker.enabled` is set.

## Source Dockerfiles

| Image | Build step 1 (upstream) | Build step 2 (k8s wrapper) |
|-------|-------------------------------|-------------------------------|
| `mediforce-ui` | `packages/platform-ui/Dockerfile` → `mediforce-ui-upstream:tag` | `deploy/docker/Dockerfile.k8s` → final image |

## Build

From the mediforce repo root:

```bash
# 1. UI — upstream image
docker build --platform linux/amd64 \
  -f packages/platform-ui/Dockerfile \
  -t mediforce-ui-upstream:vX.Y.Z \
  .

# 2. UI — k8s wrapper (bakes apps/ into the image)
docker build --platform linux/amd64 \
  -f deploy/docker/Dockerfile.k8s \
  --build-arg BASE_IMAGE=mediforce-ui-upstream:vX.Y.Z \
  -t <REGISTRY>/mediforce-ui:vX.Y.Z \
  .
```

Substitute `<REGISTRY>` with the destination container registry (e.g. an
ECR URL like `123456789012.dkr.ecr.eu-west-1.amazonaws.com/...` or a Docker
Hub namespace).

## Why the UI build has two stages

The upstream `packages/platform-ui/Dockerfile` runner stage does **not** carry
`apps/*/plugins/*/skills/`, but the workflow engine resolves skills
directories from disk at runtime via `MEDIFORCE_ROOT`
([base-container-agent-plugin.ts](https://github.com/Appsilon/mediforce/blob/main/packages/agent-runtime/src/plugins/base-container-agent-plugin.ts)).

Upstream's `docker-compose.prod.yml` works around this gap by
host-bind-mounting the whole repo source at runtime (`.:/repo:ro`,
`MEDIFORCE_ROOT=/repo`). That pattern does not translate to Kubernetes —
there is no host source tree to mount.

`Dockerfile.k8s` extends the upstream image with `COPY apps/ /app/apps/`
and sets `MEDIFORCE_ROOT=/app`. Skills get baked into the image at build
time; changing a skill requires an image rebuild and tag bump.

If the upstream Dockerfile eventually folds the equivalent `COPY apps/`
into its own runner stage, this wrapper becomes unnecessary and the build
collapses back to a single stage.

## Push

```bash
# Authenticate to the destination registry (example: AWS ECR)
aws ecr get-login-password --region <REGION> \
  | docker login --username AWS --password-stdin <REGISTRY>

docker push <REGISTRY>/mediforce-ui:vX.Y.Z
```

## Public URL

The image carries a placeholder for `NEXT_PUBLIC_APP_URL`, which its entrypoint
replaces at start with the value the chart sets from `config.appBaseUrl`. One
image therefore serves every environment.

## Step images

Steps that name no image use `mediforce-golden-image` (agents) or
`mediforce-node` (JavaScript). Nobody publishes these, so build and push them,
and point `steps.imagePrefix` at the registry:

```bash
docker build --platform linux/amd64 -t <REGISTRY>/mediforce-golden-image:latest \
  -f packages/agent-runtime/container/Dockerfile.base packages/agent-runtime/container
docker build --platform linux/amd64 -t <REGISTRY>/mediforce-node:latest \
  -f packages/agent-runtime/container/Dockerfile.node packages/agent-runtime/container
```

`scripts/rebuild-docker-images.sh` lists the images the example apps need.

Steps run as uid 1000 with a read-only root filesystem and a writable `/tmp`,
and their images must be in a registry the cluster can pull from. An image that
keeps its tools under `/root` will not work; `Dockerfile.base` in
`packages/agent-runtime/container` does.
