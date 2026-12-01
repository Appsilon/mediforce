import { createRouteAdapter } from '@/lib/route-adapter';
import {
  CreateWebhookSubscriptionInputSchema,
  ListWebhookSubscriptionsInputSchema,
} from '@mediforce/platform-api/contract';
import type { CreateWebhookSubscriptionInput } from '@mediforce/platform-api/contract';
import { createWebhookSubscription, listWebhookSubscriptions } from '@mediforce/platform-api/handlers';

interface RouteContext {
  params: Promise<{ handle: string }>;
}

/** GET — every webhook subscription of the workspace, newest first. Owner/admin only (ADR-0033). */
export const GET = createRouteAdapter<
  typeof ListWebhookSubscriptionsInputSchema,
  { namespaceHandle: string },
  unknown,
  RouteContext
>(
  ListWebhookSubscriptionsInputSchema,
  async (_req, ctx) => ({ namespaceHandle: (await ctx.params).handle }),
  listWebhookSubscriptions,
);

/** POST — subscribe a URL to events. The response carries the signing secret exactly once. */
export const POST = createRouteAdapter<
  typeof CreateWebhookSubscriptionInputSchema,
  CreateWebhookSubscriptionInput,
  unknown,
  RouteContext
>(
  CreateWebhookSubscriptionInputSchema,
  async (req, ctx) => {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return { ...body, namespaceHandle: (await ctx.params).handle };
  },
  createWebhookSubscription,
  { successStatus: 201 },
);
