# `terraform/mediforce` — Terraform module

Wraps the Mediforce Helm chart in a Terraform `helm_release`.

The chart it installs lives at `../../charts/mediforce/` inside this repo;
references resolve correctly when this module is consumed via a TF git
source (`source = "git::...?ref=vX.Y.Z"`) because Terraform extracts the
whole repo into the module cache.

## Example

```hcl
module "mediforce" {
  source = "git::https://github.com/Appsilon/mediforce.git//deploy/terraform/mediforce?ref=vX.Y.Z"

  namespace    = "mediforce"
  release_name = "mediforce"

  image_registry      = "<your-registry>"
  ui_image_repository = "mediforce-ui"
  ui_image_tag        = "vX.Y.Z"

  shared_volume_storage_class = "<a ReadWriteMany class>"

  external_secrets = [
    {
      name = "mediforce-app-secrets"
      data = [
        { secretKey = "PLATFORM_API_KEY",       remoteRef = { key = "dev/mediforce", property = "PLATFORM_API_KEY" } },
        { secretKey = "SECRETS_ENCRYPTION_KEY", remoteRef = { key = "dev/mediforce", property = "SECRETS_ENCRYPTION_KEY" } },
        { secretKey = "AUTH_SECRET",            remoteRef = { key = "dev/mediforce", property = "AUTH_SECRET" } },
      ]
    },
    {
      name = "mediforce-db-credentials"
      data = [
        { secretKey = "DATABASE_URL", remoteRef = { key = "dev/mediforce-db", property = "DATABASE_URL" } },
      ]
    },
  ]

  extra_values = [
    yamlencode({
      config = {
        appBaseUrl = "https://mediforce.example.com"
      }
      database = {
        connectionUrlSecretRef = {
          name = "mediforce-db-credentials"
          key  = "DATABASE_URL"
        }
      }
    }),
  ]
}
```

## Variables

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `namespace` | string | `mediforce` | Kubernetes namespace for the release. |
| `release_name` | string | `mediforce` | Helm release name. |
| `image_registry` | string | `""` | Optional registry prefix (e.g. an ECR account URL). Leave empty to use the repository as-is. |
| `ui_image_repository` | string | `mediforce-ui` | Container image for the Next.js UI. |
| `ui_image_tag` | string | `latest` | Image tag for the UI. |
| `shared_volume_existing_claim` | string | `""` | Existing ReadWriteMany claim to use. Empty creates one. |
| `shared_volume_storage_class` | string | `""` | StorageClass of the created claim; must support ReadWriteMany and map clients to uid/gid 1000. Empty uses the cluster default. |
| `shared_volume_size` | string | `100Gi` | Size of the created claim. EFS ignores it. |
| `external_secrets` | list(object) | `[]` | ExternalSecret resources for app credentials. See chart `values.yaml` `externalSecrets` block for shape. |
| `extra_values` | list(string) | `[]` | Additional Helm values YAML strings (last write wins). |

## Outputs

| Name | Description |
|------|-------------|
| `namespace` | The namespace the release lives in. |
| `release_name` | The Helm release name. |
| `ui_service_url` | In-cluster URL of the UI. |

## Providers

| Name | Version |
|------|---------|
| `hashicorp/helm` | `>= 2.11.0` |
