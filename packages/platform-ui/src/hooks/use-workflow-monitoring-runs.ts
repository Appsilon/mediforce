'use client';

import { useQuery } from '@tanstack/react-query';
import type { StepMonitoringRunView } from '@mediforce/platform-api/contract';
import { mediforce } from '@/lib/mediforce';
import { queryKeys } from '@/lib/query-keys';
import { stopRetryOn4xx } from '@/lib/retry';

/** The runs behind one step's Monitoring numbers, newest first — backs the
 *  Monitoring tab's run list and its CSV export. */
export function useWorkflowMonitoringRuns(params: {
  namespace: string;
  workflowName: string;
  stepId: string;
  version?: number;
  since?: string;
  until?: string;
}): { runs: StepMonitoringRunView[]; loading: boolean } {
  const { namespace, workflowName, stepId, version, since, until } = params;
  const enabled = namespace.length > 0 && workflowName.length > 0 && stepId.length > 0;

  const query = useQuery({
    queryKey: queryKeys.workflowMonitoringRuns(namespace, workflowName, stepId, { version, since, until }),
    queryFn: () => mediforce.workflowMonitoring.runs({ namespace, workflowName, stepId, version, since, until }),
    enabled,
    retry: stopRetryOn4xx,
  });

  return { runs: query.data?.runs ?? [], loading: query.isLoading };
}
