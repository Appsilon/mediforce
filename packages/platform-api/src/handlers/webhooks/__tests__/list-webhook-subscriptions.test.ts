import { describe, it, expect } from 'vitest';
import { ForbiddenError } from '../../../errors';
import { listWebhookSubscriptions } from '../list-webhook-subscriptions';
import { seedSubscription, webhookTestWorld } from './fixtures';

describe('listWebhookSubscriptions handler', () => {
  it("lists the workspace's subscriptions and none of another's", async () => {
    const world = webhookTestWorld();
    await seedSubscription(world, 'acme');
    await seedSubscription(world, 'beta');

    const { subscriptions } = await listWebhookSubscriptions({ namespaceHandle: 'acme' }, world.admin);

    expect(subscriptions.map((subscription) => subscription.id)).toEqual(['sub-acme']);
  });

  it('refuses a member who is not owner or admin', async () => {
    const world = webhookTestWorld();
    await expect(listWebhookSubscriptions({ namespaceHandle: 'acme' }, world.member)).rejects.toThrow(ForbiddenError);
  });
});
