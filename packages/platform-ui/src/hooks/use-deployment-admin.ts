'use client';

import { useQuery } from '@tanstack/react-query';
import { mediforce } from '@/lib/mediforce';
import { queryKeys } from '@/lib/query-keys';
import { stopRetryOn4xx } from '@/lib/retry';
import type { ListDeploymentAdminsOutput } from '@mediforce/platform-api/contract';
import { useUserMe } from './use-user-me';

/**
 * Whether the signed-in user is a deployment admin (ADR-0036) — the gate on
 * Admin → Infrastructure and the Email status page, and on their links. A
 * selector over `useUserMe()`, like `useNamespaceRole`: no extra fetch.
 */
export function useIsDeploymentAdmin(): { isDeploymentAdmin: boolean; loading: boolean } {
  const query = useUserMe();
  if (query.isLoading) return { isDeploymentAdmin: false, loading: true };
  return { isDeploymentAdmin: query.data?.user.deploymentAdmin === true, loading: false };
}

/** The deployment admins' names and emails, for the note that says whom to ask. */
export function useDeploymentAdmins() {
  return useQuery<ListDeploymentAdminsOutput, Error>({
    queryKey: queryKeys.deploymentAdmins(),
    queryFn: () => mediforce.system.deploymentAdmins(),
    retry: stopRetryOn4xx,
  });
}
