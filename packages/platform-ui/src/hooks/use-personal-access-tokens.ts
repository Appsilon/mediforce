'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { PersonalAccessTokenView } from '@mediforce/platform-api/contract';
import { mediforce } from '@/lib/mediforce';
import { queryKeys } from '@/lib/query-keys';
import { stopRetryOn4xx } from '@/lib/retry';

export interface UsePersonalAccessTokensResult {
  tokens: PersonalAccessTokenView[];
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
}

/**
 * The signed-in user's personal access tokens (ADR-0032), newest first.
 *
 * ONE-SHOT per ADR-0006 §4 sub-case (a): tokens change through deliberate
 * action — mint and revoke here (each invalidates). `lastUsedAt` moves while
 * the tab is backgrounded, whenever a script uses the token, so focus refetch
 * is on; a settings page nobody is watching is not worth a poll.
 */
export function usePersonalAccessTokens(uid: string): UsePersonalAccessTokensResult {
  const qc = useQueryClient();
  const active = uid !== '';
  const query = useQuery({
    queryKey: queryKeys.personalAccessTokens(active ? uid : '__noop__'),
    queryFn: async () => mediforce.tokens.list(),
    enabled: active,
    refetchOnWindowFocus: true,
    retry: stopRetryOn4xx,
  });

  return {
    tokens: query.data?.tokens ?? [],
    loading: query.isLoading,
    error: query.error instanceof Error ? query.error : null,
    refresh: async () => {
      await qc.invalidateQueries({ queryKey: queryKeys.personalAccessTokens(uid) });
    },
  };
}
