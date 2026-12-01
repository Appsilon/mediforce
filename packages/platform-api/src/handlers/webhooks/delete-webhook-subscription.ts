import type { CallerScope } from '../../repositories/index';
import type { DeleteWebhookSubscriptionInput, DeleteWebhookSubscriptionOutput } from '../../contract/webhooks';
import { actorFromCaller } from '../_helpers';
import { loadWebhookSubscription } from './_shared';

/** Delete a subscription and every delivery queued for it. Owner/admin only. */
export async function deleteWebhookSubscription(
  input: DeleteWebhookSubscriptionInput,
  scope: CallerScope,
): Promise<DeleteWebhookSubscriptionOutput> {
  const subscription = await loadWebhookSubscription(scope, input.namespaceHandle, input.id);
  await scope.webhooks.deleteSubscription(subscription.id);

  await scope.system.audit.append({
    ...actorFromCaller(scope),
    action: 'webhook_subscription.deleted',
    description: `Webhook subscription to ${subscription.url} deleted in namespace '${input.namespaceHandle}'`,
    timestamp: new Date().toISOString(),
    inputSnapshot: { id: subscription.id },
    outputSnapshot: { url: subscription.url, events: subscription.events },
    basis: 'Webhook subscription deleted via API',
    entityType: 'webhookSubscription',
    entityId: subscription.id,
    namespace: input.namespaceHandle,
  });

  return { subscription };
}
