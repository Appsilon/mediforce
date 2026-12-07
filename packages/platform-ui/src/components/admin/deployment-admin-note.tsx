'use client';

import { deploymentAdminNote } from '@mediforce/platform-api/contract';
import { useDeploymentAdmins } from '@/hooks/use-deployment-admin';
import { cn } from '@/lib/utils';

/**
 * What stands where a deployment admin's page or link would be, for a user who
 * is not a deployment admin (ADR-0036): the same sentence the API's 403 opens
 * with, so the page and the CLI say whom to ask in the same words.
 */
export function DeploymentAdminNote({ need, className }: { need: string; className?: string }) {
  const { data } = useDeploymentAdmins();
  if (data === undefined) return null;
  return (
    <p className={cn('text-xs text-muted-foreground', className)} data-testid="deployment-admin-note">
      {deploymentAdminNote(need, data.admins)}
    </p>
  );
}
