import { and, desc, eq, getTableColumns, lt, or, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import {
  AssistantConversationSchema,
  AssistantConversationSummarySchema,
  decodeAssistantConversationCursor,
  encodeAssistantConversationCursor,
  parseRow,
  type AssistantConversation,
  type AssistantConversationLinks,
  type AssistantConversationMessage,
  type AssistantConversationRepository,
  type AssistantConversationSummary,
  type ListAssistantConversationsOptions,
  type SaveAssistantConversationRecord,
} from '@mediforce/platform-core';
import type { Database } from '../client';
import { assistantConversations } from '../schema/assistant-conversation';

type Row = typeof assistantConversations.$inferSelect;

function toConversation(row: Row): AssistantConversation {
  return parseRow(AssistantConversationSchema, {
    id: row.id,
    namespace: row.workspace,
    kind: row.kind,
    title: row.title,
    workflowName: row.workflowName,
    stepId: row.stepId,
    agentId: row.agentId,
    messages: row.messages,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

const owned = (namespace: string, uid: string) =>
  and(eq(assistantConversations.workspace, namespace), eq(assistantConversations.uid, uid));

/** A set link is never replaced: each column keeps its value and only a null takes the new one. */
function fill(links: AssistantConversationLinks) {
  return {
    ...(links.workflowName === undefined ? {} : { workflowName: sql`coalesce(${assistantConversations.workflowName}, ${links.workflowName})` }),
    ...(links.agentId === undefined ? {} : { agentId: sql`coalesce(${assistantConversations.agentId}, ${links.agentId})` }),
  };
}

export class PostgresAssistantConversationRepository implements AssistantConversationRepository {
  constructor(private readonly db: Database) {}

  async get(namespace: string, uid: string, id: string): Promise<AssistantConversation | null> {
    const [row] = await this.db
      .select()
      .from(assistantConversations)
      .where(and(owned(namespace, uid), eq(assistantConversations.id, id)))
      .limit(1);
    return row === undefined ? null : toConversation(row);
  }

  async list(namespace: string, uid: string, options: ListAssistantConversationsOptions) {
    const conditions = [owned(namespace, uid)];
    if (options.kind !== undefined) conditions.push(eq(assistantConversations.kind, options.kind));
    if (options.workflowName !== undefined) conditions.push(eq(assistantConversations.workflowName, options.workflowName));
    if (options.stepId !== undefined) conditions.push(eq(assistantConversations.stepId, options.stepId));
    if (options.agentId !== undefined) conditions.push(eq(assistantConversations.agentId, options.agentId));
    const after = options.cursor === undefined ? null : decodeAssistantConversationCursor(options.cursor);
    if (after !== null) {
      const updatedAt = new Date(after.updatedAt);
      conditions.push(or(
        lt(assistantConversations.updatedAt, updatedAt),
        and(eq(assistantConversations.updatedAt, updatedAt), lt(assistantConversations.id, after.id)),
      ));
    }
    const { messages: _messages, ...summaryColumns } = getTableColumns(assistantConversations);
    const rows = await this.db
      .select(summaryColumns)
      .from(assistantConversations)
      .where(and(...conditions))
      .orderBy(desc(assistantConversations.updatedAt), desc(assistantConversations.id))
      .limit(options.limit + 1);
    const items: AssistantConversationSummary[] = rows.slice(0, options.limit).map((row) =>
      parseRow(AssistantConversationSummarySchema, {
        id: row.id,
        namespace: row.workspace,
        kind: row.kind,
        title: row.title,
        workflowName: row.workflowName,
        stepId: row.stepId,
        agentId: row.agentId,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      }),
    );
    const last = items[items.length - 1];
    return rows.length > options.limit && last !== undefined
      ? { items, nextCursor: encodeAssistantConversationCursor(last.updatedAt, last.id) }
      : { items };
  }

  async save(record: SaveAssistantConversationRecord): Promise<void> {
    const now = new Date();
    await this.db
      .insert(assistantConversations)
      .values({
        id: record.id,
        workspace: record.namespace,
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
    return this.set(namespace, uid, id, { messages: [...messages], updatedAt: new Date(), ...fill(links) });
  }

  async fillLinks(namespace: string, uid: string, id: string, links: AssistantConversationLinks): Promise<boolean> {
    // Always sets something, so a no-op fill still finds (and reports) the row.
    return this.set(namespace, uid, id, { id, ...fill(links) });
  }

  private async set(namespace: string, uid: string, id: string, values: PgUpdateSetSource<typeof assistantConversations>): Promise<boolean> {
    const updated = await this.db
      .update(assistantConversations)
      .set(values)
      .where(and(owned(namespace, uid), eq(assistantConversations.id, id)))
      .returning({ id: assistantConversations.id });
    return updated.length > 0;
  }

  async delete(namespace: string, uid: string, id: string): Promise<boolean> {
    const deleted = await this.db
      .delete(assistantConversations)
      .where(and(owned(namespace, uid), eq(assistantConversations.id, id)))
      .returning({ id: assistantConversations.id });
    return deleted.length > 0;
  }
}
