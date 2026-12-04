'use client';

import { useQuery } from '@tanstack/react-query';
import type { StepMonitoringTimelineBucketView } from '@mediforce/platform-api/contract';
import { mediforce } from '@/lib/mediforce';
import { queryKeys } from '@/lib/query-keys';
import { stopRetryOn4xx } from '@/lib/retry';

/** One step's run count / first-time acceptance rate / mean duration per time
 *  bucket, for the Monitoring tab's timeline chart. */
export function useWorkflowMonitoringTimeline(params: {
  namespace: string;
  workflowName: string;
  stepId: string;
  version?: number;
  since?: string;
  until?: string;
  bucketUnit: 'week' | 'month';
}): { buckets: StepMonitoringTimelineBucketView[]; loading: boolean } {
  const { namespace, workflowName, stepId, version, since, until, bucketUnit } = params;
  const enabled = namespace.length > 0 && workflowName.length > 0 && stepId.length > 0;

  const query = useQuery({
    queryKey: queryKeys.workflowMonitoringTimeline(namespace, workflowName, stepId, { version, since, until, bucketUnit }),
    queryFn: () => mediforce.workflowMonitoring.timeline({ namespace, workflowName, stepId, version, since, until, bucketUnit }),
    enabled,
    retry: stopRetryOn4xx,
  });

  return { buckets: query.data?.buckets ?? [], loading: query.isLoading };
}
