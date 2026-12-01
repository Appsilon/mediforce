import type { WebhookSubscription } from '@mediforce/platform-core';
import { assertCallerIsNamespaceAdmin } from '../../auth';
import { NotFoundError } from '../../errors';
import type { CallerScope } from '../../repositories/index';

/**
 * Owner/admin gate plus the subscription itself. A subscription of another
 * workspace 404s exactly like a missing one, so ids cannot be probed across
 * workspaces.
 */
export async function loadWebhookSubscription(
  scope: CallerScope,
  namespaceHandle: string,
  id: string,
): Promise<WebhookSubscription> {
  assertCallerIsNamespaceAdmin(scope.caller, namespaceHandle);
  const subscription = await scope.webhooks.getSubscription(id);
  if (subscription === null || subscription.namespace !== namespaceHandle) {
    throw new NotFoundError(`No webhook subscription '${id}' in workspace '${namespaceHandle}'`);
  }
  return subscription;
}
