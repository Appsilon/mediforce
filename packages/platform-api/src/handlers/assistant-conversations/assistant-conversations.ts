import { NotFoundError } from '../../errors';
import type { CallerScope } from '../../repositories/index';
import type {
  AssistantConversationRef,
  DeleteAssistantConversationOutput,
  GetAssistantConversationOutput,
  ListAssistantConversationsInput,
  ListAssistantConversationsOutput,
} from '../../contract/assistant-conversations';

const DEFAULT_LIMIT = 50;

/** The caller's own saved assistant conversations in one workspace, newest-updated first (#1940). */
export async function listAssistantConversations(
  input: ListAssistantConversationsInput,
  scope: CallerScope,
): Promise<ListAssistantConversationsOutput> {
  const page = await scope.assistantConversations.list(input.namespace, {
    kind: input.kind,
    workflowName: input.workflowName,
    stepId: input.stepId,
    agentId: input.agentId,
    limit: input.limit ?? DEFAULT_LIMIT,
    cursor: input.cursor,
  });
  return {
    conversations: page.items,
    ...(page.nextCursor !== undefined ? { nextCursor: page.nextCursor } : {}),
  };
}

/** One of the caller's own conversations, with its messages; anyone else's is a 404. */
export async function getAssistantConversation(
  input: AssistantConversationRef,
  scope: CallerScope,
): Promise<GetAssistantConversationOutput> {
  const conversation = await scope.assistantConversations.get(input.namespace, input.id);
  if (conversation === null) throw new NotFoundError('Assistant conversation not found');
  return { conversation };
}

export async function deleteAssistantConversation(
  input: AssistantConversationRef,
  scope: CallerScope,
): Promise<DeleteAssistantConversationOutput> {
  if ((await scope.assistantConversations.delete(input.namespace, input.id)) === false) {
    throw new NotFoundError('Assistant conversation not found');
  }
  return { ok: true };
}
