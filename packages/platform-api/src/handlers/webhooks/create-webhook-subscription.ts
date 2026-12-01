import { randomUUID } from 'node:crypto';
import { assertCallerIsNamespaceAdmin } from '../../auth';
import type { CallerScope } from '../../repositories/index';
import type { CreateWebhookSubscriptionInput, CreateWebhookSubscriptionOutput } from '../../contract/webhooks';
import { mintWebhookSigningSecret } from '../../services/webhook-events';
import { actorFromCaller } from '../_helpers';

/**
 * Subscribe a URL to a workspace's events (ADR-0033). Owner/admin only. The
 * signing secret is minted here and returned once; the store keeps it
 * encrypted because every delivery is signed with it. The audit records the
 * URL and events, never the secret.
 */
export async function createWebhookSubscription(
  input: CreateWebhookSubscriptionInput,
  scope: CallerScope,
): Promise<CreateWebhookSubscriptionOutput> {
  assertCallerIsNamespaceAdmin(scope.caller, input.namespaceHandle);

  const actor = actorFromCaller(scope);
  const signingSecret = mintWebhookSigningSecret();
  const subscription = await scope.webhooks.createSubscription({
    id: randomUUID(),
    namespace: input.namespaceHandle,
    url: input.url,
    events: input.events,
    workflowName: input.workflowName ?? null,
    enabled: true,
    createdBy: actor.actorId,
    signingSecret,
  });

  await scope.system.audit.append({
    ...actor,
    action: 'webhook_subscription.created',
    description: `Webhook subscription to ${subscription.url} created in namespace '${input.namespaceHandle}'`,
    timestamp: subscription.createdAt,
    inputSnapshot: { url: input.url, events: input.events, workflowName: input.workflowName ?? null },
    outputSnapshot: { id: subscription.id },
    basis: 'Webhook subscription created via API',
    entityType: 'webhookSubscription',
    entityId: subscription.id,
    namespace: input.namespaceHandle,
  });

  return { subscription, signingSecret };
}
