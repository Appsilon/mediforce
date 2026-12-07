import { pgTable, text, timestamp, index } from 'drizzle-orm/pg-core';
import { authUsers } from './auth-user';
import { workspaces } from './workspace';

/**
 * Personal access tokens (ADR-0032, migration 0093) — a credential that lets a
 * machine act as the user who minted it.
 *
 * Only the SHA-256 of the plaintext is stored, base64url-encoded without
 * padding: the same encoding Better Auth's `apikey.key` uses, so a later move
 * onto `@better-auth/api-key` (#1729) copies rows instead of re-issuing every
 * token. The other columns map the same way — `token_prefix` → `start`,
 * `namespace` → `metadata`, `last_used_at` → `lastRequest`, `revoked_at` →
 * `enabled = false`, `scopes` → `permissions`.
 *
 * `namespace` is never nulled: a NULL namespace means "every workspace the
 * user is a member of", so nulling would widen a restricted token. A deleted
 * workspace keeps its row (ADR-0035), so the FK cascade no longer fires;
 * `deleteNamespaceCascade` stamps `revoked_at` on the workspace's tokens
 * instead, keeping their ids resolvable from the audit trail.
 */
export const personalAccessTokens = pgTable(
  'personal_access_tokens',
  {
    id: text('id').primaryKey(),
    uid: text('uid')
      .notNull()
      .references(() => authUsers.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    tokenPrefix: text('token_prefix').notNull(),
    sha256Hash: text('sha256_hash').notNull().unique(),
    namespace: text('namespace').references(() => workspaces.handle, { onDelete: 'cascade' }),
    /** Reserved for per-token scopes; v1 grants none and writes nothing here. */
    scopes: text('scopes').array(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    uidIdx: index('personal_access_tokens_uid_idx').on(table.uid),
  }),
);
