import type {
  ClaimedWebhookDelivery,
  CreateWebhookSubscriptionRecord,
  EnqueueWebhookDeliveryRecord,
  ListWebhookDeliveriesOptions,
  WebhookAttemptRecord,
  WebhookRepository,
} from '../interfaces/webhook-repository';
import type { WebhookDelivery, WebhookSubscription } from '../schemas/webhook';

/**
 * In-memory `WebhookRepository`. Holds the Postgres adapter's behavioural
 * rules: a claim leases the row, deleting a subscription deletes its
 * deliveries, and lists are newest first. Order is insertion order, so rows
 * written in the same millisecond still sort the way they were written.
 */
export class InMemoryWebhookRepository implements WebhookRepository {
  private readonly subscriptions = new Map<string, { subscription: WebhookSubscription; signingSecret: string }>();
  private readonly deliveries = new Map<string, WebhookDelivery>();

  async createSubscription(record: CreateWebhookSubscriptionRecord): Promise<WebhookSubscription> {
    const now = new Date().toISOString();
    const subscription: WebhookSubscription = {
      id: record.id,
      namespace: record.namespace,
      url: record.url,
      events: [...record.events],
      workflowName: record.workflowName,
      enabled: record.enabled,
      createdBy: record.createdBy,
      createdAt: now,
      updatedAt: now,
    };
    this.subscriptions.set(record.id, { subscription, signingSecret: record.signingSecret });
    return subscription;
  }

  async getSubscription(id: string): Promise<WebhookSubscription | null> {
    return this.subscriptions.get(id)?.subscription ?? null;
  }

  async listSubscriptions(namespace: string): Promise<WebhookSubscription[]> {
    return [...this.subscriptions.values()]
      .map((entry) => entry.subscription)
      .filter((subscription) => subscription.namespace === namespace)
      .reverse();
  }

  async setSubscriptionEnabled(id: string, enabled: boolean, now: Date): Promise<WebhookSubscription | null> {
    const entry = this.subscriptions.get(id);
    if (entry === undefined) return null;
    entry.subscription = { ...entry.subscription, enabled, updatedAt: now.toISOString() };
    return entry.subscription;
  }

  async deleteSubscription(id: string): Promise<boolean> {
    const existed = this.subscriptions.delete(id);
    for (const [deliveryId, delivery] of this.deliveries) {
      if (delivery.subscriptionId === id) this.deliveries.delete(deliveryId);
    }
    return existed;
  }

  async getSigningSecret(id: string): Promise<string | null> {
    return this.subscriptions.get(id)?.signingSecret ?? null;
  }

  async enqueueDeliveries(records: readonly EnqueueWebhookDeliveryRecord[]): Promise<void> {
    const now = new Date().toISOString();
    for (const record of records) {
      this.deliveries.set(record.id, {
        id: record.id,
        subscriptionId: record.subscriptionId,
        namespace: record.namespace,
        runId: record.runId,
        event: record.event,
        status: 'pending',
        attempts: 0,
        nextAttemptAt: record.nextAttemptAt.toISOString(),
        lastAttemptAt: null,
        lastResponseStatus: null,
        lastError: null,
        createdAt: now,
        deliveredAt: null,
      });
    }
  }

  async claimDue(now: Date, leaseUntil: Date, limit: number, runId?: string): Promise<ClaimedWebhookDelivery[]> {
    const due = [...this.deliveries.values()]
      .filter((delivery) => delivery.status === 'pending')
      .filter((delivery) => Date.parse(delivery.nextAttemptAt) <= now.getTime())
      .filter((delivery) => runId === undefined || delivery.runId === runId)
      .slice(0, limit);
    const claimed: ClaimedWebhookDelivery[] = [];
    for (const delivery of due) {
      const subscription = this.subscriptions.get(delivery.subscriptionId);
      if (subscription === undefined) continue;
      const leased = { ...delivery, nextAttemptAt: leaseUntil.toISOString() };
      this.deliveries.set(delivery.id, leased);
      claimed.push({ delivery: leased, url: subscription.subscription.url, signingSecret: subscription.signingSecret });
    }
    return claimed;
  }

  async recordAttempt(id: string, attempt: WebhookAttemptRecord): Promise<void> {
    const delivery = this.deliveries.get(id);
    if (delivery === undefined) return;
    this.deliveries.set(id, {
      ...delivery,
      status: attempt.status,
      attempts: attempt.attempts,
      nextAttemptAt: attempt.nextAttemptAt.toISOString(),
      lastAttemptAt: attempt.lastAttemptAt.toISOString(),
      lastResponseStatus: attempt.lastResponseStatus,
      lastError: attempt.lastError,
      deliveredAt: attempt.deliveredAt?.toISOString() ?? null,
    });
  }

  async listDeliveries(namespace: string, options: ListWebhookDeliveriesOptions): Promise<WebhookDelivery[]> {
    return [...this.deliveries.values()]
      .filter((delivery) => delivery.namespace === namespace)
      .filter((delivery) => options.subscriptionId === undefined || delivery.subscriptionId === options.subscriptionId)
      .filter((delivery) => options.status === undefined || delivery.status === options.status)
      .reverse()
      .slice(0, options.limit);
  }

  async deleteFinishedDeliveries(cutoff: Date): Promise<number> {
    let deleted = 0;
    for (const [id, delivery] of this.deliveries) {
      if (delivery.status !== 'pending' && Date.parse(delivery.createdAt) < cutoff.getTime()) {
        this.deliveries.delete(id);
        deleted += 1;
      }
    }
    return deleted;
  }
}
