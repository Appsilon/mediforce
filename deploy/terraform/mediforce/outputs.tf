output "namespace" {
  value       = var.namespace
  description = "Kubernetes namespace the release was deployed into."
}

output "release_name" {
  value       = helm_release.mediforce.name
  description = "Helm release name."
}

output "ui_service_url" {
  value       = "http://${var.release_name}-ui.${var.namespace}.svc.cluster.local:3000"
  description = "In-cluster URL for the UI service."
}
