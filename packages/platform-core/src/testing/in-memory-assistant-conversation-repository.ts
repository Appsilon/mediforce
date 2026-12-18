import type {
  AssistantConversationRepository,
  ListAssistantConversationsOptions,
  SaveAssistantConversationRecord,
} from '../interfaces/assistant-conversation-repository';
import {
  decodeAssistantConversationCursor,
  encodeAssistantConversationCursor,
  type AssistantConversation,
  type AssistantConversationMessage,
  type AssistantConversationSummary,
} from '../schemas/assistant-conversation';

type Row = AssistantConversation & { uid: string };

export class InMemoryAssistantConversationRepository implements AssistantConversationRepository {
  private readonly rows = new Map<string, Row>();

  private own(namespace: string, uid: string, id: string): Row | null {
    const row = this.rows.get(id);
    return row !== undefined && row.namespace === namespace && row.uid === uid ? row : null;
  }

  async get(namespace: string, uid: string, id: string): Promise<AssistantConversation | null> {
    const row = this.own(namespace, uid, id);
    if (row === null) return null;
    const { uid: _uid, ...conversation } = row;
    return conversation;
  }

  async list(namespace: string, uid: string, options: ListAssistantConversationsOptions) {
    const after = options.cursor === undefined ? null : decodeAssistantConversationCursor(options.cursor);
    const matches = [...this.rows.values()]
      .filter((row) => row.namespace === namespace && row.uid === uid)
      .filter((row) => options.kind === undefined || row.kind === options.kind)
      .filter((row) => options.workflowName === undefined || row.workflowName === options.workflowName)
      .filter((row) => options.stepId === undefined || row.stepId === options.stepId)
      .filter((row) => options.agentId === undefined || row.agentId === options.agentId)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.id.localeCompare(left.id))
      .filter((row) => after === null || row.updatedAt < after.updatedAt || (row.updatedAt === after.updatedAt && row.id < after.id));
    const items: AssistantConversationSummary[] = matches.slice(0, options.limit).map(({ uid: _uid, messages: _messages, ...summary }) => summary);
    const last = items[items.length - 1];
    return matches.length > options.limit && last !== undefined
      ? { items, nextCursor: encodeAssistantConversationCursor(last.updatedAt, last.id) }
      : { items };
  }

  async save(record: SaveAssistantConversationRecord): Promise<void> {
    const now = new Date().toISOString();
    const existing = this.rows.get(record.id);
    if (existing !== undefined) {
      if (existing.namespace !== record.namespace || existing.uid !== record.uid) return;
      this.rows.set(record.id, { ...existing, messages: [...record.messages], updatedAt: now });
      return;
    }
    this.rows.set(record.id, {
      id: record.id,
      namespace: record.namespace,
      uid: record.uid,
      kind: record.kind,
      title: record.title,
      workflowName: record.workflowName,
      stepId: record.stepId,
      agentId: record.agentId,
      messages: [...record.messages],
      createdAt: now,
      updatedAt: now,
    });
  }

  async updateMessages(namespace: string, uid: string, id: string, messages: readonly AssistantConversationMessage[]): Promise<boolean> {
    const row = this.own(namespace, uid, id);
    if (row === null) return false;
    this.rows.set(id, { ...row, messages: [...messages], updatedAt: new Date().toISOString() });
    return true;
  }

  async delete(namespace: string, uid: string, id: string): Promise<boolean> {
    if (this.own(namespace, uid, id) === null) return false;
    return this.rows.delete(id);
  }
}
