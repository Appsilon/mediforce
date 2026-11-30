import { describe, it, expect, beforeEach } from 'vitest';
import {
  InMemoryAuditRepository,
  InMemoryImageCatalogRepository,
  InMemoryUserDirectoryService,
} from '@mediforce/platform-core/testing';
import { DEFAULT_IMAGE_CATALOG_ENTRIES } from '@mediforce/platform-core';
import type { UserDirectoryService } from '@mediforce/platform-core';
import { InMemoryNamespaceRepo, createTestScope, restrictedTokenCaller, stubUserDirectory, userCaller } from '../../../testing/index';
import { createNamespace } from '../create-namespace';
import { ConflictError, ForbiddenError } from '../../../errors';

function directoryWithMetadata(
  map: ReadonlyMap<string, { email: string | null; displayName: string | null; lastSignInTime: string | null; photoURL: string | null }>,
): UserDirectoryService {
  return stubUserDirectory({
    async getUserMetadata(uid: string) {
      return map.get(uid) ?? null;
    },
  });
}

describe('createNamespace handler', () => {
  let namespaceRepo: InMemoryNamespaceRepo;
  let auditRepo: InMemoryAuditRepository;

  beforeEach(() => {
    namespaceRepo = new InMemoryNamespaceRepo();
    auditRepo = new InMemoryAuditRepository();
  });

  it('creates organization with owner, returns entity-echo, emits namespace.created', async () => {
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      caller: userCaller('uid-marek', []),
    });

    const result = await createNamespace(
      { handle: 'acme', displayName: 'Acme Co.' },
      scope,
    );

    expect(result.namespace).toMatchObject({
      handle: 'acme',
      type: 'organization',
      displayName: 'Acme Co.',
    });
    expect(namespaceRepo.namespaces.get('acme')?.type).toBe('organization');
    expect(namespaceRepo.members.get('acme')).toEqual([
      expect.objectContaining({ uid: 'uid-marek', role: 'owner' }),
    ]);
    expect(namespaceRepo.userOrganizations.get('uid-marek')).toEqual(['acme']);

    const events = auditRepo.getAll().filter((e) => e.action === 'namespace.created');
    expect(events).toHaveLength(1);
    expect(events[0]?.entityId).toBe('acme');
    expect(events[0]?.actorId).toBe('uid-marek');
  });

  it('seeds the images a step falls back to, so the catalog is never empty (#1376)', async () => {
    const imageCatalogRepo = new InMemoryImageCatalogRepository();
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      imageCatalogRepo,
      caller: userCaller('uid-marek', []),
    });

    await createNamespace({ handle: 'acme', displayName: 'Acme Co.' }, scope);

    const seeded = await imageCatalogRepo.list('acme');
    expect(seeded.map((entry) => entry.source)).toEqual(
      DEFAULT_IMAGE_CATALOG_ENTRIES.map((seed) => ({ kind: 'referenced', reference: seed.reference })),
    );
    // No probe ran, so the rows carry no capabilities — `getImageCatalogEntry`
    // fills them in on the first single-entry read.
    expect(seeded.every((entry) => Object.keys(entry.capabilities).length === 0)).toBe(true);
    const created = auditRepo.getAll().find((e) => e.action === 'namespace.created');
    expect(created?.outputSnapshot).toMatchObject({
      seededImageCatalogEntries: DEFAULT_IMAGE_CATALOG_ENTRIES.length,
    });
  });

  it('creates the workspace even when the catalog seed fails outright', async () => {
    const imageCatalogRepo = new InMemoryImageCatalogRepository();
    imageCatalogRepo.upsert = async () => {
      throw new Error('image catalog unavailable');
    };
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      imageCatalogRepo,
      caller: userCaller('uid-marek', []),
    });

    const result = await createNamespace({ handle: 'acme', displayName: 'Acme Co.' }, scope);

    expect(result.namespace.handle).toBe('acme');
    expect(namespaceRepo.namespaces.get('acme')?.type).toBe('organization');
    const created = auditRepo.getAll().find((e) => e.action === 'namespace.created');
    expect(created?.outputSnapshot).toMatchObject({ seededImageCatalogEntries: 0 });
  });

  it('grants the owner workflow-manager so the workspace has one from minute one', async () => {
    const directory = new InMemoryUserDirectoryService();
    directory.addUser({ uid: 'uid-marek', email: 'marek@example.com' });
    directory.addMember('uid-marek', 'acme');
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      userDirectory: directory,
      caller: userCaller('uid-marek', []),
    });

    await createNamespace({ handle: 'acme', displayName: 'Acme Co.' }, scope);

    // ADR-0020: the default access every workflow created here is seeded with
    // names `workflow-manager`, so a workspace with no holder of it would open
    // with a gate nobody but each workflow's own author could pass.
    expect(await directory.getGrantsForUser('uid-marek', 'acme')).toEqual([
      { role: 'workflow-manager', workflowName: null },
    ]);
    const created = auditRepo.getAll().find((e) => e.action === 'namespace.created');
    expect(created?.outputSnapshot).toMatchObject({ ownerRoleGranted: true });
  });

  it('still creates the workspace when the role grant fails, and says so in the audit trail', async () => {
    // The workspace is already written by the time the grant runs, so a
    // failure must not turn a created workspace into a 500 and a retry that
    // can only 409.
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      userDirectory: stubUserDirectory({
        async grantRole() {
          throw new Error('directory unavailable');
        },
      }),
      caller: userCaller('uid-marek', []),
    });

    const result = await createNamespace({ handle: 'acme', displayName: 'Acme Co.' }, scope);

    expect(result.namespace.handle).toBe('acme');
    const created = auditRepo.getAll().find((e) => e.action === 'namespace.created');
    expect(created?.outputSnapshot).toMatchObject({ ownerRoleGranted: false });
  });

  it('persists optional bio when provided', async () => {
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      caller: userCaller('uid-marek', []),
    });

    const result = await createNamespace(
      { handle: 'acme', displayName: 'Acme Co.', bio: 'A widget company.' },
      scope,
    );

    expect(result.namespace.bio).toBe('A widget company.');
  });

  it('refuses a token restricted to one workspace, which may not reach beyond it', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: restrictedTokenCaller('uid-marek', 'alpha', 'tok-1') });

    await expect(
      createNamespace({ handle: 'acme', displayName: 'Acme Co.' }, scope),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(namespaceRepo.namespaces.has('acme')).toBe(false);
  });

  it('throws ConflictError when the handle already exists', async () => {
    namespaceRepo.namespaces.set('acme', {
      handle: 'acme',
      type: 'organization',
      displayName: 'someone else',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      caller: userCaller('uid-marek', []),
    });

    await expect(
      createNamespace({ handle: 'acme', displayName: 'Acme Co.' }, scope),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(auditRepo.getAll().some((e) => e.action === 'namespace.created')).toBe(false);
  });

  it('stores the caller Firebase Auth displayName on the owner member doc', async () => {
    const directory = directoryWithMetadata(
      new Map([
        ['uid-marek', { email: 'marek@example.test', displayName: 'Marek R', lastSignInTime: null, photoURL: null }],
      ]),
    );
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      caller: userCaller('uid-marek', []),
      userDirectory: directory,
    });

    await createNamespace({ handle: 'acme', displayName: 'Acme Co.' }, scope);

    expect(namespaceRepo.members.get('acme')).toEqual([
      expect.objectContaining({ uid: 'uid-marek', role: 'owner', displayName: 'Marek R' }),
    ]);
  });

  it('omits owner displayName when directory has no metadata for the caller', async () => {
    const directory = directoryWithMetadata(new Map());
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      caller: userCaller('uid-marek', []),
      userDirectory: directory,
    });

    await createNamespace({ handle: 'acme', displayName: 'Acme Co.' }, scope);

    const owner = namespaceRepo.members.get('acme')?.[0];
    expect(owner?.uid).toBe('uid-marek');
    expect(owner?.displayName).toBeUndefined();
  });

  it('rejects apiKey caller (no human owner to attribute the workspace to)', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo });

    await expect(
      createNamespace({ handle: 'acme', displayName: 'Acme Co.' }, scope),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});
