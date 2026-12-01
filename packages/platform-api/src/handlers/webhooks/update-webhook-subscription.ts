import { NotFoundError } from '../../errors';
import type { CallerScope } from '../../repositories/index';
import type { UpdateWebhookSubscriptionInput, UpdateWebhookSubscriptionOutput } from '../../contract/webhooks';
import { actorFromCaller } from '../_helpers';
import { loadWebhookSubscription } from './_shared';

/**
 * Enable or disable a subscription. A disabled subscription gets no new
 * deliveries; ones already queued are still sent. Owner/admin only.
 */
export async function updateWebhookSubscription(
  input: UpdateWebhookSubscriptionInput,
  scope: CallerScope,
): Promise<UpdateWebhookSubscriptionOutput> {
  const before = await loadWebhookSubscription(scope, input.namespaceHandle, input.id);
  const now = new Date();
  const subscription = await scope.webhooks.setSubscriptionEnabled(input.id, input.enabled, now);
  if (subscription === null) {
    throw new NotFoundError(`No webhook subscription '${input.id}' in workspace '${input.namespaceHandle}'`);
  }

  await scope.system.audit.append({
    ...actorFromCaller(scope),
    action: input.enabled === true ? 'webhook_subscription.enabled' : 'webhook_subscription.disabled',
    description: `Webhook subscription to ${subscription.url} ${input.enabled === true ? 'enabled' : 'disabled'}`,
    timestamp: now.toISOString(),
    inputSnapshot: { enabled: before.enabled },
    outputSnapshot: { enabled: subscription.enabled },
    basis: 'Webhook subscription updated via API',
    entityType: 'webhookSubscription',
    entityId: subscription.id,
    namespace: input.namespaceHandle,
  });

  return { subscription };
}
