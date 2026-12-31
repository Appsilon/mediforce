import { randomUUID } from 'node:crypto';
import {
  assistantConversationTitle,
  type AssistantConversationMessage,
  type AssistantKind,
} from '@mediforce/platform-core';
import { callerUserId } from '../auth';
import { NotFoundError } from '../errors';
import type { CallerScope } from '../repositories/index';

export interface AssistantTurn {
  readonly namespace: string;
  readonly kind: AssistantKind;
  readonly conversationId?: string;
  /** The whole thread the client sent this turn. */
  readonly messages: readonly AssistantConversationMessage[];
  readonly workflowName?: string | null;
  readonly stepId?: string | null;
  readonly agentId?: string | null;
}

/**
 * Runs one assistant turn and saves it for the caller (#1940).
 *
 * The named conversation is checked before `run`, so a foreign or unknown id,
 * or one whose stored workflow, step or agent differs from the one the ask
 * names, costs no model call; the save happens only after `run` succeeds, so
 * a failed turn writes nothing, and a failed save still returns the reply,
 * without an id. A continued turn only updates, so a conversation deleted mid-turn is
 * not recreated: the reply comes back without an id. Clients send the whole
 * thread every turn, so the saved messages are that thread plus the reply, not
 * an append. An apiKey caller has no uid: nothing is saved and no id comes
 * back. A continued Workflow Assistant turn's workflow, and the Agent `agentOf` names from its
 * output, link a conversation that has none yet and never relink one.
 */
export async function saveAssistantConversation<Output extends { reply?: string }>(
  scope: CallerScope,
  turn: AssistantTurn,
  run: () => Promise<Output>,
  agentOf?: (output: Output) => string | undefined,
): Promise<Output & { conversationId?: string }> {
  if (turn.conversationId !== undefined) {
    const existing = await scope.assistantConversations.get(turn.namespace, turn.conversationId);
    if (existing === null || existing.kind !== turn.kind) throw new NotFoundError('Assistant conversation not found');
    const relinked = (['workflowName', 'stepId', 'agentId'] as const).some((link) => {
      const asked = turn[link] ?? null;
      return asked !== null && existing[link] !== null && asked !== existing[link];
    });
    if (relinked === true) throw new NotFoundError('Assistant conversation not found');
  }
  const output = await run();
  if (callerUserId(scope.caller) === null) return output;

  const id = turn.conversationId ?? randomUUID();
  const reply = output.reply ?? '';
  const messages = reply === '' ? turn.messages : [...turn.messages, { role: 'assistant' as const, content: reply }];
  const agentId = turn.agentId ?? agentOf?.(output);
  try {
    if (turn.conversationId !== undefined) {
      const updated = await scope.assistantConversations.updateMessages(turn.namespace, id, messages, {
        // Only a workflow chat gains a workflow; an agent chat continued from a step panel would get one without its step.
        workflowName: turn.kind === 'workflow' ? turn.workflowName ?? undefined : undefined,
        agentId: agentId ?? undefined,
      });
      if (updated === false) return output;
    } else {
      await scope.assistantConversations.save({
        id,
        namespace: turn.namespace,
        kind: turn.kind,
        title: assistantConversationTitle(turn.messages),
        workflowName: turn.workflowName ?? null,
        stepId: turn.stepId ?? null,
        agentId: agentId ?? null,
        messages,
      });
    }
  } catch (err) {
    // The reply is already paid for; losing the saved copy beats losing the reply.
    console.error(`[assistant-conversation] failed to save ${turn.kind} conversation '${id}' (non-fatal):`, err);
    return output;
  }
  return { ...output, conversationId: id };
}
