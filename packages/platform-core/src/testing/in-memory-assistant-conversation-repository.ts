import type {
  AssistantConversationLinks,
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

function filled(row: Row, links: AssistantConversationLinks): Pick<Row, 'workflowName' | 'agentId'> {
  return { workflowName: row.workflowName ?? links.workflowName ?? null, agentId: row.agentId ?? links.agentId ?? null };
}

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
    if (this.rows.has(record.id) === true) throw new Error(`Assistant conversation '${record.id}' already exists`);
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

  async updateMessages(namespace: string, uid: string, id: string, messages: readonly AssistantConversationMessage[], links: AssistantConversationLinks = {}): Promise<boolean> {
    const row = this.own(namespace, uid, id);
    if (row === null) return false;
    this.rows.set(id, { ...row, ...filled(row, links), messages: [...messages], updatedAt: new Date().toISOString() });
    return true;
  }

  async fillLinks(namespace: string, uid: string, id: string, links: AssistantConversationLinks): Promise<boolean> {
    const row = this.own(namespace, uid, id);
    if (row === null) return false;
    this.rows.set(id, { ...row, ...filled(row, links) });
    return true;
  }

  async delete(namespace: string, uid: string, id: string): Promise<boolean> {
    if (this.own(namespace, uid, id) === null) return false;
    return this.rows.delete(id);
  }
}
