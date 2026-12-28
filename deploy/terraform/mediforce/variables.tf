# =============================================================================
# Identity
# =============================================================================

variable "namespace" {
  type        = string
  default     = "mediforce"
  description = "Kubernetes namespace for the mediforce release."
}

variable "release_name" {
  type        = string
  default     = "mediforce"
  description = "Helm release name."
}

# =============================================================================
# Images
# =============================================================================

variable "image_registry" {
  type        = string
  default     = ""
  description = "Optional registry prefix (e.g. an ECR account URL). Leave empty to use the repository as-is."
}

variable "ui_image_repository" {
  type        = string
  default     = "mediforce-ui"
  description = "Container image for the Next.js UI."
}

variable "ui_image_tag" {
  type        = string
  default     = "latest"
  description = "Image tag for the UI."
}

# =============================================================================
# Storage
# =============================================================================

variable "shared_volume_existing_claim" {
  type        = string
  default     = ""
  description = "Existing ReadWriteMany claim for workspaces and step files. Empty creates one."
}

variable "shared_volume_storage_class" {
  type        = string
  default     = ""
  description = "StorageClass of the created claim. It must support ReadWriteMany and map every client to uid/gid 1000 (e.g. an EFS access point). Empty uses the cluster default."
}

variable "shared_volume_size" {
  type        = string
  default     = "100Gi"
  description = "Size of the created claim. EFS ignores it."
}

# =============================================================================
# Secrets — ExternalSecret mappings
# =============================================================================

variable "external_secrets" {
  type = list(object({
    name               = string
    refreshInterval    = optional(string, "1h")
    clusterSecretStore = optional(string, "aws-secrets-manager")
    data = list(object({
      secretKey = string
      remoteRef = object({
        key      = string
        property = optional(string)
      })
    }))
  }))
  default     = []
  description = "ExternalSecret resources for app credentials (PLATFORM_API_KEY, SECRETS_ENCRYPTION_KEY, AUTH_SECRET, OIDC client, LLM keys, etc.)."
}

# =============================================================================
# Pass-through values overrides
# =============================================================================

variable "extra_values" {
  type        = list(string)
  default     = []
  description = "Additional Helm values YAML strings (last write wins)."
}
