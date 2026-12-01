'use client';

import { useQuery } from '@tanstack/react-query';
import type { GetTaskContextOutput } from '@mediforce/platform-api/contract';
import { mediforce } from '@/lib/mediforce';
import { queryKeys } from '@/lib/query-keys';
import { CRITICAL_LIVE_INTERVAL_MS, TERMINAL_STATUSES } from '@/lib/polling-cadence';
import { stopRetryOn4xx } from '@/lib/retry';

/**
 * One task's decision context (`mediforce.tasks.context`) — previous step
 * output, agent output, files, completion schema. The step page reads the
 * same answer a headless caller does.
 *
 * Polling: CRITICAL LIVE (1.5 s) while the run is non-terminal, the cadence
 * the step executions it replaces were polled at; stopped once the run
 * completes or fails, and on any error (PRD §9 rule 4).
 */
export function useTaskContext(taskId: string): {
  data: GetTaskContextOutput | null;
  loading: boolean;
  error: Error | null;
} {
  const query = useQuery({
    queryKey: queryKeys.tasks.context(taskId),
    queryFn: () => mediforce.tasks.context({ taskId }),
    refetchInterval: (current) => {
      if (current.state.error !== null) return false;
      const status = current.state.data?.run.status;
      return status !== undefined && TERMINAL_STATUSES.has(status) ? false : CRITICAL_LIVE_INTERVAL_MS;
    },
    retry: stopRetryOn4xx,
  });

  return {
    data: query.data ?? null,
    loading: query.isPending,
    error: (query.error as Error | null) ?? null,
  };
}
