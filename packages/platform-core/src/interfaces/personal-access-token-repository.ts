import type { PersonalAccessToken } from '../schemas/personal-access-token';

export interface CreatePersonalAccessTokenRecord {
  readonly id: string;
  readonly uid: string;
  readonly name: string;
  readonly tokenPrefix: string;
  readonly sha256Hash: string;
  readonly namespace: string | null;
  readonly expiresAt: Date | null;
}

/**
 * Storage for personal access tokens (ADR-0032).
 *
 * Takes hashes, never plaintext: hashing is the caller's job, so a database
 * read can never reconstruct a token that authenticates.
 */
export interface PersonalAccessTokenRepository {
  create(record: CreatePersonalAccessTokenRecord): Promise<PersonalAccessToken>;
  /** The token whose plaintext hashes to `sha256Hash`, revoked and expired included — the caller decides. */
  findByHash(sha256Hash: string): Promise<PersonalAccessToken | null>;
  getById(id: string): Promise<PersonalAccessToken | null>;
  /** Every token of one user, newest first — revoked and expired included. */
  listForUser(uid: string): Promise<PersonalAccessToken[]>;
  /** `null` when no live token with that id exists. */
  revoke(id: string, now: Date): Promise<PersonalAccessToken | null>;
  /**
   * Stamp `lastUsedAt`, unless it was stamped within the debounce window. The
   * window is checked in the write itself, so concurrent requests on a stale
   * token produce one effective write, not one per request.
   */
  recordUse(id: string, now: Date): Promise<void>;
}
