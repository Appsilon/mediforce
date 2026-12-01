import { createRouteAdapter } from '@/lib/route-adapter';
import { ListWebhookDeliveriesInputSchema } from '@mediforce/platform-api/contract';
import type { ListWebhookDeliveriesInput } from '@mediforce/platform-api/contract';
import { listWebhookDeliveries } from '@mediforce/platform-api/handlers';

interface RouteContext {
  params: Promise<{ handle: string }>;
}

/**
 * GET — the workspace's webhook deliveries, newest first. Optional
 * `?subscriptionId=`, `?status=pending|delivered|dead`, `?limit=`. Owner/admin only.
 */
export const GET = createRouteAdapter<
  typeof ListWebhookDeliveriesInputSchema,
  ListWebhookDeliveriesInput,
  unknown,
  RouteContext
>(
  ListWebhookDeliveriesInputSchema,
  async (req, ctx) => {
    const search = req.nextUrl.searchParams;
    const filters: Record<string, string> = {};
    for (const key of ['subscriptionId', 'status', 'limit']) {
      const value = search.get(key);
      if (value !== null) filters[key] = value;
    }
    return { ...filters, namespaceHandle: (await ctx.params).handle };
  },
  listWebhookDeliveries,
);
