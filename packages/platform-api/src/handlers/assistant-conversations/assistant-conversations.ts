import { ConflictError, NotFoundError, ValidationError } from '../../errors';
import type { CallerScope } from '../../repositories/index';
import type {
  AssistantConversationRef,
  DeleteAssistantConversationOutput,
  GetAssistantConversationOutput,
  LinkAssistantConversationInput,
  LinkAssistantConversationOutput,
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

/**
 * Links one of the caller's own conversations to the workflow or agent it
 * created (#1940): a workflow only to a Workflow Assistant conversation, an
 * agent only to an Agent Assistant one. Fills a missing link; the same value
 * again is a no-op and a different one a 409, never a relink.
 */
export async function linkAssistantConversation(
  input: LinkAssistantConversationInput,
  scope: CallerScope,
): Promise<LinkAssistantConversationOutput> {
  const existing = await scope.assistantConversations.get(input.namespace, input.id);
  if (existing === null) throw new NotFoundError('Assistant conversation not found');
  const link = input.workflowName !== undefined ? 'workflowName' : 'agentId';
  const value = input.workflowName ?? input.agentId;
  if (existing.kind !== (link === 'workflowName' ? 'workflow' : 'agent')) {
    throw new ValidationError(`A ${existing.kind} assistant conversation cannot be linked by ${link}`);
  }
  if (existing[link] !== null && existing[link] !== value) {
    throw new ConflictError(`Assistant conversation is already linked to ${link} '${existing[link]}'`);
  }
  if ((await scope.assistantConversations.fillLinks(input.namespace, input.id, { [link]: value })) === false) {
    throw new NotFoundError('Assistant conversation not found');
  }
  const conversation = await scope.assistantConversations.get(input.namespace, input.id);
  if (conversation === null) throw new NotFoundError('Assistant conversation not found');
  return { conversation };
}
