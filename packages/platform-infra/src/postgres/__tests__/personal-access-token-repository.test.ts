import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import postgres from 'postgres';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { randomBytes } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PERSONAL_ACCESS_TOKEN_LAST_USED_DEBOUNCE_MS } from '@mediforce/platform-core';
import { PostgresPersonalAccessTokenRepository } from '../repositories/personal-access-token-repository';
import { authUsers } from '../schema/auth-user';
import { workspaces } from '../schema/workspace';
import * as schema from '../schema/index';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = resolve(__dirname, '..', 'migrations');

const DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const skipPg = !DATABASE_URL;

describe.skipIf(skipPg)('PostgresPersonalAccessTokenRepository', () => {
  const schemaName = `pat_${randomBytes(8).toString('hex')}`;
  let adminClient: ReturnType<typeof postgres>;
  let testClient: ReturnType<typeof postgres>;
  let db: PostgresJsDatabase<typeof schema>;
  let repository: PostgresPersonalAccessTokenRepository;

  beforeAll(async () => {
    adminClient = postgres(DATABASE_URL!, { max: 1, onnotice: () => {} });
    await adminClient.unsafe(`CREATE SCHEMA "${schemaName}"`);
    testClient = postgres(DATABASE_URL!, { max: 4, onnotice: () => {}, connection: { search_path: schemaName } });
    const files = readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith('.sql')).sort();
    for (const file of files) {
      await testClient.unsafe(readFileSync(join(MIGRATIONS_DIR, file), 'utf-8'));
    }
    db = drizzle(testClient, { schema });
    repository = new PostgresPersonalAccessTokenRepository(db);
  });

  afterAll(async () => {
    if (testClient) await testClient.end();
    if (adminClient) {
      await adminClient.unsafe(`DROP SCHEMA "${schemaName}" CASCADE`);
      await adminClient.end();
    }
  });

  beforeEach(async () => {
    await testClient.unsafe(
      `TRUNCATE TABLE "${schemaName}"."personal_access_tokens", "${schemaName}"."auth_users", "${schemaName}"."workspaces" CASCADE`,
    );
    await db.insert(workspaces).values({ handle: 'acme', type: 'team', displayName: 'Acme' });
    await db.insert(authUsers).values({ id: 'uid-ada', email: 'ada@example.com', name: 'Ada' });
  });

  function record(overrides: Partial<Parameters<PostgresPersonalAccessTokenRepository['create']>[0]> = {}) {
    return {
      id: `tok-${randomBytes(4).toString('hex')}`,
      uid: 'uid-ada',
      name: 'CI bot',
      tokenPrefix: 'mf_pat_AbCd',
      sha256Hash: randomBytes(32).toString('base64url'),
      namespace: null,
      expiresAt: null,
      ...overrides,
    };
  }

  it('creates a token and finds it by hash, never returning the hash', async () => {
    const input = record({ namespace: 'acme' });
    const created = await repository.create(input);

    expect(created).toMatchObject({ id: input.id, uid: 'uid-ada', namespace: 'acme', revokedAt: null, lastUsedAt: null });
    expect(created).not.toHaveProperty('sha256Hash');
    expect((await repository.findByHash(input.sha256Hash))?.id).toBe(input.id);
    expect(await repository.findByHash('unknown')).toBeNull();
  });

  it('lists one user’s tokens newest first', async () => {
    const older = await repository.create(record());
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 10));
    const newer = await repository.create(record());

    expect((await repository.listForUser('uid-ada')).map((token) => token.id)).toEqual([newer.id, older.id]);
    expect(await repository.listForUser('uid-nobody')).toEqual([]);
  });

  it('revokes a live token once', async () => {
    const created = await repository.create(record());
    const now = new Date();

    expect((await repository.revoke(created.id, now))?.revokedAt).toBe(now.toISOString());
    expect(await repository.revoke(created.id, new Date())).toBeNull();
  });

  it('records use at most once per debounce window', async () => {
    const created = await repository.create(record());
    const first = new Date();
    await repository.recordUse(created.id, first);
    await repository.recordUse(created.id, new Date(first.getTime() + 60_000));
    expect((await repository.getById(created.id))?.lastUsedAt).toBe(first.toISOString());

    const later = new Date(first.getTime() + PERSONAL_ACCESS_TOKEN_LAST_USED_DEBOUNCE_MS + 1000);
    await repository.recordUse(created.id, later);
    expect((await repository.getById(created.id))?.lastUsedAt).toBe(later.toISOString());
  });

  it('deletes a restricted token with its workspace rather than widening it', async () => {
    const created = await repository.create(record({ namespace: 'acme' }));

    await testClient.unsafe(`DELETE FROM "${schemaName}"."workspaces" WHERE handle = 'acme'`);

    expect(await repository.getById(created.id)).toBeNull();
  });

  it('deletes a user’s tokens with the user', async () => {
    const created = await repository.create(record());

    await testClient.unsafe(`DELETE FROM "${schemaName}"."auth_users" WHERE id = 'uid-ada'`);

    expect(await repository.getById(created.id)).toBeNull();
  });
});
