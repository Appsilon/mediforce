import { z } from 'zod';
import { NamespaceHandleSchema } from './namespace-handle';
import {
  WebhookDeliverySchema,
  WebhookDeliveryStatusSchema,
  WebhookEventTypeSchema,
  WebhookSubscriptionSchema,
} from '@mediforce/platform-core';

/**
 * Outbound event webhooks (ADR-0033). Every operation is workspace owner/admin
 * only. The signing secret appears in exactly one response — `create`'s.
 */

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * `https:` anywhere; plain `http:` only to this machine, for local development.
 * The platform POSTs to the URL from inside the deployment, so an unencrypted
 * hop would carry the signature and event over the open network.
 */
export function isAllowedWebhookUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.username !== '' || url.password !== '') return false;
  if (url.protocol === 'https:') return true;
  return url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname);
}

export const WebhookUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine(isAllowedWebhookUrl, 'url must be https:// (http:// is allowed for localhost only), without credentials');

export const ListWebhookSubscriptionsInputSchema = z.object({ namespaceHandle: NamespaceHandleSchema }).strict();

export const ListWebhookSubscriptionsOutputSchema = z.object({
  subscriptions: z.array(WebhookSubscriptionSchema),
});

export type ListWebhookSubscriptionsInput = z.infer<typeof ListWebhookSubscriptionsInputSchema>;
export type ListWebhookSubscriptionsOutput = z.infer<typeof ListWebhookSubscriptionsOutputSchema>;

export const CreateWebhookSubscriptionInputSchema = z
  .object({
    namespaceHandle: NamespaceHandleSchema,
    url: WebhookUrlSchema,
    events: z
      .array(WebhookEventTypeSchema)
      .min(1)
      .refine((events) => new Set(events).size === events.length, 'events must not repeat'),
    /** Only runs of this workflow. Omitted, every workflow in the workspace. */
    workflowName: z.string().trim().min(1).optional(),
  })
  .strict();

export const CreateWebhookSubscriptionOutputSchema = z.object({
  subscription: WebhookSubscriptionSchema,
  /** `whsec_…`, returned exactly once. Verify `Mediforce-Signature` with it. */
  signingSecret: z.string(),
});

export type CreateWebhookSubscriptionInput = z.infer<typeof CreateWebhookSubscriptionInputSchema>;
export type CreateWebhookSubscriptionOutput = z.infer<typeof CreateWebhookSubscriptionOutputSchema>;

export const UpdateWebhookSubscriptionInputSchema = z
  .object({
    namespaceHandle: NamespaceHandleSchema,
    id: z.string().min(1),
    enabled: z.boolean(),
  })
  .strict();

export const UpdateWebhookSubscriptionOutputSchema = z.object({ subscription: WebhookSubscriptionSchema });

export type UpdateWebhookSubscriptionInput = z.infer<typeof UpdateWebhookSubscriptionInputSchema>;
export type UpdateWebhookSubscriptionOutput = z.infer<typeof UpdateWebhookSubscriptionOutputSchema>;

export const DeleteWebhookSubscriptionInputSchema = z
  .object({ namespaceHandle: NamespaceHandleSchema, id: z.string().min(1) })
  .strict();

/** Echoes the deleted subscription. Its pending deliveries are deleted with it. */
export const DeleteWebhookSubscriptionOutputSchema = z.object({ subscription: WebhookSubscriptionSchema });

export type DeleteWebhookSubscriptionInput = z.infer<typeof DeleteWebhookSubscriptionInputSchema>;
export type DeleteWebhookSubscriptionOutput = z.infer<typeof DeleteWebhookSubscriptionOutputSchema>;

export const TestWebhookSubscriptionInputSchema = z
  .object({ namespaceHandle: NamespaceHandleSchema, id: z.string().min(1) })
  .strict();

/** The result of one signed `ping`, sent now and not retried. */
export const TestWebhookSubscriptionOutputSchema = z.object({
  delivered: z.boolean(),
  /** HTTP status the receiver answered with; `null` when it never answered. */
  status: z.number().int().nullable(),
  error: z.string().nullable(),
});

export type TestWebhookSubscriptionInput = z.infer<typeof TestWebhookSubscriptionInputSchema>;
export type TestWebhookSubscriptionOutput = z.infer<typeof TestWebhookSubscriptionOutputSchema>;

export const DEFAULT_WEBHOOK_DELIVERIES_LIMIT = 50;
export const MAX_WEBHOOK_DELIVERIES_LIMIT = 200;

export const ListWebhookDeliveriesInputSchema = z
  .object({
    namespaceHandle: NamespaceHandleSchema,
    subscriptionId: z.string().min(1).optional(),
    status: WebhookDeliveryStatusSchema.optional(),
    limit: z.coerce.number().int().min(1).max(MAX_WEBHOOK_DELIVERIES_LIMIT).optional(),
  })
  .strict();

export const ListWebhookDeliveriesOutputSchema = z.object({
  /** Newest first. */
  deliveries: z.array(WebhookDeliverySchema),
});

export type ListWebhookDeliveriesInput = z.infer<typeof ListWebhookDeliveriesInputSchema>;
export type ListWebhookDeliveriesOutput = z.infer<typeof ListWebhookDeliveriesOutputSchema>;
