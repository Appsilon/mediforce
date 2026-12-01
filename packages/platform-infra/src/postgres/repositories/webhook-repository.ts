import { and, asc, desc, eq, inArray, lt, lte, ne, type SQL } from 'drizzle-orm';
import {
  WebhookDeliverySchema,
  WebhookSubscriptionSchema,
  parseRow,
  type ClaimedWebhookDelivery,
  type CreateWebhookSubscriptionRecord,
  type EnqueueWebhookDeliveryRecord,
  type ListWebhookDeliveriesOptions,
  type WebhookAttemptRecord,
  type WebhookDelivery,
  type WebhookRepository,
  type WebhookSubscription,
} from '@mediforce/platform-core';
import type { Database } from '../client';
import { webhookDeliveries, webhookSubscriptions } from '../schema/webhook';
import { decrypt, encrypt } from '../../crypto/secrets-cipher';

type SubscriptionRow = typeof webhookSubscriptions.$inferSelect;
type DeliveryRow = typeof webhookDeliveries.$inferSelect;

function toSubscription(row: SubscriptionRow): WebhookSubscription {
  return parseRow(WebhookSubscriptionSchema, {
    id: row.id,
    namespace: row.namespace,
    url: row.url,
    events: row.events,
    workflowName: row.workflowName,
    enabled: row.enabled,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

function toDelivery(row: DeliveryRow): WebhookDelivery {
  return parseRow(WebhookDeliverySchema, {
    id: row.id,
    subscriptionId: row.subscriptionId,
    namespace: row.namespace,
    runId: row.runId,
    event: row.event,
    status: row.status,
    attempts: row.attempts,
    nextAttemptAt: row.nextAttemptAt.toISOString(),
    lastAttemptAt: row.lastAttemptAt?.toISOString() ?? null,
    lastResponseStatus: row.lastResponseStatus,
    lastError: row.lastError,
    createdAt: row.createdAt.toISOString(),
    deliveredAt: row.deliveredAt?.toISOString() ?? null,
  });
}

/** Postgres store for outbound event webhooks (ADR-0033): subscriptions and the delivery outbox. */
export class PostgresWebhookRepository implements WebhookRepository {
  constructor(private readonly db: Database) {}

  async createSubscription(record: CreateWebhookSubscriptionRecord): Promise<WebhookSubscription> {
    const [row] = await this.db
      .insert(webhookSubscriptions)
      .values({
        id: record.id,
        namespace: record.namespace,
        url: record.url,
        events: [...record.events],
        workflowName: record.workflowName,
        encryptedSigningSecret: encrypt(record.signingSecret),
        enabled: record.enabled,
        createdBy: record.createdBy,
      })
      .returning();
    if (row === undefined) throw new Error('Failed to create webhook subscription');
    return toSubscription(row);
  }

  async getSubscription(id: string): Promise<WebhookSubscription | null> {
    const [row] = await this.db.select().from(webhookSubscriptions).where(eq(webhookSubscriptions.id, id)).limit(1);
    return row === undefined ? null : toSubscription(row);
  }

  async listSubscriptions(namespace: string): Promise<WebhookSubscription[]> {
    const rows = await this.db
      .select()
      .from(webhookSubscriptions)
      .where(eq(webhookSubscriptions.namespace, namespace))
      .orderBy(desc(webhookSubscriptions.createdAt));
    return rows.map(toSubscription);
  }

  async setSubscriptionEnabled(id: string, enabled: boolean, now: Date): Promise<WebhookSubscription | null> {
    const [row] = await this.db
      .update(webhookSubscriptions)
      .set({ enabled, updatedAt: now })
      .where(eq(webhookSubscriptions.id, id))
      .returning();
    return row === undefined ? null : toSubscription(row);
  }

  async deleteSubscription(id: string): Promise<boolean> {
    const rows = await this.db
      .delete(webhookSubscriptions)
      .where(eq(webhookSubscriptions.id, id))
      .returning({ id: webhookSubscriptions.id });
    return rows.length > 0;
  }

  async getSigningSecret(id: string): Promise<string | null> {
    const [row] = await this.db
      .select({ encryptedSigningSecret: webhookSubscriptions.encryptedSigningSecret })
      .from(webhookSubscriptions)
      .where(eq(webhookSubscriptions.id, id))
      .limit(1);
    return row === undefined ? null : decrypt(row.encryptedSigningSecret);
  }

  async enqueueDeliveries(records: readonly EnqueueWebhookDeliveryRecord[]): Promise<void> {
    if (records.length === 0) return;
    await this.db.insert(webhookDeliveries).values(
      records.map((record) => ({
        id: record.id,
        subscriptionId: record.subscriptionId,
        namespace: record.namespace,
        runId: record.runId,
        event: record.event,
        nextAttemptAt: record.nextAttemptAt,
      })),
    );
  }

  /**
   * `FOR UPDATE SKIP LOCKED` plus the lease write in one transaction: a second
   * drainer running at the same moment neither blocks on these rows nor sees
   * them as due afterwards.
   */
  async claimDue(now: Date, leaseUntil: Date, limit: number, runId?: string): Promise<ClaimedWebhookDelivery[]> {
    const conditions: SQL[] = [eq(webhookDeliveries.status, 'pending'), lte(webhookDeliveries.nextAttemptAt, now)];
    if (runId !== undefined) conditions.push(eq(webhookDeliveries.runId, runId));

    const leased = await this.db.transaction(async (tx) => {
      const due = await tx
        .select({ id: webhookDeliveries.id })
        .from(webhookDeliveries)
        .where(and(...conditions))
        .orderBy(asc(webhookDeliveries.createdAt))
        .limit(limit)
        .for('update', { skipLocked: true });
      if (due.length === 0) return [];
      return tx
        .update(webhookDeliveries)
        .set({ nextAttemptAt: leaseUntil })
        .where(inArray(webhookDeliveries.id, due.map((row) => row.id)))
        .returning();
    });
    if (leased.length === 0) return [];

    const subscriptionIds = [...new Set(leased.map((row) => row.subscriptionId))];
    const subscriptions = await this.db
      .select({
        id: webhookSubscriptions.id,
        url: webhookSubscriptions.url,
        encryptedSigningSecret: webhookSubscriptions.encryptedSigningSecret,
      })
      .from(webhookSubscriptions)
      .where(inArray(webhookSubscriptions.id, subscriptionIds));
    const byId = new Map(subscriptions.map((subscription) => [subscription.id, subscription]));

    return leased
      .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime())
      .flatMap((row) => {
        const subscription = byId.get(row.subscriptionId);
        if (subscription === undefined) return [];
        return [{
          delivery: toDelivery(row),
          url: subscription.url,
          signingSecret: decrypt(subscription.encryptedSigningSecret),
        }];
      });
  }

  async recordAttempt(id: string, attempt: WebhookAttemptRecord): Promise<void> {
    await this.db
      .update(webhookDeliveries)
      .set({
        status: attempt.status,
        attempts: attempt.attempts,
        nextAttemptAt: attempt.nextAttemptAt,
        lastAttemptAt: attempt.lastAttemptAt,
        lastResponseStatus: attempt.lastResponseStatus,
        lastError: attempt.lastError,
        deliveredAt: attempt.deliveredAt,
      })
      .where(eq(webhookDeliveries.id, id));
  }

  async listDeliveries(namespace: string, options: ListWebhookDeliveriesOptions): Promise<WebhookDelivery[]> {
    const conditions: SQL[] = [eq(webhookDeliveries.namespace, namespace)];
    if (options.subscriptionId !== undefined) conditions.push(eq(webhookDeliveries.subscriptionId, options.subscriptionId));
    if (options.status !== undefined) conditions.push(eq(webhookDeliveries.status, options.status));
    const rows = await this.db
      .select()
      .from(webhookDeliveries)
      .where(and(...conditions))
      .orderBy(desc(webhookDeliveries.createdAt))
      .limit(options.limit);
    return rows.map(toDelivery);
  }

  async deleteFinishedDeliveries(cutoff: Date): Promise<number> {
    const rows = await this.db
      .delete(webhookDeliveries)
      .where(and(ne(webhookDeliveries.status, 'pending'), lt(webhookDeliveries.createdAt, cutoff)))
      .returning({ id: webhookDeliveries.id });
    return rows.length;
  }
}
