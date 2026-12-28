# `deploy/` — Kubernetes deployment artifacts

Self-contained Helm chart and Terraform module for deploying Mediforce on
Kubernetes. Versioned in lockstep with the application via the repo's
git tags.

## Layout

```
deploy/
├── charts/mediforce/        Helm chart (UI, step Jobs, heartbeat)
├── terraform/mediforce/     Terraform wrapper around the chart
└── docker/                  Layered Dockerfile.k8s + build/push instructions
```

## Consuming the Helm chart directly

The chart is published from this repo's git history — no OCI registry, no
Helm repo. Reference it by cloning the repo or pulling a specific tag:

```bash
git clone --depth 1 --branch vX.Y.Z https://github.com/Appsilon/mediforce.git
helm install mediforce ./mediforce/deploy/charts/mediforce \
  --namespace mediforce \
  --create-namespace \
  --values your-values.yaml
```

See [`charts/mediforce/values.yaml`](charts/mediforce/values.yaml) for the
full list of configurable values (image refs, secrets, database connection,
sign-in, shared volume, etc.).

## Consuming the Terraform module

The Terraform module wraps the chart in a `helm_release`. Pin to a tag and pass
values through Terraform:

```hcl
module "mediforce" {
  source = "git::https://github.com/Appsilon/mediforce.git//deploy/terraform/mediforce?ref=vX.Y.Z"

  namespace    = "mediforce"
  release_name = "mediforce"

  image_registry      = "<your-registry>"
  ui_image_repository = "mediforce-ui"
  ui_image_tag        = "vX.Y.Z"

  shared_volume_storage_class = "<a ReadWriteMany class>"

  external_secrets = [ /* ExternalSecret bindings */ ]
  extra_values     = [ /* additional Helm values YAML strings */ ]
}
```

See [`terraform/mediforce/README.md`](terraform/mediforce/README.md) for the
full variable reference.

## Building the UI image for K8s

The Mediforce UI image used by the chart layers `apps/` over the upstream
`packages/platform-ui/Dockerfile` so the workflow engine can resolve plugin
skills at runtime via `MEDIFORCE_ROOT`. See
[`docker/README.md`](docker/README.md) for the two-stage build and the
reasoning behind it.

## Versioning

The Helm chart, the Terraform module, and the application source are tagged
together. To consume a specific version, pin the git ref (`?ref=vX.Y.Z`)
when sourcing the Terraform module or check out the tag before
`helm install`.

`deploy/` lives under the same CI as the rest of the repo, but the deploy
workflows (`deploy-staging`, `deploy-production`) ignore changes scoped to
`deploy/**` to avoid auto-deploys on infra-only commits.

## How steps run

The UI starts each agent or script step as a Kubernetes Job (`SPAWN_MODE=kuber`)
and there is no container worker or Redis. A step sees the same paths as under
Docker: each `docker run -v` mount becomes a `subPath` mount of one
ReadWriteMany volume that the UI writes to as well.

What that asks of the cluster:

- **A ReadWriteMany volume that maps every client to uid/gid 1000**, such as an
  EFS access point. Steps run as uid 1000 and the UI as root, and both write to
  the same workspaces.
- **Prebuilt step images** in a registry the nodes can pull from. A step with a
  `repo` or inline Dockerfile fails with a message saying so, and the image pages
  cannot list or build images, because both need a Docker daemon.
- **A network plugin that enforces NetworkPolicy**, for code evaluators. They
  run without a network, and refuse to start on a cluster that leaves it open.

A Job left behind by a UI restart is replaced when the step is retried. Finished
Jobs are removed after five minutes.

The code is in
[`kubernetes-job-spawn-strategy.ts`](../packages/agent-runtime/src/plugins/kubernetes-job-spawn-strategy.ts).

## Sign-in

Set `config.appBaseUrl`, put `AUTH_SECRET` in the app Secret, and pick providers
under `auth` in the values. For OIDC, register
`<appBaseUrl>/api/auth/callback/customer-sso` as the callback URL.
