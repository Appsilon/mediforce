import { describe, it, expect } from 'vitest';
import { ForbiddenError, NotFoundError } from '../../../errors';
import { loadWebhookSubscription } from '../_shared';
import { seedSubscription, webhookTestWorld } from './fixtures';

describe('loadWebhookSubscription', () => {
  it("returns the workspace's own subscription to an admin", async () => {
    const world = webhookTestWorld();
    await seedSubscription(world, 'acme');
    expect((await loadWebhookSubscription(world.admin, 'acme', 'sub-acme')).id).toBe('sub-acme');
  });

  it("404s a missing id and another workspace's id alike", async () => {
    const world = webhookTestWorld();
    await seedSubscription(world, 'beta');
    await expect(loadWebhookSubscription(world.admin, 'acme', 'missing')).rejects.toThrow(NotFoundError);
    await expect(loadWebhookSubscription(world.admin, 'acme', 'sub-beta')).rejects.toThrow(NotFoundError);
  });

  it('refuses a member before looking anything up', async () => {
    const world = webhookTestWorld();
    await seedSubscription(world, 'acme');
    await expect(loadWebhookSubscription(world.member, 'acme', 'sub-acme')).rejects.toThrow(ForbiddenError);
  });
});
