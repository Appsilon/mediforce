import { z } from 'zod';
import { decodeCursor, encodeCursor } from '../cursors/cursor';

/** Which assistant a saved conversation belongs to. */
export const AssistantKindSchema = z.enum(['workflow', 'agent', 'evaluation', 'monitoring']);

export const AssistantConversationMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string(),
});

/**
 * One saved assistant conversation, as its owner lists it: no messages. The
 * links say what it was about — a workflow, a step of one, or an Agent — and
 * are null when the assistant had none.
 */
export const AssistantConversationSummarySchema = z.object({
  id: z.string().min(1),
  namespace: z.string().min(1),
  kind: AssistantKindSchema,
  title: z.string(),
  workflowName: z.string().nullable(),
  stepId: z.string().nullable(),
  agentId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const AssistantConversationSchema = AssistantConversationSummarySchema.extend({
  messages: z.array(AssistantConversationMessageSchema),
});

export type AssistantKind = z.infer<typeof AssistantKindSchema>;
export type AssistantConversationMessage = z.infer<typeof AssistantConversationMessageSchema>;
export type AssistantConversationSummary = z.infer<typeof AssistantConversationSummarySchema>;
export type AssistantConversation = z.infer<typeof AssistantConversationSchema>;

export const ASSISTANT_CONVERSATION_TITLE_MAX_CHARS = 120;

/** The title a conversation keeps for life: its first user message, trimmed. */
export function assistantConversationTitle(messages: readonly AssistantConversationMessage[]): string {
  const first = messages.find((message) => message.role === 'user')?.content ?? '';
  return first.trim().slice(0, ASSISTANT_CONVERSATION_TITLE_MAX_CHARS);
}

/** Keyset `(updatedAt, id)`, the list's newest-first order. */
const AssistantConversationCursorSchema = z.object({ updatedAt: z.string().min(1), id: z.string().min(1) });

export function encodeAssistantConversationCursor(updatedAt: string, id: string): string {
  return encodeCursor({ updatedAt, id });
}

export function decodeAssistantConversationCursor(cursor: string): { updatedAt: string; id: string } | null {
  return decodeCursor(cursor, AssistantConversationCursorSchema);
}
