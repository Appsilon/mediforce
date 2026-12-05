'use client';

import { useQuery } from '@tanstack/react-query';
import type { StepMonitoringStatsView } from '@mediforce/platform-api/contract';
import { mediforce } from '@/lib/mediforce';
import { queryKeys } from '@/lib/query-keys';
import { stopRetryOn4xx } from '@/lib/retry';

/** Per-step run count / first-time acceptance rate / mean duration for the
 *  Monitoring tab, within an optional version and date window. */
export function useWorkflowMonitoringStats(params: {
  namespace: string;
  workflowName: string;
  version?: number;
  since?: string;
  until?: string;
}): { steps: StepMonitoringStatsView[]; loading: boolean } {
  const { namespace, workflowName, version, since, until } = params;
  const enabled = namespace.length > 0 && workflowName.length > 0;

  const query = useQuery({
    queryKey: queryKeys.workflowMonitoringStats(namespace, workflowName, { version, since, until }),
    queryFn: () => mediforce.workflowMonitoring.stats({ namespace, workflowName, version, since, until }),
    enabled,
    retry: stopRetryOn4xx,
  });

  return { steps: query.data?.steps ?? [], loading: query.isLoading };
}
