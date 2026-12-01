import type {
  WebhookDelivery,
  WebhookDeliveryStatus,
  WebhookEvent,
  WebhookEventType,
  WebhookSubscription,
} from '../schemas/webhook';

export interface CreateWebhookSubscriptionRecord {
  readonly id: string;
  readonly namespace: string;
  readonly url: string;
  readonly events: readonly WebhookEventType[];
  readonly workflowName: string | null;
  readonly enabled: boolean;
  readonly createdBy: string;
  /** Plaintext; the store encrypts it at rest. */
  readonly signingSecret: string;
}

export interface EnqueueWebhookDeliveryRecord {
  readonly id: string;
  readonly subscriptionId: string;
  readonly namespace: string;
  readonly runId: string;
  readonly event: WebhookEvent;
  readonly nextAttemptAt: Date;
}

/** A due delivery leased to one drainer, with what it needs to send it. */
export interface ClaimedWebhookDelivery {
  readonly delivery: WebhookDelivery;
  readonly url: string;
  readonly signingSecret: string;
}

export interface WebhookAttemptRecord {
  readonly status: WebhookDeliveryStatus;
  readonly attempts: number;
  readonly nextAttemptAt: Date;
  readonly lastAttemptAt: Date;
  readonly lastResponseStatus: number | null;
  readonly lastError: string | null;
  readonly deliveredAt: Date | null;
}

export interface ListWebhookDeliveriesOptions {
  readonly subscriptionId?: string;
  readonly status?: WebhookDeliveryStatus;
  readonly limit: number;
}

/**
 * Storage for outbound event webhooks (ADR-0033): a workspace's subscriptions
 * and the outbox of deliveries to them.
 */
export interface WebhookRepository {
  createSubscription(record: CreateWebhookSubscriptionRecord): Promise<WebhookSubscription>;
  getSubscription(id: string): Promise<WebhookSubscription | null>;
  /** Every subscription of one workspace, newest first, disabled included. */
  listSubscriptions(namespace: string): Promise<WebhookSubscription[]>;
  /** `null` when no subscription has that id. */
  setSubscriptionEnabled(id: string, enabled: boolean, now: Date): Promise<WebhookSubscription | null>;
  /** Deletes its deliveries with it. `false` when no subscription has that id. */
  deleteSubscription(id: string): Promise<boolean>;
  /** The subscription's signing secret, decrypted; `null` when it does not exist. */
  getSigningSecret(id: string): Promise<string | null>;

  enqueueDeliveries(records: readonly EnqueueWebhookDeliveryRecord[]): Promise<void>;
  /**
   * Lease up to `limit` pending deliveries due at `now` — oldest first, only
   * `runId`'s when given — by pushing their `nextAttemptAt` to `leaseUntil`.
   * A concurrent drainer skips leased rows, so each attempt is made once; a
   * drainer that dies mid-send leaves the row to be retried when the lease ends.
   */
  claimDue(now: Date, leaseUntil: Date, limit: number, runId?: string): Promise<ClaimedWebhookDelivery[]>;
  recordAttempt(id: string, attempt: WebhookAttemptRecord): Promise<void>;
  /** Newest first. */
  listDeliveries(namespace: string, options: ListWebhookDeliveriesOptions): Promise<WebhookDelivery[]>;
  /** Deletes `delivered` and `dead` deliveries created before `cutoff`; returns how many. */
  deleteFinishedDeliveries(cutoff: Date): Promise<number>;
}
