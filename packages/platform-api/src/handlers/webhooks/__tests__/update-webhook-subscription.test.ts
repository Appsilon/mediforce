import { describe, it, expect } from 'vitest';
import { ForbiddenError, NotFoundError } from '../../../errors';
import { updateWebhookSubscription } from '../update-webhook-subscription';
import { seedSubscription, webhookTestWorld } from './fixtures';

describe('updateWebhookSubscription handler', () => {
  it('disables and re-enables a subscription, auditing each', async () => {
    const world = webhookTestWorld();
    await seedSubscription(world, 'acme');

    const disabled = await updateWebhookSubscription({ namespaceHandle: 'acme', id: 'sub-acme', enabled: false }, world.admin);
    expect(disabled.subscription.enabled).toBe(false);
    const enabled = await updateWebhookSubscription({ namespaceHandle: 'acme', id: 'sub-acme', enabled: true }, world.admin);
    expect(enabled.subscription.enabled).toBe(true);

    const actions = (await world.audit.getByEntity('webhookSubscription', 'sub-acme')).map((entry) => entry.action);
    expect(actions.sort()).toEqual(['webhook_subscription.disabled', 'webhook_subscription.enabled']);
  });

  it("404s another workspace's subscription named under the caller's own workspace", async () => {
    const world = webhookTestWorld();
    await seedSubscription(world, 'beta');
    await expect(
      updateWebhookSubscription({ namespaceHandle: 'acme', id: 'sub-beta', enabled: false }, world.admin),
    ).rejects.toThrow(NotFoundError);
  });

  it('refuses a member who is not owner or admin', async () => {
    const world = webhookTestWorld();
    await seedSubscription(world, 'acme');
    await expect(
      updateWebhookSubscription({ namespaceHandle: 'acme', id: 'sub-acme', enabled: false }, world.member),
    ).rejects.toThrow(ForbiddenError);
  });
});
