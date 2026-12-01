import { boolean, index, integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import type { WebhookEvent } from '@mediforce/platform-core';
import { workspaces } from './workspace';

/**
 * Outbound event webhooks (ADR-0033, migration 0094): a workspace's
 * subscriptions. `encrypted_signing_secret` is AES-256-GCM ciphertext under
 * `SECRETS_ENCRYPTION_KEY` — unlike a token hash, the plaintext is needed to
 * sign every delivery.
 */
export const webhookSubscriptions = pgTable(
  'webhook_subscriptions',
  {
    id: text('id').primaryKey(),
    namespace: text('namespace')
      .notNull()
      .references(() => workspaces.handle, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    events: text('events').array().notNull(),
    workflowName: text('workflow_name'),
    encryptedSigningSecret: text('encrypted_signing_secret').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    namespaceIdx: index('webhook_subscriptions_namespace_idx').on(table.namespace),
  }),
);

/**
 * The outbox: one row per (event, subscription). Written when the event
 * happens, sent right after the run's status change and retried by the
 * heartbeat until `delivered` or `dead`.
 */
export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: text('id').primaryKey(),
    subscriptionId: text('subscription_id')
      .notNull()
      .references(() => webhookSubscriptions.id, { onDelete: 'cascade' }),
    namespace: text('namespace').notNull(),
    runId: text('run_id').notNull(),
    event: jsonb('event').$type<WebhookEvent>().notNull(),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull(),
    lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }),
    lastResponseStatus: integer('last_response_status'),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
  },
  (table) => ({
    dueIdx: index('webhook_deliveries_due_idx').on(table.status, table.nextAttemptAt),
    namespaceIdx: index('webhook_deliveries_namespace_idx').on(table.namespace, table.createdAt),
    runIdx: index('webhook_deliveries_run_idx').on(table.runId),
  }),
);
