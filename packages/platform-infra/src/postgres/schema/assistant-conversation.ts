import { pgTable, text, jsonb, timestamp, index } from 'drizzle-orm/pg-core';
import type { AssistantConversationMessage } from '@mediforce/platform-core';
import { authUsers } from './auth-user';
import { workspaces } from './workspace';

/**
 * Storage for `AssistantConversationRepository` (platform-core). One row per
 * conversation; each successful ask overwrites `messages` with the whole
 * thread. `messages` is lz4-compressed (set in migration 0099).
 *
 * A deleted workspace keeps its row (ADR-0035), so the workspace FK cascade
 * fires only on a hard delete; `deleteNamespaceCascade` deletes these rows.
 */
export const assistantConversations = pgTable(
  'assistant_conversations',
  {
    id: text('id').primaryKey(),
    workspace: text('workspace')
      .notNull()
      .references(() => workspaces.handle, { onDelete: 'cascade' }),
    uid: text('uid')
      .notNull()
      .references(() => authUsers.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    workflowName: text('workflow_name'),
    stepId: text('step_id'),
    agentId: text('agent_id'),
    messages: jsonb('messages').$type<AssistantConversationMessage[]>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    ownerIdx: index('assistant_conversations_owner_idx').on(table.workspace, table.uid, table.updatedAt.desc()),
  }),
);
