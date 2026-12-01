'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { WebhookDelivery, WebhookSubscription } from '@mediforce/platform-core';
import type {
  CreateWebhookSubscriptionInput,
  CreateWebhookSubscriptionOutput,
  TestWebhookSubscriptionOutput,
} from '@mediforce/platform-api/contract';
import { mediforce } from '@/lib/mediforce';
import { queryKeys } from '@/lib/query-keys';
import { stopRetryOn4xx } from '@/lib/retry';

/** How many of the newest deliveries the settings page shows. */
const RECENT_WEBHOOK_DELIVERIES_LIMIT = 20;

export interface UseWebhookSubscriptionsResult {
  subscriptions: WebhookSubscription[];
  deliveries: WebhookDelivery[];
  loading: boolean;
  error: Error | null;
  deliveriesError: Error | null;
  create: (input: Omit<CreateWebhookSubscriptionInput, 'namespaceHandle'>) => Promise<CreateWebhookSubscriptionOutput>;
  setEnabled: (id: string, enabled: boolean) => Promise<void>;
  remove: (id: string) => Promise<void>;
  sendTest: (id: string) => Promise<TestWebhookSubscriptionOutput>;
}

/**
 * A workspace's outbound event webhook subscriptions and its newest deliveries
 * (ADR-0033).
 *
 * ONE-SHOT per ADR-0006 §4 sub-case (a): subscriptions change through
 * deliberate action here (each mutation invalidates). Deliveries move on their
 * own as runs emit events and the heartbeat retries, so focus refetch is on; a
 * settings page nobody is watching is not worth a poll.
 *
 * `enabled` is the caller's call: only owner/admin may read this, and asking as
 * a plain member would 403 on every render.
 */
export function useWebhookSubscriptions(handle: string, enabled: boolean): UseWebhookSubscriptionsResult {
  const qc = useQueryClient();
  const active = enabled === true && handle !== '';
  const keyHandle = active === true ? handle : '__noop__';

  const subscriptionsQuery = useQuery({
    queryKey: queryKeys.namespaceWebhookSubscriptions(keyHandle),
    queryFn: async () => mediforce.webhookSubscriptions.list({ namespaceHandle: handle }),
    enabled: active,
    refetchOnWindowFocus: true,
    retry: stopRetryOn4xx,
  });

  const deliveriesQuery = useQuery({
    queryKey: queryKeys.namespaceWebhookDeliveries(keyHandle),
    queryFn: async () =>
      mediforce.webhookDeliveries.list({ namespaceHandle: handle, limit: RECENT_WEBHOOK_DELIVERIES_LIMIT }),
    enabled: active,
    refetchOnWindowFocus: true,
    retry: stopRetryOn4xx,
  });

  async function invalidate(): Promise<void> {
    await Promise.all([
      qc.invalidateQueries({ queryKey: queryKeys.namespaceWebhookSubscriptions(handle) }),
      // Deleting a subscription deletes its queued deliveries with it.
      qc.invalidateQueries({ queryKey: queryKeys.namespaceWebhookDeliveries(handle) }),
    ]);
  }

  return {
    subscriptions: subscriptionsQuery.data?.subscriptions ?? [],
    deliveries: deliveriesQuery.data?.deliveries ?? [],
    loading: subscriptionsQuery.isLoading,
    error: subscriptionsQuery.error instanceof Error ? subscriptionsQuery.error : null,
    deliveriesError: deliveriesQuery.error instanceof Error ? deliveriesQuery.error : null,
    create: async (input) => {
      const result = await mediforce.webhookSubscriptions.create({ namespaceHandle: handle, ...input });
      await invalidate();
      return result;
    },
    setEnabled: async (id, nextEnabled) => {
      await mediforce.webhookSubscriptions.update({ namespaceHandle: handle, id, enabled: nextEnabled });
      await invalidate();
    },
    remove: async (id) => {
      await mediforce.webhookSubscriptions.delete({ namespaceHandle: handle, id });
      await invalidate();
    },
    // A ping is sent now and never queued, so there is nothing to refetch.
    sendTest: async (id) => mediforce.webhookSubscriptions.test({ namespaceHandle: handle, id }),
  };
}
