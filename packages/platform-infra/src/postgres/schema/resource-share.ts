import { pgTable, text, timestamp, primaryKey } from 'drizzle-orm/pg-core';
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
  }),
);
