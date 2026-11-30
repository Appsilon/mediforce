import type {
  CreatePersonalAccessTokenRecord,
  PersonalAccessTokenRepository,
} from '../interfaces/personal-access-token-repository';
import {
  shouldRecordPersonalAccessTokenUse,
  type PersonalAccessToken,
} from '../schemas/personal-access-token';

/**
 * In-memory `PersonalAccessTokenRepository`. Holds the Postgres adapter's one
 * behavioural rule: `revoke` matches live rows only, so a second revoke finds
 * nothing.
 */
export class InMemoryPersonalAccessTokenRepository implements PersonalAccessTokenRepository {
  private readonly tokens = new Map<string, { token: PersonalAccessToken; sha256Hash: string }>();

  async create(record: CreatePersonalAccessTokenRecord): Promise<PersonalAccessToken> {
    const token: PersonalAccessToken = {
      id: record.id,
      uid: record.uid,
      name: record.name,
      tokenPrefix: record.tokenPrefix,
      namespace: record.namespace,
      expiresAt: record.expiresAt?.toISOString() ?? null,
      lastUsedAt: null,
      revokedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.tokens.set(record.id, { token, sha256Hash: record.sha256Hash });
    return token;
  }

  async findByHash(sha256Hash: string): Promise<PersonalAccessToken | null> {
    const entry = [...this.tokens.values()].find((candidate) => candidate.sha256Hash === sha256Hash);
    return entry?.token ?? null;
  }

  async getById(id: string): Promise<PersonalAccessToken | null> {
    return this.tokens.get(id)?.token ?? null;
  }

  async listForUser(uid: string): Promise<PersonalAccessToken[]> {
    return [...this.tokens.values()]
      .map((entry) => entry.token)
      .filter((token) => token.uid === uid)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  async revoke(id: string, now: Date): Promise<PersonalAccessToken | null> {
    const entry = this.tokens.get(id);
    if (entry === undefined || entry.token.revokedAt !== null) return null;
    const token = { ...entry.token, revokedAt: now.toISOString() };
    this.tokens.set(id, { ...entry, token });
    return token;
  }

  async recordUse(id: string, now: Date): Promise<void> {
    const entry = this.tokens.get(id);
    if (entry === undefined || shouldRecordPersonalAccessTokenUse(entry.token, now) === false) return;
    this.tokens.set(id, { ...entry, token: { ...entry.token, lastUsedAt: now.toISOString() } });
  }
}
