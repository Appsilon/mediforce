import { and, asc, eq } from 'drizzle-orm';
import {
  ResourceShareSchema,
  parseRow,
  type ResourceShare,
  type ResourceShareKind,
  type ResourceShareRepository,
  type ResourceShareWrite,
} from '@mediforce/platform-core';
import type { Database } from '../client';
import { resourceShares } from '../schema/resource-share';

export class PostgresResourceShareRepository implements ResourceShareRepository {
  constructor(private readonly db: Database) {}

  async grant(write: ResourceShareWrite): Promise<ResourceShare> {
    const parsed = ResourceShareSchema.omit({ grantedAt: true }).parse(write);
    const [row] = await this.db
      .insert(resourceShares)
      .values({
        resourceKind: parsed.resourceKind,
        ownerWorkspace: parsed.ownerNamespace,
        resourceId: parsed.resourceId,
        targetWorkspace: parsed.targetNamespace,
        grantedBy: parsed.grantedBy,
      })
      .onConflictDoUpdate({
        target: [
          resourceShares.resourceKind,
          resourceShares.ownerWorkspace,
          resourceShares.resourceId,
          resourceShares.targetWorkspace,
        ],
        set: { grantedBy: parsed.grantedBy, grantedAt: new Date() },
      })
      .returning();
    return toResourceShare(row);
  }

  async revoke(
    resourceKind: ResourceShareKind,
    ownerNamespace: string,
    resourceId: string,
    targetNamespace: string,
  ): Promise<void> {
    await this.db
      .delete(resourceShares)
      .where(
        and(
          eq(resourceShares.resourceKind, resourceKind),
          eq(resourceShares.ownerWorkspace, ownerNamespace),
          eq(resourceShares.resourceId, resourceId),
          eq(resourceShares.targetWorkspace, targetNamespace),
        ),
      );
  }

  async revokeAll(
    resourceKind: ResourceShareKind,
    ownerNamespace: string,
    resourceId: string,
  ): Promise<void> {
    await this.db
      .delete(resourceShares)
      .where(
        and(
          eq(resourceShares.resourceKind, resourceKind),
          eq(resourceShares.ownerWorkspace, ownerNamespace),
          eq(resourceShares.resourceId, resourceId),
        ),
      );
  }

  async listGrantedBy(
    resourceKind: ResourceShareKind,
    ownerNamespace: string,
    resourceId: string,
  ): Promise<ResourceShare[]> {
    const rows = await this.db
      .select()
      .from(resourceShares)
      .where(
        and(
          eq(resourceShares.resourceKind, resourceKind),
          eq(resourceShares.ownerWorkspace, ownerNamespace),
          eq(resourceShares.resourceId, resourceId),
        ),
      )
      .orderBy(asc(resourceShares.targetWorkspace));
    return rows.map(toResourceShare);
  }

  async listGrantedTo(resourceKind: ResourceShareKind, targetNamespace: string): Promise<ResourceShare[]> {
    const rows = await this.db
      .select()
      .from(resourceShares)
      .where(
        and(
          eq(resourceShares.resourceKind, resourceKind),
          eq(resourceShares.targetWorkspace, targetNamespace),
        ),
      )
      .orderBy(asc(resourceShares.ownerWorkspace));
    return rows.map(toResourceShare);
  }
}

function toResourceShare(row: typeof resourceShares.$inferSelect): ResourceShare {
  return parseRow(ResourceShareSchema, {
    resourceKind: row.resourceKind,
    ownerNamespace: row.ownerWorkspace,
    resourceId: row.resourceId,
    targetNamespace: row.targetWorkspace,
    grantedBy: row.grantedBy,
    grantedAt: row.grantedAt.toISOString(),
  });
}
