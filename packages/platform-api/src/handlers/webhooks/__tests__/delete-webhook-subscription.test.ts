import { describe, it, expect } from 'vitest';
import { ForbiddenError, NotFoundError } from '../../../errors';
import { deleteWebhookSubscription } from '../delete-webhook-subscription';
import { seedSubscription, webhookTestWorld } from './fixtures';

describe('deleteWebhookSubscription handler', () => {
  it('deletes the subscription with its queued deliveries', async () => {
    const world = webhookTestWorld();
    await seedSubscription(world, 'acme');
    await world.webhooks.enqueueDeliveries([{
      id: 'del-1', subscriptionId: 'sub-acme', namespace: 'acme', runId: 'run-1', nextAttemptAt: new Date(),
      event: {
        id: 'evt-1', type: 'run.completed', occurredAt: new Date().toISOString(), namespace: 'acme',
        workflow: { name: 'intake', version: '1' }, runId: 'run-1', links: { run: 'https://mediforce.example/api/runs/run-1' },
      },
    }]);

    const { subscription } = await deleteWebhookSubscription({ namespaceHandle: 'acme', id: 'sub-acme' }, world.admin);

    expect(subscription.id).toBe('sub-acme');
    expect(await world.webhooks.getSubscription('sub-acme')).toBeNull();
    expect(await world.webhooks.listDeliveries('acme', { limit: 10 })).toEqual([]);
    expect(await deleteWebhookSubscription({ namespaceHandle: 'acme', id: 'sub-acme' }, world.admin).catch((err: unknown) => err))
      .toBeInstanceOf(NotFoundError);
  });

  it('refuses a member who is not owner or admin', async () => {
    const world = webhookTestWorld();
    await seedSubscription(world, 'acme');
    await expect(deleteWebhookSubscription({ namespaceHandle: 'acme', id: 'sub-acme' }, world.member)).rejects.toThrow(ForbiddenError);
  });
});
