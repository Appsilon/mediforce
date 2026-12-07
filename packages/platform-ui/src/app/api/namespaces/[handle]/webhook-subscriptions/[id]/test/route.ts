import { createRouteAdapter } from '@/lib/route-adapter';
import { TestWebhookSubscriptionInputSchema } from '@mediforce/platform-api/contract';
import type { TestWebhookSubscriptionInput } from '@mediforce/platform-api/contract';
import { testWebhookSubscription } from '@mediforce/platform-api/handlers';

interface RouteContext {
  params: Promise<{ handle: string; id: string }>;
}

/** POST — send one signed `ping` to the subscription's URL now and report the answer. Owner/admin only. */
export const POST = createRouteAdapter<
  typeof TestWebhookSubscriptionInputSchema,
  TestWebhookSubscriptionInput,
  unknown,
  RouteContext
>(
  TestWebhookSubscriptionInputSchema,
  async (_req, ctx) => {
    const { handle, id } = await ctx.params;
    return { namespaceHandle: handle, id };
  },
  testWebhookSubscription,
);
