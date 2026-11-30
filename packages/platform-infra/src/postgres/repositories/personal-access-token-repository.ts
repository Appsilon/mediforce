import { and, desc, eq, isNull, lt, or } from 'drizzle-orm';
import {
  PERSONAL_ACCESS_TOKEN_LAST_USED_DEBOUNCE_MS,
  PersonalAccessTokenSchema,
  parseRow,
  type CreatePersonalAccessTokenRecord,
  type PersonalAccessToken,
  type PersonalAccessTokenRepository,
} from '@mediforce/platform-core';
import type { Database } from '../client';
import { personalAccessTokens } from '../schema/personal-access-token';

type Row = typeof personalAccessTokens.$inferSelect;

function toToken(row: Row): PersonalAccessToken {
  return parseRow(PersonalAccessTokenSchema, {
    id: row.id,
    uid: row.uid,
    name: row.name,
    tokenPrefix: row.tokenPrefix,
    namespace: row.namespace,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  });
}

/**
 * Postgres store for personal access tokens (ADR-0032). Reads and writes hashes
 * only — a database dump cannot be replayed into anybody's account.
 */
export class PostgresPersonalAccessTokenRepository implements PersonalAccessTokenRepository {
  constructor(private readonly db: Database) {}

  async create(record: CreatePersonalAccessTokenRecord): Promise<PersonalAccessToken> {
    const [row] = await this.db
      .insert(personalAccessTokens)
      .values({
        id: record.id,
        uid: record.uid,
        name: record.name,
        tokenPrefix: record.tokenPrefix,
        sha256Hash: record.sha256Hash,
        namespace: record.namespace,
        expiresAt: record.expiresAt,
      })
      .returning();
    if (row === undefined) throw new Error('Failed to create personal access token');
    return toToken(row);
  }

  async findByHash(sha256Hash: string): Promise<PersonalAccessToken | null> {
    const [row] = await this.db
      .select()
      .from(personalAccessTokens)
      .where(eq(personalAccessTokens.sha256Hash, sha256Hash))
      .limit(1);
    return row === undefined ? null : toToken(row);
  }

  async getById(id: string): Promise<PersonalAccessToken | null> {
    const [row] = await this.db
      .select()
      .from(personalAccessTokens)
      .where(eq(personalAccessTokens.id, id))
      .limit(1);
    return row === undefined ? null : toToken(row);
  }

  async listForUser(uid: string): Promise<PersonalAccessToken[]> {
    const rows = await this.db
      .select()
      .from(personalAccessTokens)
      .where(eq(personalAccessTokens.uid, uid))
      .orderBy(desc(personalAccessTokens.createdAt));
    return rows.map(toToken);
  }

  /**
   * The `revoked_at IS NULL` predicate makes a second revoke match nothing and
   * return `null`, so the handler tells "revoked it" from "nothing live to
   * revoke" without a second round trip.
   */
  async revoke(id: string, now: Date): Promise<PersonalAccessToken | null> {
    const [row] = await this.db
      .update(personalAccessTokens)
      .set({ revokedAt: now })
      .where(and(eq(personalAccessTokens.id, id), isNull(personalAccessTokens.revokedAt)))
      .returning();
    return row === undefined ? null : toToken(row);
  }

  async recordUse(id: string, now: Date): Promise<void> {
    const staleBefore = new Date(now.getTime() - PERSONAL_ACCESS_TOKEN_LAST_USED_DEBOUNCE_MS);
    await this.db
      .update(personalAccessTokens)
      .set({ lastUsedAt: now })
      .where(
        and(
          eq(personalAccessTokens.id, id),
          or(isNull(personalAccessTokens.lastUsedAt), lt(personalAccessTokens.lastUsedAt, staleBefore)),
        ),
      );
  }
}
