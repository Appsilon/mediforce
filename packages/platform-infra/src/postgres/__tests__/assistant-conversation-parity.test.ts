import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { randomBytes } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AssistantConversationRepository, SaveAssistantConversationRecord } from '@mediforce/platform-core';
import { InMemoryAssistantConversationRepository } from '@mediforce/platform-core/testing';
import { PostgresAssistantConversationRepository } from '../repositories/assistant-conversation-repository';
import { authUsers } from '../schema/auth-user';
import { workspaces } from '../schema/workspace';
import * as schema from '../schema/index';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = resolve(__dirname, '..', 'migrations');

const DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const skipPg = !DATABASE_URL;

function record(id: string, overrides: Partial<SaveAssistantConversationRecord> = {}): SaveAssistantConversationRecord {
  return {
    id,
    namespace: 'acme',
    uid: 'uid-ada',
    kind: 'monitoring',
    title: 'Why so slow?',
    workflowName: 'intake',
    stepId: 'review',
    agentId: null,
    messages: [{ role: 'user', content: 'Why so slow?' }],
    ...overrides,
  };
}

function contract(name: string, factory: () => Promise<AssistantConversationRepository>) {
  describe(`${name} — AssistantConversationRepository contract`, () => {
    let repo: AssistantConversationRepository;

    beforeEach(async () => {
      repo = await factory();
    });

    it('rejects a second save of the same id and keeps the first', async () => {
      await repo.save(record('c-1'));
      await expect(repo.save(record('c-1', { uid: 'uid-bob', title: 'ignored', messages: [] }))).rejects.toThrow();
      expect(await repo.get('acme', 'uid-ada', 'c-1')).toMatchObject({ title: 'Why so slow?', messages: [{ role: 'user', content: 'Why so slow?' }] });
    });

    it('updates only an existing row of the caller\'s, never creating one', async () => {
      const thread = [{ role: 'user' as const, content: 'Again?' }];
      expect(await repo.updateMessages('acme', 'uid-ada', 'c-1', thread)).toBe(false);
      expect(await repo.get('acme', 'uid-ada', 'c-1')).toBeNull();
      await repo.save(record('c-1'));
      expect(await repo.updateMessages('acme', 'uid-bob', 'c-1', thread)).toBe(false);
      expect(await repo.updateMessages('other', 'uid-ada', 'c-1', thread)).toBe(false);
      expect(await repo.updateMessages('acme', 'uid-ada', 'c-1', thread)).toBe(true);
      expect((await repo.get('acme', 'uid-ada', 'c-1'))?.messages).toEqual(thread);
    });

    it('fills a missing agent link on update and never overwrites one', async () => {
      const thread = [{ role: 'user' as const, content: 'Again?' }];
      await repo.save(record('c-1'));
      expect(await repo.updateMessages('acme', 'uid-ada', 'c-1', thread)).toBe(true);
      expect((await repo.get('acme', 'uid-ada', 'c-1'))?.agentId).toBeNull();
      expect(await repo.updateMessages('acme', 'uid-ada', 'c-1', thread, { agentId: 'grader' })).toBe(true);
      expect((await repo.get('acme', 'uid-ada', 'c-1'))?.agentId).toBe('grader');
      expect(await repo.updateMessages('acme', 'uid-ada', 'c-1', thread, { agentId: 'other-agent' })).toBe(true);
      expect((await repo.get('acme', 'uid-ada', 'c-1'))?.agentId).toBe('grader');
    });

    it('fillLinks fills missing workflow and agent links once, keeping messages and updatedAt', async () => {
      await repo.save(record('c-1', { kind: 'workflow', workflowName: null, stepId: null }));
      const before = await repo.get('acme', 'uid-ada', 'c-1');
      expect(await repo.fillLinks('acme', 'uid-bob', 'c-1', { workflowName: 'intake' })).toBe(false);
      expect(await repo.fillLinks('other', 'uid-ada', 'c-1', { workflowName: 'intake' })).toBe(false);
      expect(await repo.fillLinks('acme', 'uid-ada', 'c-1', { workflowName: 'intake', agentId: 'grader' })).toBe(true);
      expect(await repo.fillLinks('acme', 'uid-ada', 'c-1', { workflowName: 'other', agentId: 'other-agent' })).toBe(true);
      expect(await repo.fillLinks('acme', 'uid-ada', 'c-1', {})).toBe(true);
      expect(await repo.get('acme', 'uid-ada', 'c-1')).toEqual({ ...before, workflowName: 'intake', agentId: 'grader' });
    });

    it('never reads, overwrites or deletes another user\'s or workspace\'s row', async () => {
      await repo.save(record('c-1'));
      expect(await repo.updateMessages('acme', 'uid-bob', 'c-1', [])).toBe(false);
      expect(await repo.updateMessages('other', 'uid-ada', 'c-1', [])).toBe(false);
      expect(await repo.get('acme', 'uid-bob', 'c-1')).toBeNull();
      expect(await repo.get('other', 'uid-ada', 'c-1')).toBeNull();
      expect(await repo.delete('acme', 'uid-bob', 'c-1')).toBe(false);
      expect((await repo.get('acme', 'uid-ada', 'c-1'))?.messages).toHaveLength(1);
      expect(await repo.delete('acme', 'uid-ada', 'c-1')).toBe(true);
      expect(await repo.get('acme', 'uid-ada', 'c-1')).toBeNull();
    });

    it('lists newest first, filtered, a page at a time', async () => {
      await repo.save(record('c-1'));
      await repo.save(record('c-2', { kind: 'evaluation', workflowName: null, stepId: null, agentId: 'agent-1' }));
      await repo.save(record('c-3', { kind: 'agent', workflowName: null, stepId: null }));
      await repo.save(record('c-4', { uid: 'uid-bob' }));

      const all = await repo.list('acme', 'uid-ada', { limit: 10 });
      expect(all.items.map((item) => item.id)).toEqual(['c-3', 'c-2', 'c-1']);
      expect(all.items[0]).not.toHaveProperty('messages');
      expect(all.nextCursor).toBeUndefined();

      expect((await repo.list('acme', 'uid-ada', { limit: 10, agentId: 'agent-1' })).items.map((item) => item.id)).toEqual(['c-2']);
      expect((await repo.list('acme', 'uid-ada', { limit: 10, kind: 'monitoring', stepId: 'review' })).items.map((item) => item.id)).toEqual(['c-1']);

      const first = await repo.list('acme', 'uid-ada', { limit: 2 });
      expect(first.items.map((item) => item.id)).toEqual(['c-3', 'c-2']);
      const second = await repo.list('acme', 'uid-ada', { limit: 2, cursor: first.nextCursor });
      expect(second.items.map((item) => item.id)).toEqual(['c-1']);
      expect(second.nextCursor).toBeUndefined();
    });
  });
}

// Saves land in distinct milliseconds so newest-first is well defined in both stores.
function spaced(repo: AssistantConversationRepository): AssistantConversationRepository {
  const save = repo.save.bind(repo);
  repo.save = async (record) => {
    await save(record);
    await new Promise((resolve) => setTimeout(resolve, 5));
  };
  return repo;
}

contract('InMemoryAssistantConversationRepository', async () => spaced(new InMemoryAssistantConversationRepository()));

describe.skipIf(skipPg)('PostgresAssistantConversationRepository', () => {
  const schemaName = `conversations_${randomBytes(8).toString('hex')}`;
  let adminClient: ReturnType<typeof postgres>;
  let testClient: ReturnType<typeof postgres>;

  beforeAll(async () => {
    adminClient = postgres(DATABASE_URL!, { max: 1, onnotice: () => {} });
    await adminClient.unsafe(`CREATE SCHEMA "${schemaName}"`);
    testClient = postgres(DATABASE_URL!, { max: 4, onnotice: () => {}, connection: { search_path: schemaName } });
    const files = readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith('.sql')).sort();
    for (const file of files) {
      await testClient.unsafe(readFileSync(join(MIGRATIONS_DIR, file), 'utf-8'));
    }
  });

  afterAll(async () => {
    if (testClient) await testClient.end();
    if (adminClient) {
      await adminClient.unsafe(`DROP SCHEMA "${schemaName}" CASCADE`);
      await adminClient.end();
    }
  });

  contract('PostgresAssistantConversationRepository', async () => {
    await testClient.unsafe(
      `TRUNCATE TABLE "${schemaName}"."assistant_conversations", "${schemaName}"."workspaces", "${schemaName}"."auth_users" CASCADE`,
    );
    const db = drizzle(testClient, { schema });
    await db.insert(workspaces).values([
      { handle: 'acme', type: 'team', displayName: 'Acme' },
      { handle: 'other', type: 'team', displayName: 'Other' },
    ]);
    await db.insert(authUsers).values([
      { id: 'uid-ada', email: 'ada@example.com', name: 'Ada' },
      { id: 'uid-bob', email: 'bob@example.com', name: 'Bob' },
    ]);
    return spaced(new PostgresAssistantConversationRepository(db));
  });
});
