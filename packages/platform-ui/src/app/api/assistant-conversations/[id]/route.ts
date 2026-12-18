import type { NextRequest } from 'next/server';
import { createRouteAdapter } from '@/lib/route-adapter';
import { AssistantConversationRefSchema } from '@mediforce/platform-api/contract';
import { deleteAssistantConversation, getAssistantConversation } from '@mediforce/platform-api/handlers';

interface RouteContext {
  params: Promise<{ id: string }>;
}

const parseRef = async (req: NextRequest, ctx: RouteContext) => ({
  namespace: req.nextUrl.searchParams.get('namespace') ?? undefined,
  id: (await ctx.params).id,
});

/** GET /api/assistant-conversations/:id?namespace= — one of the caller's own, with its messages. */
export const GET = createRouteAdapter(AssistantConversationRefSchema, parseRef, getAssistantConversation);

/** DELETE /api/assistant-conversations/:id?namespace= — removes one of the caller's own. */
export const DELETE = createRouteAdapter(AssistantConversationRefSchema, parseRef, deleteAssistantConversation);
