resource "helm_release" "mediforce" {
  name             = var.release_name
  chart            = "${path.module}/../../charts/mediforce"
  namespace        = var.namespace
  create_namespace = true
  wait             = true
  timeout          = 600

  values = concat(
    [
      yamlencode({
        ui = {
          image = {
            registry   = var.image_registry
            repository = var.ui_image_repository
            tag        = var.ui_image_tag
          }
        }
        sharedVolume = {
          existingClaim = var.shared_volume_existing_claim
          storageClass  = var.shared_volume_storage_class
          size          = var.shared_volume_size
        }
        externalSecrets = var.external_secrets
      }),
    ],
    var.extra_values
  )
}
