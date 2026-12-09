'use client';

import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { apiFetch } from '@/lib/api-fetch';
import { queryKeys } from '@/lib/query-keys';
import type { ReleaseInfo } from '@/lib/release-info';

const ReleaseInfoSchema = z.object({
  version: z.string().nullable(),
  gitSha: z.string().nullable(),
  gitBranch: z.string().nullable(),
});

async function fetchReleaseInfo(): Promise<ReleaseInfo> {
  const res = await apiFetch('/api/health', { cache: 'no-store', reportErrors: false });
  if (res.ok !== true) throw new Error(`GET /api/health failed: ${res.status}`);
  return ReleaseInfoSchema.parse(await res.json());
}

// The server's version, asked at runtime rather than inlined into the bundle:
// see src/lib/release-info.ts for why an inlined value goes stale.
export function useReleaseInfo(): ReleaseInfo | undefined {
  const query = useQuery({
    queryKey: queryKeys.releaseInfo(),
    queryFn: fetchReleaseInfo,
    staleTime: Infinity,
  });
  return query.data;
}
