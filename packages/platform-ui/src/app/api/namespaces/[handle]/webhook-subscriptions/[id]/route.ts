import { createRouteAdapter } from '@/lib/route-adapter';
import {
  DeleteWebhookSubscriptionInputSchema,
  UpdateWebhookSubscriptionInputSchema,
} from '@mediforce/platform-api/contract';
import type { DeleteWebhookSubscriptionInput, UpdateWebhookSubscriptionInput } from '@mediforce/platform-api/contract';
import { deleteWebhookSubscription, updateWebhookSubscription } from '@mediforce/platform-api/handlers';

interface RouteContext {
  params: Promise<{ handle: string; id: string }>;
}

/** PATCH — enable or disable a subscription. Owner/admin only. */
export const PATCH = createRouteAdapter<
  typeof UpdateWebhookSubscriptionInputSchema,
  UpdateWebhookSubscriptionInput,
  unknown,
  RouteContext
>(
  UpdateWebhookSubscriptionInputSchema,
  async (req, ctx) => {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const { handle, id } = await ctx.params;
    return { ...body, namespaceHandle: handle, id };
  },
  updateWebhookSubscription,
);

/** DELETE — delete a subscription and its queued deliveries. Owner/admin only. */
export const DELETE = createRouteAdapter<
  typeof DeleteWebhookSubscriptionInputSchema,
  DeleteWebhookSubscriptionInput,
  unknown,
  RouteContext
>(
  DeleteWebhookSubscriptionInputSchema,
  async (_req, ctx) => {
    const { handle, id } = await ctx.params;
    return { namespaceHandle: handle, id };
  },
  deleteWebhookSubscription,
);
