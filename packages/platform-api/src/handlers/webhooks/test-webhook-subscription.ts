import { randomUUID } from 'node:crypto';
import { NotFoundError } from '../../errors';
import type { CallerScope } from '../../repositories/index';
import type { TestWebhookSubscriptionInput, TestWebhookSubscriptionOutput } from '../../contract/webhooks';
import { sendWebhook } from '../../services/webhook-events';
import { loadWebhookSubscription } from './_shared';

/**
 * Send one signed `ping` to the subscription's URL now and report what the
 * receiver answered — the way to check a receiver verifies signatures before
 * real events reach it. Not queued and not retried. Works on a disabled
 * subscription too. Owner/admin only.
 */
export async function testWebhookSubscription(
  input: TestWebhookSubscriptionInput,
  scope: CallerScope,
): Promise<TestWebhookSubscriptionOutput> {
  const subscription = await loadWebhookSubscription(scope, input.namespaceHandle, input.id);
  const signingSecret = await scope.webhooks.getSigningSecret(subscription.id);
  if (signingSecret === null) {
    throw new NotFoundError(`No webhook subscription '${input.id}' in workspace '${input.namespaceHandle}'`);
  }
  const now = new Date();
  const result = await sendWebhook({
    url: subscription.url,
    signingSecret,
    event: {
      id: randomUUID(),
      type: 'ping',
      occurredAt: now.toISOString(),
      namespace: subscription.namespace,
      subscriptionId: subscription.id,
    },
    now,
  });
  return { delivered: result.ok, status: result.status, error: result.error };
}
