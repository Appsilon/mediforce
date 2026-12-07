import { sql } from 'drizzle-orm';
import { pgTable, text, timestamp, primaryKey, index, check } from 'drizzle-orm/pg-core';
import { workspaces } from './workspace';

export const resourceShares = pgTable(
  'resource_shares',
  {
    resourceKind: text('resource_kind').notNull(),
    ownerWorkspace: text('owner_workspace')
      .notNull()
      .references(() => workspaces.handle, { onDelete: 'cascade' }),
    resourceId: text('resource_id').notNull(),
    targetWorkspace: text('target_workspace')
      .notNull()
      .references(() => workspaces.handle, { onDelete: 'cascade' }),
    grantedBy: text('granted_by').notNull(),
    grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({
      columns: [table.resourceKind, table.ownerWorkspace, table.resourceId, table.targetWorkspace],
    }),
    // Workspace delete removes shares by owner_workspace OR target_workspace
    // (`deleteNamespaceCascade`); this index serves the target side.
    targetWorkspaceIdx: index('resource_shares_target_workspace_idx').on(table.targetWorkspace),
    resourceKindCheck: check('resource_shares_resource_kind_check', sql`${table.resourceKind} IN ('skill', 'agent')`),
  }),
);
