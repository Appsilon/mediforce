import { assertCallerIsNamespaceAdmin } from '../../auth';
import type { CallerScope } from '../../repositories/index';
import {
  DEFAULT_WEBHOOK_DELIVERIES_LIMIT,
  type ListWebhookDeliveriesInput,
  type ListWebhookDeliveriesOutput,
} from '../../contract/webhooks';

/**
 * A workspace's webhook deliveries, newest first — pending, delivered and
 * dead, with the last attempt's status and error. Owner/admin only.
 */
export async function listWebhookDeliveries(
  input: ListWebhookDeliveriesInput,
  scope: CallerScope,
): Promise<ListWebhookDeliveriesOutput> {
  assertCallerIsNamespaceAdmin(scope.caller, input.namespaceHandle);
  const deliveries = await scope.webhooks.listDeliveries(input.namespaceHandle, {
    ...(input.subscriptionId === undefined ? {} : { subscriptionId: input.subscriptionId }),
    ...(input.status === undefined ? {} : { status: input.status }),
    limit: input.limit ?? DEFAULT_WEBHOOK_DELIVERIES_LIMIT,
  });
  return { deliveries };
}
