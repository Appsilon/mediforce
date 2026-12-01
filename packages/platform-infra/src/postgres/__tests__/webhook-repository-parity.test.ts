import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { randomBytes } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { WebhookEvent, WebhookRepository } from '@mediforce/platform-core';
import { InMemoryWebhookRepository } from '@mediforce/platform-core/testing';
import { PostgresWebhookRepository } from '../repositories/webhook-repository';
import { workspaces } from '../schema/workspace';
import * as schema from '../schema/index';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = resolve(__dirname, '..', 'migrations');

const DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const skipPg = !DATABASE_URL;

const TEST_KEY = '0'.repeat(64);

function event(runId: string): WebhookEvent {
  return {
    id: `evt-${randomBytes(4).toString('hex')}`,
    type: 'run.completed',
    occurredAt: new Date().toISOString(),
    namespace: 'acme',
    workflow: { name: 'intake', version: '1' },
    runId,
    links: { run: `https://mediforce.example/api/runs/${runId}` },
  };
}

function contract(name: string, factory: () => Promise<WebhookRepository>) {
  describe(`${name} — WebhookRepository contract`, () => {
    let repo: WebhookRepository;

    beforeAll(() => {
      process.env.SECRETS_ENCRYPTION_KEY = TEST_KEY;
    });

    beforeEach(async () => {
      repo = await factory();
    });

    async function subscribe(id: string) {
      return repo.createSubscription({
        id,
        namespace: 'acme',
        url: 'https://hooks.example/mediforce',
        events: ['run.completed', 'task.created'],
        workflowName: null,
        enabled: true,
        createdBy: 'uid-ada',
        signingSecret: `whsec_${id}`,
      });
    }

    it('stores a subscription and hands its signing secret back decrypted', async () => {
      const created = await subscribe('sub-1');
      expect(created).toMatchObject({ id: 'sub-1', events: ['run.completed', 'task.created'], enabled: true });
      expect(await repo.getSigningSecret('sub-1')).toBe('whsec_sub-1');
      expect(await repo.listSubscriptions('acme')).toHaveLength(1);
      expect(await repo.listSubscriptions('other')).toHaveLength(0);
    });

    it('leases a due delivery so a second claim does not see it', async () => {
      await subscribe('sub-1');
      const now = new Date();
      await repo.enqueueDeliveries([
        { id: 'del-1', subscriptionId: 'sub-1', namespace: 'acme', runId: 'run-1', event: event('run-1'), nextAttemptAt: now },
      ]);

      const leaseUntil = new Date(now.getTime() + 120_000);
      const first = await repo.claimDue(now, leaseUntil, 10);
      expect(first).toHaveLength(1);
      expect(first[0]).toMatchObject({ url: 'https://hooks.example/mediforce', signingSecret: 'whsec_sub-1' });
      expect(first[0]?.delivery.nextAttemptAt).toBe(leaseUntil.toISOString());

      expect(await repo.claimDue(now, leaseUntil, 10)).toHaveLength(0);
      expect(await repo.claimDue(new Date(leaseUntil.getTime() + 1), leaseUntil, 10)).toHaveLength(1);
    });

    it('claims only the given run when one is named, and never a delivered row', async () => {
      await subscribe('sub-1');
      const now = new Date();
      await repo.enqueueDeliveries([
        { id: 'del-1', subscriptionId: 'sub-1', namespace: 'acme', runId: 'run-1', event: event('run-1'), nextAttemptAt: now },
        { id: 'del-2', subscriptionId: 'sub-1', namespace: 'acme', runId: 'run-2', event: event('run-2'), nextAttemptAt: now },
      ]);
      await repo.recordAttempt('del-2', {
        status: 'delivered', attempts: 1, nextAttemptAt: now, lastAttemptAt: now, lastResponseStatus: 200, lastError: null, deliveredAt: now,
      });

      expect(await repo.claimDue(now, new Date(now.getTime() + 1000), 10, 'run-2')).toHaveLength(0);
      const claimed = await repo.claimDue(now, new Date(now.getTime() + 1000), 10, 'run-1');
      expect(claimed.map((entry) => entry.delivery.id)).toEqual(['del-1']);

      const delivered = await repo.listDeliveries('acme', { status: 'delivered', limit: 10 });
      expect(delivered).toMatchObject([{ id: 'del-2', attempts: 1, lastResponseStatus: 200 }]);
    });

    it('records a failed attempt as pending, then dead, and never claims a dead row again', async () => {
      await subscribe('sub-1');
      const now = new Date();
      await repo.enqueueDeliveries([
        { id: 'del-1', subscriptionId: 'sub-1', namespace: 'acme', runId: 'run-1', event: event('run-1'), nextAttemptAt: now },
      ]);
      const retryAt = new Date(now.getTime() + 60_000);
      await repo.recordAttempt('del-1', {
        status: 'pending', attempts: 1, nextAttemptAt: retryAt, lastAttemptAt: now, lastResponseStatus: 500, lastError: 'HTTP 500', deliveredAt: null,
      });
      expect(await repo.listDeliveries('acme', { limit: 10 })).toMatchObject([
        { status: 'pending', attempts: 1, nextAttemptAt: retryAt.toISOString(), lastResponseStatus: 500, lastError: 'HTTP 500' },
      ]);

      await repo.recordAttempt('del-1', {
        status: 'dead', attempts: 2, nextAttemptAt: retryAt, lastAttemptAt: retryAt, lastResponseStatus: null, lastError: 'timeout', deliveredAt: null,
      });
      expect(await repo.listDeliveries('acme', { status: 'dead', limit: 10 })).toMatchObject([
        { id: 'del-1', attempts: 2, lastResponseStatus: null, lastError: 'timeout', deliveredAt: null },
      ]);
      const later = new Date(now.getTime() + 48 * 60 * 60 * 1000);
      expect(await repo.claimDue(later, new Date(later.getTime() + 1000), 10)).toHaveLength(0);
    });

    it('prunes finished deliveries created before the cutoff and keeps pending ones', async () => {
      await subscribe('sub-1');
      const now = new Date();
      await repo.enqueueDeliveries(['del-done', 'del-dead', 'del-pending'].map((id) => ({
        id, subscriptionId: 'sub-1', namespace: 'acme', runId: 'run-1', event: event('run-1'), nextAttemptAt: now,
      })));
      const attempt = { attempts: 1, nextAttemptAt: now, lastAttemptAt: now, lastResponseStatus: null, lastError: null };
      await repo.recordAttempt('del-done', { ...attempt, status: 'delivered', deliveredAt: now });
      await repo.recordAttempt('del-dead', { ...attempt, status: 'dead', deliveredAt: null });

      expect(await repo.deleteFinishedDeliveries(new Date(now.getTime() - 60_000))).toBe(0);
      expect(await repo.deleteFinishedDeliveries(new Date(now.getTime() + 60_000))).toBe(2);
      expect((await repo.listDeliveries('acme', { limit: 10 })).map((delivery) => delivery.id)).toEqual(['del-pending']);
    });

    it('deletes deliveries with their subscription', async () => {
      await subscribe('sub-1');
      await repo.enqueueDeliveries([
        { id: 'del-1', subscriptionId: 'sub-1', namespace: 'acme', runId: 'run-1', event: event('run-1'), nextAttemptAt: new Date() },
      ]);
      expect(await repo.deleteSubscription('sub-1')).toBe(true);
      expect(await repo.deleteSubscription('sub-1')).toBe(false);
      expect(await repo.listDeliveries('acme', { limit: 10 })).toHaveLength(0);
    });

    it('toggles a subscription', async () => {
      await subscribe('sub-1');
      expect(await repo.setSubscriptionEnabled('sub-1', false, new Date())).toMatchObject({ enabled: false });
      expect(await repo.setSubscriptionEnabled('missing', false, new Date())).toBeNull();
    });
  });
}

contract('InMemoryWebhookRepository', async () => new InMemoryWebhookRepository());

describe.skipIf(skipPg)('PostgresWebhookRepository', () => {
  const schemaName = `webhooks_${randomBytes(8).toString('hex')}`;
  let adminClient: ReturnType<typeof postgres>;
  let testClient: ReturnType<typeof postgres>;

  beforeAll(async () => {
    adminClient = postgres(DATABASE_URL!, { max: 1, onnotice: () => {} });
    await adminClient.unsafe(`CREATE SCHEMA "${schemaName}"`);
    testClient = postgres(DATABASE_URL!, { max: 4, onnotice: () => {}, connection: { search_path: schemaName } });
    const files = readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith('.sql')).sort();
    for (const file of files) {
      await testClient.unsafe(readFileSync(join(MIGRATIONS_DIR, file), 'utf-8'));
    }
  });

  afterAll(async () => {
    if (testClient) await testClient.end();
    if (adminClient) {
      await adminClient.unsafe(`DROP SCHEMA "${schemaName}" CASCADE`);
      await adminClient.end();
    }
  });

  contract('PostgresWebhookRepository', async () => {
    await testClient.unsafe(
      `TRUNCATE TABLE "${schemaName}"."webhook_deliveries", "${schemaName}"."webhook_subscriptions", "${schemaName}"."workspaces" CASCADE`,
    );
    const db = drizzle(testClient, { schema });
    await db.insert(workspaces).values({ handle: 'acme', type: 'team', displayName: 'Acme' });
    return new PostgresWebhookRepository(db);
  });
});
