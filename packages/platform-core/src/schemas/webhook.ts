import { z } from 'zod';

/**
 * Outbound event webhooks (ADR-0033): a workspace subscribes a URL to events,
 * and the platform POSTs a signed, thin payload when one happens — ids and
 * links only, never step output. The receiver pulls the rest with its own
 * personal access token.
 */

export const WebhookEventTypeSchema = z.enum([
  'task.created',
  'task.completed',
  'run.paused',
  'run.completed',
  'run.failed',
  'run.cancelled',
]);

export type WebhookEventType = z.infer<typeof WebhookEventTypeSchema>;

export const WEBHOOK_EVENT_TYPES: readonly WebhookEventType[] = WebhookEventTypeSchema.options;

/** The completion kinds of `POST /api/tasks/:id/complete`, plus `agent_review` for an L3 review of agent output. */
export const WebhookTaskKindSchema = z.enum([
  'verdict',
  'params',
  'verdict-with-params',
  'upload',
  'assignment',
  'rows',
  'agent_review',
]);

export type WebhookTaskKind = z.infer<typeof WebhookTaskKindSchema>;

export const WebhookEventSchema = z.object({
  /** Unique per event; the same id reaches every subscription and every retry (`Mediforce-Event-Id`). */
  id: z.string().min(1),
  type: WebhookEventTypeSchema,
  occurredAt: z.string().datetime(),
  namespace: z.string().min(1),
  workflow: z.object({
    name: z.string().min(1),
    version: z.string().min(1),
  }),
  runId: z.string().min(1),
  /** `task.*` events only. */
  taskId: z.string().min(1).optional(),
  /** `task.*` events only. */
  stepId: z.string().min(1).optional(),
  /** `task.created` only. */
  taskKind: WebhookTaskKindSchema.optional(),
  /** `run.paused` only — `waiting_for_human`, `agent_escalated`, `waiting_for_timer`, … */
  pauseReason: z.string().optional(),
  links: z.object({
    /** `GET` — the task decision context (`task.*` events only). */
    context: z.string().url().optional(),
    /** `POST` — complete the task (`task.*` events only). */
    complete: z.string().url().optional(),
    /** `GET` — the run. */
    run: z.string().url(),
    /** The page a person opens to act on the task (`task.*` events only). */
    taskPage: z.string().url().optional(),
  }),
});

export type WebhookEvent = z.infer<typeof WebhookEventSchema>;

/** What `webhook-subscription test` sends: no run behind it, so a receiver can tell it from a real event. */
export const WebhookPingEventSchema = z.object({
  id: z.string().min(1),
  type: z.literal('ping'),
  occurredAt: z.string().datetime(),
  namespace: z.string().min(1),
  subscriptionId: z.string().min(1),
});

export type WebhookPingEvent = z.infer<typeof WebhookPingEventSchema>;

export const WebhookSubscriptionSchema = z.object({
  id: z.string().min(1),
  namespace: z.string().min(1),
  url: z.string().url(),
  events: z.array(WebhookEventTypeSchema).min(1),
  /** Only events of runs of this workflow; `null` for every workflow in the workspace. */
  workflowName: z.string().min(1).nullable(),
  enabled: z.boolean(),
  createdBy: z.string().min(1),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type WebhookSubscription = z.infer<typeof WebhookSubscriptionSchema>;

/** Every signing secret starts with this, so a leaked one is recognisable. */
export const WEBHOOK_SIGNING_SECRET_PREFIX = 'whsec_';

export const WebhookDeliveryStatusSchema = z.enum(['pending', 'delivered', 'dead']);

export type WebhookDeliveryStatus = z.infer<typeof WebhookDeliveryStatusSchema>;

export const WebhookDeliverySchema = z.object({
  id: z.string().min(1),
  subscriptionId: z.string().min(1),
  namespace: z.string().min(1),
  runId: z.string().min(1),
  event: WebhookEventSchema,
  status: WebhookDeliveryStatusSchema,
  attempts: z.number().int().nonnegative(),
  nextAttemptAt: z.string().datetime(),
  lastAttemptAt: z.string().datetime().nullable(),
  /** HTTP status of the last attempt; `null` when it never got a response. */
  lastResponseStatus: z.number().int().nullable(),
  lastError: z.string().nullable(),
  createdAt: z.string().datetime(),
  deliveredAt: z.string().datetime().nullable(),
});

export type WebhookDelivery = z.infer<typeof WebhookDeliverySchema>;

/** A delivery still failing this long after its event is given up on (`dead`). */
export const WEBHOOK_DELIVERY_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** How long `delivered` and `dead` deliveries stay listable before the heartbeat deletes them. */
export const WEBHOOK_DELIVERY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const FIRST_RETRY_DELAY_MS = 60 * 1000;
const MAX_RETRY_DELAY_MS = 4 * 60 * 60 * 1000;

/**
 * When a delivery that has failed `attempts` times is tried next, or `null`
 * when that would fall past `WEBHOOK_DELIVERY_MAX_AGE_MS` and it goes `dead`.
 * The delay doubles from a minute, capped at four hours. The heartbeat is what
 * retries, so in practice a delay shorter than its interval waits for the next beat.
 */
export function nextWebhookAttemptAt(
  delivery: Pick<WebhookDelivery, 'createdAt'>,
  attempts: number,
  now: Date,
): Date | null {
  const delay = Math.min(FIRST_RETRY_DELAY_MS * 2 ** Math.max(attempts - 1, 0), MAX_RETRY_DELAY_MS);
  const next = new Date(now.getTime() + delay);
  const giveUpAt = Date.parse(delivery.createdAt) + WEBHOOK_DELIVERY_MAX_AGE_MS;
  return next.getTime() > giveUpAt ? null : next;
}
