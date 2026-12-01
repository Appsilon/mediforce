import { describe, it, expect } from 'vitest';
import type { WebhookEvent } from '@mediforce/platform-core';
import { ForbiddenError } from '../../../errors';
import { listWebhookDeliveries } from '../list-webhook-deliveries';
import { seedSubscription, webhookTestWorld } from './fixtures';

function event(namespace: string): WebhookEvent {
  return {
    id: `evt-${namespace}`, type: 'run.completed', occurredAt: new Date().toISOString(), namespace,
    workflow: { name: 'intake', version: '1' }, runId: 'run-1', links: { run: 'https://mediforce.example/api/runs/run-1' },
  };
}

describe('listWebhookDeliveries handler', () => {
  it("lists the workspace's deliveries, filtered by status", async () => {
    const world = webhookTestWorld();
    await seedSubscription(world, 'acme');
    await seedSubscription(world, 'beta');
    const now = new Date();
    await world.webhooks.enqueueDeliveries([
      { id: 'del-pending', subscriptionId: 'sub-acme', namespace: 'acme', runId: 'run-1', event: event('acme'), nextAttemptAt: now },
      { id: 'del-dead', subscriptionId: 'sub-acme', namespace: 'acme', runId: 'run-1', event: event('acme'), nextAttemptAt: now },
      { id: 'del-beta', subscriptionId: 'sub-beta', namespace: 'beta', runId: 'run-1', event: event('beta'), nextAttemptAt: now },
    ]);
    await world.webhooks.recordAttempt('del-dead', {
      status: 'dead', attempts: 9, nextAttemptAt: now, lastAttemptAt: now, lastResponseStatus: 503, lastError: 'HTTP 503', deliveredAt: null,
    });

    const all = await listWebhookDeliveries({ namespaceHandle: 'acme' }, world.admin);
    expect(all.deliveries.map((delivery) => delivery.id).sort()).toEqual(['del-dead', 'del-pending']);

    const dead = await listWebhookDeliveries({ namespaceHandle: 'acme', status: 'dead' }, world.admin);
    expect(dead.deliveries).toMatchObject([{ id: 'del-dead', attempts: 9, lastError: 'HTTP 503' }]);
  });

  it('refuses a member who is not owner or admin', async () => {
    const world = webhookTestWorld();
    await expect(listWebhookDeliveries({ namespaceHandle: 'acme' }, world.member)).rejects.toThrow(ForbiddenError);
  });
});
