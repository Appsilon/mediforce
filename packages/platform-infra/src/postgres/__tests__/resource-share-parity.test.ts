import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { randomBytes } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ResourceShareRepository, ResourceShareWrite } from '@mediforce/platform-core';
import { InMemoryResourceShareRepository } from '@mediforce/platform-core/testing';
import { PostgresResourceShareRepository } from '../repositories/resource-share-repository';
import * as schema from '../schema/index';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = resolve(__dirname, '..', 'migrations');

const DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const skipPg = !DATABASE_URL;

function contract(name: string, factory: () => Promise<ResourceShareRepository>) {
  describe(`${name} — ResourceShareRepository contract`, () => {
    let repo: ResourceShareRepository;

    beforeEach(async () => {
      repo = await factory();
    });

    const grant = (overrides: Partial<ResourceShareWrite> = {}): ResourceShareWrite => ({
      resourceKind: 'skill',
      ownerNamespace: 'appsilon',
      resourceId: 'sdtm-mapping',
      targetNamespace: 'other-ws',
      grantedBy: 'user-1',
      ...overrides,
    });

    it('listGrantedBy is empty before any grant', async () => {
      expect(await repo.listGrantedBy('skill', 'appsilon', 'sdtm-mapping')).toEqual([]);
    });

    it('grant then listGrantedBy round-trips the share', async () => {
      const written = await repo.grant(grant());
      expect(written.targetNamespace).toBe('other-ws');
      expect(typeof written.grantedAt).toBe('string');
      const listed = await repo.listGrantedBy('skill', 'appsilon', 'sdtm-mapping');
      expect(listed).toEqual([written]);
    });

    it('re-granting an existing share refreshes grantedBy/grantedAt rather than erroring', async () => {
      const first = await repo.grant(grant());
      const second = await repo.grant(grant({ grantedBy: 'user-2' }));
      expect(second.grantedBy).toBe('user-2');
      const listed = await repo.listGrantedBy('skill', 'appsilon', 'sdtm-mapping');
      expect(listed).toHaveLength(1);
      expect(listed[0]?.grantedBy).toBe('user-2');
      void first;
    });

    it('listGrantedBy is scoped to the exact (resourceKind, owner, resourceId)', async () => {
      await repo.grant(grant());
      await repo.grant(grant({ resourceKind: 'agent' }));
      await repo.grant(grant({ resourceId: 'other-skill' }));
      await repo.grant(grant({ ownerNamespace: 'other-owner' }));
      const listed = await repo.listGrantedBy('skill', 'appsilon', 'sdtm-mapping');
      expect(listed.map((share) => share.ownerNamespace)).toEqual(['appsilon']);
    });

    it('listGrantedBy orders by target Namespace', async () => {
      await repo.grant(grant({ targetNamespace: 'zz-ws' }));
      await repo.grant(grant({ targetNamespace: 'aa-ws' }));
      const listed = await repo.listGrantedBy('skill', 'appsilon', 'sdtm-mapping');
      expect(listed.map((share) => share.targetNamespace)).toEqual(['aa-ws', 'zz-ws']);
    });

    it('revoke removes the grant and is a no-op when absent', async () => {
      await repo.grant(grant());
      await repo.revoke('skill', 'appsilon', 'sdtm-mapping', 'other-ws');
      await repo.revoke('skill', 'appsilon', 'sdtm-mapping', 'other-ws');
      expect(await repo.listGrantedBy('skill', 'appsilon', 'sdtm-mapping')).toEqual([]);
    });

    it('listGrantedTo is scoped to the exact (resourceKind, target) and ignores other kinds and targets', async () => {
      await repo.grant(grant());
      await repo.grant(grant({ resourceId: 'other-skill', targetNamespace: 'other-ws' }));
      await repo.grant(grant({ resourceKind: 'agent', targetNamespace: 'other-ws' }));
      await repo.grant(grant({ targetNamespace: 'aa-ws' }));
      const listed = await repo.listGrantedTo('skill', 'other-ws');
      expect(listed.map((share) => share.resourceId).sort()).toEqual(['other-skill', 'sdtm-mapping']);
    });
  });
}

contract('InMemoryResourceShareRepository', async () => new InMemoryResourceShareRepository());

describe.skipIf(skipPg)('PostgresResourceShareRepository (parity)', () => {
  const schemaName = `rs_${randomBytes(8).toString('hex')}`;
  let adminClient: ReturnType<typeof postgres>;
  let testClient: ReturnType<typeof postgres>;

  beforeAll(async () => {
    adminClient = postgres(DATABASE_URL!, { max: 1, onnotice: () => {} });
    await adminClient.unsafe(`CREATE SCHEMA "${schemaName}"`);
    testClient = postgres(DATABASE_URL!, {
      max: 4,
      onnotice: () => {},
      connection: { search_path: schemaName },
    });
    const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      await testClient.unsafe(readFileSync(join(MIGRATIONS_DIR, file), 'utf-8'));
    }
    await testClient.unsafe(`
      INSERT INTO workspaces (handle, type, display_name)
      VALUES ('appsilon', 'organization', 'Appsilon'),
             ('other-ws', 'organization', 'Other'),
             ('aa-ws', 'organization', 'AA'),
             ('zz-ws', 'organization', 'ZZ'),
             ('other-owner', 'organization', 'Other owner')
      ON CONFLICT DO NOTHING
    `);
  });

  afterAll(async () => {
    if (testClient) await testClient.end();
    if (adminClient) {
      await adminClient.unsafe(`DROP SCHEMA "${schemaName}" CASCADE`);
      await adminClient.end();
    }
  });

  contract('PostgresResourceShareRepository', async () => {
    await testClient.unsafe(`TRUNCATE TABLE "${schemaName}"."resource_shares"`);
    return new PostgresResourceShareRepository(drizzle(testClient, { schema }));
  });

  it('refuses a resource_kind outside the check constraint', async () => {
    await expect(testClient.unsafe(`
      INSERT INTO "${schemaName}"."resource_shares" (resource_kind, owner_workspace, resource_id, target_workspace, granted_by)
      VALUES ('workflow', 'appsilon', 'sdtm-mapping', 'other-ws', 'user-1')
    `)).rejects.toThrow(/resource_shares_resource_kind_check/);
  });

  it('cascades: deleting the target workspace deletes its grants', async () => {
    await testClient.unsafe(`TRUNCATE TABLE "${schemaName}"."resource_shares"`);
    await testClient.unsafe(`
      INSERT INTO workspaces (handle, type, display_name) VALUES ('cascade-target', 'organization', 'Cascade Target')
      ON CONFLICT DO NOTHING
    `);
    const repo = new PostgresResourceShareRepository(drizzle(testClient, { schema }));
    await repo.grant({
      resourceKind: 'skill',
      ownerNamespace: 'appsilon',
      resourceId: 'sdtm-mapping',
      targetNamespace: 'cascade-target',
      grantedBy: 'user-1',
    });
    await testClient.unsafe(`DELETE FROM workspaces WHERE handle = 'cascade-target'`);
    expect(await repo.listGrantedBy('skill', 'appsilon', 'sdtm-mapping')).toEqual([]);
  });
});
