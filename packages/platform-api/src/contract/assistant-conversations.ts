import { z } from 'zod';
import {
  AssistantConversationSchema,
  AssistantConversationSummarySchema,
  AssistantKindSchema,
} from '@mediforce/platform-core';

/**
 * The id of a saved conversation an ask continues (#1940). Omit it to start a
 * new one; the ask's output returns the id to send next turn. An id that is not
 * the caller's own conversation of that assistant in that workspace is a 404.
 */
export const ConversationIdSchema = z.string().min(1).max(100);

/**
 * Contract for `GET /api/assistant-conversations` — the caller's own saved
 * conversations in one workspace, newest-updated first, without messages.
 * `kind`, `workflowName`, `stepId` and `agentId` narrow it; opaque cursor +
 * capped limit page it.
 */
export const ListAssistantConversationsInputSchema = z.object({
  namespace: z.string().min(1),
  kind: AssistantKindSchema.optional(),
  workflowName: z.string().min(1).optional(),
  stepId: z.string().min(1).optional(),
  agentId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().min(1).optional(),
});

export const ListAssistantConversationsOutputSchema = z.object({
  conversations: z.array(AssistantConversationSummarySchema),
  nextCursor: z.string().optional(),
});

/** `GET` and `DELETE /api/assistant-conversations/:id?namespace=` — one of the caller's own. */
export const AssistantConversationRefSchema = z.object({
  namespace: z.string().min(1),
  id: ConversationIdSchema,
});

export const GetAssistantConversationOutputSchema = z.object({
  conversation: AssistantConversationSchema,
});

export const DeleteAssistantConversationOutputSchema = z.object({ ok: z.literal(true) });

export type ListAssistantConversationsInput = z.infer<typeof ListAssistantConversationsInputSchema>;
export type ListAssistantConversationsOutput = z.infer<typeof ListAssistantConversationsOutputSchema>;
export type AssistantConversationRef = z.infer<typeof AssistantConversationRefSchema>;
export type GetAssistantConversationOutput = z.infer<typeof GetAssistantConversationOutputSchema>;
export type DeleteAssistantConversationOutput = z.infer<typeof DeleteAssistantConversationOutputSchema>;
