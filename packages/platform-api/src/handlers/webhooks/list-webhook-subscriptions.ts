import { assertCallerIsNamespaceAdmin } from '../../auth';
import type { CallerScope } from '../../repositories/index';
import type { ListWebhookSubscriptionsInput, ListWebhookSubscriptionsOutput } from '../../contract/webhooks';

/** Every webhook subscription of a workspace, newest first, disabled included. Owner/admin only (ADR-0033). */
export async function listWebhookSubscriptions(
  input: ListWebhookSubscriptionsInput,
  scope: CallerScope,
): Promise<ListWebhookSubscriptionsOutput> {
  assertCallerIsNamespaceAdmin(scope.caller, input.namespaceHandle);
  return { subscriptions: await scope.webhooks.listSubscriptions(input.namespaceHandle) };
}
