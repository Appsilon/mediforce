import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PostgresAgentEventLog } from '../agent-event-log';
import { PostgresProcessInstanceRepository } from '../repositories/process-instance-repository';
import { PostgresNamespaceRepository } from '../repositories/namespace-repository';
import * as schema from '../schema/index';

const MIGRATIONS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const NOW = '2026-05-30T00:00:00.000Z';

/**
 * PostgresAgentEventLog numbers events per (instance, step). The number comes
 * from the database, so a restarted process (a fresh log with a cold cache)
 * continues where the previous one stopped instead of reusing 0 (#625).
 */
describe.skipIf(!DATABASE_URL)('PostgresAgentEventLog sequence', () => {
  const schemaName = `agentlog_${randomBytes(6).toString('hex')}`;
  let adminClient: ReturnType<typeof postgres>;
  let testClient: ReturnType<typeof postgres>;
  let instanceRepo: PostgresProcessInstanceRepository;

  const createInstance = async (): Promise<string> => {
    const instanceId = `inst-${randomUUID()}`;
    await instanceRepo.create({
      id: instanceId, definitionName: 'd', definitionVersion: '1.0.0', status: 'running', currentStepId: null,
      variables: {}, triggerType: 'manual', triggerPayload: {}, createdAt: NOW, updatedAt: NOW, createdBy: 'u',
      pauseReason: null, error: null, assignedRoles: [], deleted: false, archived: false, dryRun: false,
      namespace: 'ws-log',
    });
    return instanceId;
  };
  const emit = (state: string) => ({ type: 'status' as const, payload: { state }, timestamp: NOW });

  beforeAll(async () => {
    adminClient = postgres(DATABASE_URL!, { max: 1, onnotice: () => {} });
    await adminClient.unsafe(`CREATE SCHEMA "${schemaName}"`);
    testClient = postgres(DATABASE_URL!, { max: 4, onnotice: () => {}, connection: { search_path: schemaName } });
    for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => name.endsWith('.sql')).sort()) {
      await testClient.unsafe(readFileSync(join(MIGRATIONS_DIR, file), 'utf-8'));
    }
    const db = drizzle(testClient, { schema });
    instanceRepo = new PostgresProcessInstanceRepository(db);
    await new PostgresNamespaceRepository(db).createNamespace({
      handle: 'ws-log', type: 'organization', displayName: 'ws-log', createdAt: NOW,
    });
  });

  afterAll(async () => {
    if (testClient) await testClient.end();
    if (adminClient) {
      await adminClient.unsafe(`DROP SCHEMA "${schemaName}" CASCADE`);
      await adminClient.end();
    }
  });

  it('a fresh log instance (process restart) continues the persisted sequence', async () => {
    const instanceId = await createInstance();

    const logA = new PostgresAgentEventLog(instanceRepo);
    await logA.write(instanceId, 'step-1', emit('a0'));
    await logA.write(instanceId, 'step-1', emit('a1'));

    const logB = new PostgresAgentEventLog(instanceRepo);
    await logB.write(instanceId, 'step-1', emit('b0'));

    const persisted = await instanceRepo.getAgentEvents(instanceId, 'step-1');
    expect(persisted.map((event) => event.sequence)).toEqual([0, 1, 2]);
    expect(logB.getEvents(instanceId, 'step-1').map((event) => event.sequence)).toEqual([2]);
  });

  it('two logs writing the same step at once never share a sequence', async () => {
    const instanceId = await createInstance();
    const logA = new PostgresAgentEventLog(instanceRepo);
    const logB = new PostgresAgentEventLog(instanceRepo);

    await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        (index % 2 === 0 ? logA : logB).write(instanceId, 'step-1', emit(`e${index}`)),
      ),
    );

    const persisted = await instanceRepo.getAgentEvents(instanceId, 'step-1');
    expect(persisted.map((event) => event.sequence)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('rejects a second event at an occupied (instance, step, sequence)', async () => {
    const instanceId = await createInstance();
    const eventAt = (sequence: number) => ({
      id: `evt-${randomUUID()}`, processInstanceId: instanceId, stepId: 'step-1',
      type: 'status' as const, payload: {}, sequence, timestamp: NOW,
    });

    await instanceRepo.addAgentEvent(instanceId, eventAt(0));
    await expect(instanceRepo.addAgentEvent(instanceId, eventAt(0))).rejects.toThrow();
  });
});
