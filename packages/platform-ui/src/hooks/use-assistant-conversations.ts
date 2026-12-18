'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ListAssistantConversationsInput } from '@mediforce/platform-api/contract';
import { mediforce } from '@/lib/mediforce';
import { queryKeys } from '@/lib/query-keys';
import { stopRetryOn4xx } from '@/lib/retry';
import { useViewerIdentity } from '@/hooks/use-viewer-identity';

export type AssistantConversationFilters = Pick<ListAssistantConversationsInput, 'kind' | 'workflowName' | 'stepId' | 'agentId'>;

/** The caller's saved conversations of one assistant, newest first. */
export function useAssistantConversations(namespace: string, filters: AssistantConversationFilters) {
  const { uid } = useViewerIdentity();
  return useQuery({
    queryKey: queryKeys.assistantConversations(namespace, uid ?? '__unauthenticated__', filters),
    // shortcut: first page (50) only, no "load more"; add paging once someone keeps more than that.
    queryFn: async () => (await mediforce.assistant.listConversations({ namespace, ...filters })).conversations,
    enabled: uid !== null,
    retry: stopRetryOn4xx,
  });
}

export function useDeleteAssistantConversation(namespace: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => mediforce.assistant.deleteConversation({ namespace, id }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.assistantConversations(namespace) }),
  });
}

/** Call after a successful ask, so History lists the turn just saved. */
export function useInvalidateAssistantConversations(namespace: string) {
  const queryClient = useQueryClient();
  return () => void queryClient.invalidateQueries({ queryKey: queryKeys.assistantConversations(namespace) });
}
