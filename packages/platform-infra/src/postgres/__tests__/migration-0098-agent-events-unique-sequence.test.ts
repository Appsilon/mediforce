import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import postgres from 'postgres';
import { randomBytes } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MIGRATIONS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const MIGRATION_PREFIX = '0098_';

const DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

/**
 * Migration 0098 makes (process_instance_id, step_id, sequence) unique on
 * agent_events. Databases already hold duplicates (#625: a restarted process
 * restarted the numbering at 0), so the migration renumbers each step's
 * events contiguously before creating the index. Applies 0000…0097, seeds
 * duplicates, then applies 0098 alone.
 */
describe.skipIf(!DATABASE_URL)('migration 0098 — agent_events unique sequence', () => {
  const schemaName = `mig98_${randomBytes(8).toString('hex')}`;
  let adminClient: ReturnType<typeof postgres>;
  let sql: ReturnType<typeof postgres>;

  const event = (id: string, instanceId: string, stepId: string, sequence: number, second: number) => sql`
    INSERT INTO agent_events (id, process_instance_id, step_id, type, payload, sequence, timestamp)
    VALUES (${id}, ${instanceId}, ${stepId}, 'status', ${sql.json({ id })}, ${sequence},
      ${new Date(Date.UTC(2026, 4, 30, 0, 0, second))})
  `;

  beforeAll(async () => {
    adminClient = postgres(DATABASE_URL!, { max: 1, onnotice: () => {} });
    await adminClient.unsafe(`CREATE SCHEMA "${schemaName}"`);
    sql = postgres(DATABASE_URL!, { max: 1, onnotice: () => {}, connection: { search_path: schemaName } });

    const files = readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith('.sql')).sort();
    const migrationIndex = files.findIndex((file) => file.startsWith(MIGRATION_PREFIX));
    expect(migrationIndex).toBeGreaterThan(0);
    for (const file of files.slice(0, migrationIndex)) {
      await sql.unsafe(readFileSync(join(MIGRATIONS_DIR, file), 'utf-8'));
    }

    await sql`INSERT INTO workspaces (handle, type, display_name) VALUES ('ws-a', 'team', 'A')`;
    for (const instanceId of ['inst-a', 'inst-b']) {
      await sql`
        INSERT INTO process_instances (id, workspace, definition_name, definition_version, status, trigger_type, created_by)
        VALUES (${instanceId}, 'ws-a', 'd', '1.0.0', 'running', 'manual', 'u')
      `;
    }

    // inst-a/step-1: process A wrote 0,1; restarted process B wrote 0,1,2.
    await event('a-0', 'inst-a', 'step-1', 0, 0);
    await event('a-1', 'inst-a', 'step-1', 1, 1);
    await event('b-0', 'inst-a', 'step-1', 0, 2);
    await event('b-1', 'inst-a', 'step-1', 1, 3);
    await event('b-2', 'inst-a', 'step-1', 2, 4);
    // inst-a/step-2: already clean, sequences unchanged.
    await event('c-0', 'inst-a', 'step-2', 0, 0);
    await event('c-1', 'inst-a', 'step-2', 1, 1);
    // inst-b/step-1: same timestamp duplicates, tie broken by id.
    await event('z', 'inst-b', 'step-1', 0, 0);
    await event('y', 'inst-b', 'step-1', 0, 0);

    await sql.unsafe(readFileSync(join(MIGRATIONS_DIR, files[migrationIndex]), 'utf-8'));
  });

  afterAll(async () => {
    if (sql) await sql.end();
    if (adminClient) {
      await adminClient.unsafe(`DROP SCHEMA "${schemaName}" CASCADE`);
      await adminClient.end();
    }
  });

  const ids = async (instanceId: string, stepId: string): Promise<Array<[string, number]>> => {
    const rows = await sql<Array<{ id: string; sequence: string }>>`
      SELECT id, sequence FROM agent_events
      WHERE process_instance_id = ${instanceId} AND step_id = ${stepId} ORDER BY sequence
    `;
    return rows.map((row) => [row.id, Number(row.sequence)]);
  };

  it('renumbers duplicates contiguously in (timestamp, sequence, id) order without losing rows', async () => {
    expect(await ids('inst-a', 'step-1')).toEqual([['a-0', 0], ['a-1', 1], ['b-0', 2], ['b-1', 3], ['b-2', 4]]);
    expect(await ids('inst-b', 'step-1')).toEqual([['y', 0], ['z', 1]]);
    const [{ count }] = await sql<Array<{ count: string }>>`SELECT count(*) FROM agent_events`;
    expect(Number(count)).toBe(9);
  });

  it('leaves steps without duplicates untouched', async () => {
    expect(await ids('inst-a', 'step-2')).toEqual([['c-0', 0], ['c-1', 1]]);
  });

  it('rejects a new duplicate sequence', async () => {
    await expect(event('dup', 'inst-a', 'step-2', 1, 9)).rejects.toThrow(/agent_events_instance_step_sequence_idx/);
  });
});
