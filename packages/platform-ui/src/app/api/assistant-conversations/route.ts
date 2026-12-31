import { createRouteAdapter } from '@/lib/route-adapter';
import { ListAssistantConversationsInputSchema } from '@mediforce/platform-api/contract';
import { listAssistantConversations } from '@mediforce/platform-api/handlers';

/**
 * GET /api/assistant-conversations?namespace=&kind=&workflowName=&stepId=&agentId=&cursor=&limit=
 * — the caller's own saved assistant conversations, newest first, no messages.
 */
export const GET = createRouteAdapter(
  ListAssistantConversationsInputSchema,
  (req) => Object.fromEntries(req.nextUrl.searchParams),
  listAssistantConversations,
);
