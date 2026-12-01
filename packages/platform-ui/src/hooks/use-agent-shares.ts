'use client';

import { useQuery } from '@tanstack/react-query';
import { mediforce } from '@/lib/mediforce';
import { queryKeys } from '@/lib/query-keys';
import { stopRetryOn4xx } from '@/lib/retry';

export function useAgentShares(agentId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.agentShares(agentId),
    queryFn: async () => (await mediforce.agents.listShares({ id: agentId })).shares,
    retry: stopRetryOn4xx,
    enabled,
  });
}
