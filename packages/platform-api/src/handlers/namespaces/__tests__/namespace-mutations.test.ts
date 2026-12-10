import { describe, it, expect, beforeEach } from 'vitest';
import type { AuditEvent } from '@mediforce/platform-core';
import {
  InMemoryAgentDefinitionRepository,
  InMemoryAuditRepository,
  InMemoryModelRegistryRepository,
  InMemoryProcessRepository,
  buildWorkflowDefinition,
  resetFactorySequence,
} from '@mediforce/platform-core/testing';
import {
  deleteNamespace,
  leaveNamespace,
  removeNamespaceMember,
  resetNamespace,
  setMyModelSettings,
  updateNamespace,
  updateNamespaceMemberRole,
} from '../namespace-mutations';
import { ConflictError, ForbiddenError, NotFoundError, PreconditionFailedError, ValidationError } from '../../../errors';
import { registryEntry } from '../../evaluation/__tests__/fixture';
import { agentInput } from '../../skills/__tests__/fixtures';
import { InMemoryNamespaceRepo, createTestScope, restrictedTokenCaller, userCaller } from '../../../testing/index';

/**
 * `InMemoryAuditRepository` strips the write-time `namespace` hint before
 * storing, so `getAll()` cannot prove a handler supplied the FK-valid
 * workspace the Postgres backend requires (RC2). This double records the raw
 * `namespace` passed to `append` so tests can assert it directly.
 */
class RecordingAuditRepo extends InMemoryAuditRepository {
  readonly appendedNamespaces: (string | undefined)[] = [];
  override async append(
    event: Omit<AuditEvent, 'serverTimestamp'>,
  ): Promise<AuditEvent> {
    this.appendedNamespaces.push(event.namespace);
    return super.append(event);
  }
}

/**
 * `InMemoryNamespaceRepo` that records the relative order of an audit emit vs.
 * the cascade delete — `deleteNamespace` must emit BEFORE the cascade so the
 * audit row's workspace FK still resolves (and is anchored to a surviving
 * workspace).
 */
class OrderedNamespaceRepo extends InMemoryNamespaceRepo {
  cascadeAt = -1;
  private clock: () => number = () => -1;
  bindClock(clock: () => number): void {
    this.clock = clock;
  }
  override async deleteNamespaceCascade(handle: string): Promise<void> {
    this.cascadeAt = this.clock();
    await super.deleteNamespaceCascade(handle);
  }
}

const HANDLE = 'acme';
const ownerCaller = userCaller('uid-owner', [HANDLE], new Map([[HANDLE, 'owner']]));
const adminCaller = userCaller('uid-admin', [HANDLE], new Map([[HANDLE, 'admin']]));
const memberCaller = userCaller('uid-member', [HANDLE], new Map([[HANDLE, 'member']]));

function seededRepo(): InMemoryNamespaceRepo {
  const repo = new InMemoryNamespaceRepo();
  repo.seedNamespace({
    handle: HANDLE,
    type: 'organization',
    displayName: 'Acme Co.',
    bio: 'Widgets',
    icon: 'Building2',
    createdAt: '2026-01-01T00:00:00.000Z',
  });
  repo.seedMember(HANDLE, { uid: 'uid-owner', role: 'owner', joinedAt: '2026-01-01T00:00:00.000Z' });
  repo.seedMember(HANDLE, { uid: 'uid-member', role: 'member', joinedAt: '2026-01-02T00:00:00.000Z' });
  repo.seedMember(HANDLE, { uid: 'uid-admin', role: 'admin', joinedAt: '2026-01-03T00:00:00.000Z' });
  return repo;
}

describe('updateNamespace handler', () => {
  let namespaceRepo: InMemoryNamespaceRepo;
  let auditRepo: InMemoryAuditRepository;
  beforeEach(() => {
    namespaceRepo = seededRepo();
    auditRepo = new InMemoryAuditRepository();
  });

  it('updates displayName/bio/icon and returns the entity-echo', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: ownerCaller });
    const result = await updateNamespace(
      { handle: HANDLE, displayName: 'Acme Inc.', icon: 'Briefcase', bio: 'New tagline' },
      scope,
    );
    expect(result.namespace).toMatchObject({ displayName: 'Acme Inc.', icon: 'Briefcase', bio: 'New tagline' });
    expect(namespaceRepo.namespaces.get(HANDLE)?.displayName).toBe('Acme Inc.');
  });

  it('clears bio when passed an empty string', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: ownerCaller });
    await updateNamespace({ handle: HANDLE, bio: '' }, scope);
    expect(namespaceRepo.namespaces.get(HANDLE)?.bio).toBe('');
  });

  it('updates logo and brand colors, returns the entity-echo', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: ownerCaller });
    const logo = 'data:image/png;base64,iVBORw0KGgo=';
    const result = await updateNamespace(
      { handle: HANDLE, logo, brandPrimaryColor: '#0d9488', brandAccentColor: '#f59e0b' },
      scope,
    );
    expect(result.namespace).toMatchObject({
      logo,
      brandPrimaryColor: '#0d9488',
      brandAccentColor: '#f59e0b',
    });
    expect(namespaceRepo.namespaces.get(HANDLE)?.logo).toBe(logo);
  });

  it('clears logo and brand colors when passed empty strings', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: ownerCaller });
    await updateNamespace(
      { handle: HANDLE, logo: 'data:image/png;base64,iVBORw0KGgo=', brandPrimaryColor: '#0d9488' },
      scope,
    );
    await updateNamespace({ handle: HANDLE, logo: '', brandPrimaryColor: '' }, scope);
    expect(namespaceRepo.namespaces.get(HANDLE)?.logo).toBe('');
    expect(namespaceRepo.namespaces.get(HANDLE)?.brandPrimaryColor).toBe('');
  });

  it('does not dump the base64 logo into the audit snapshot', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: ownerCaller });
    const logo = `data:image/png;base64,${'A'.repeat(4096)}`;
    await updateNamespace({ handle: HANDLE, logo }, scope);
    const event = auditRepo.getAll().find((e) => e.action === 'namespace.updated');
    expect(event?.inputSnapshot).toMatchObject({ handle: HANDLE, logo: 'updated' });
    expect(JSON.stringify(event?.inputSnapshot).length).toBeLessThan(200);
  });

  it.each(['icon', 'logo', 'brandPrimaryColor', 'brandAccentColor'] as const)(
    'rejects %s on a personal namespace',
    async (field) => {
      namespaceRepo.seedNamespace({
        handle: 'jane',
        type: 'personal',
        displayName: 'Jane',
        linkedUserId: 'uid-jane',
        createdAt: '2026-01-01T00:00:00.000Z',
      });
      const scope = createTestScope({
        namespaceRepo,
        auditRepo,
        caller: userCaller('uid-jane', ['jane'], new Map([['jane', 'owner']])),
      });
      await expect(
        updateNamespace({ handle: 'jane', [field]: '#0d9488' }, scope),
      ).rejects.toThrow(PreconditionFailedError);
      expect(namespaceRepo.namespaces.get('jane')?.[field]).toBeUndefined();
    },
  );

  it('still allows displayName and bio edits on a personal namespace', async () => {
    namespaceRepo.seedNamespace({
      handle: 'jane',
      type: 'personal',
      displayName: 'Jane',
      linkedUserId: 'uid-jane',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      caller: userCaller('uid-jane', ['jane'], new Map([['jane', 'owner']])),
    });
    await updateNamespace({ handle: 'jane', displayName: 'Jane Doe', bio: 'Hi' }, scope);
    expect(namespaceRepo.namespaces.get('jane')?.displayName).toBe('Jane Doe');
  });

  it('admins may edit (not just owners)', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: adminCaller });
    await expect(
      updateNamespace({ handle: HANDLE, displayName: 'Edited' }, scope),
    ).resolves.toMatchObject({ namespace: { displayName: 'Edited' } });
  });

  it('rejects non-admin members with ForbiddenError', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: memberCaller });
    await expect(
      updateNamespace({ handle: HANDLE, displayName: 'Nope' }, scope),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(namespaceRepo.namespaces.get(HANDLE)?.displayName).toBe('Acme Co.');
  });

  it('throws NotFoundError when the namespace does not exist', async () => {
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      caller: userCaller('uid-owner', ['unknown'], new Map([['unknown', 'owner']])),
    });
    await expect(
      updateNamespace({ handle: 'unknown', displayName: 'X' }, scope),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('emits namespace.updated with the input snapshot', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: ownerCaller });
    await updateNamespace({ handle: HANDLE, displayName: 'New' }, scope);
    const events = auditRepo.getAll().filter((e) => e.action === 'namespace.updated');
    expect(events).toHaveLength(1);
    expect(events[0]?.entityId).toBe(HANDLE);
    expect(events[0]?.actorId).toBe('uid-owner');
  });
});

describe('deleteNamespace handler', () => {
  let namespaceRepo: InMemoryNamespaceRepo;
  let auditRepo: InMemoryAuditRepository;
  // The owner's personal namespace anchors the deletion audit (survives the
  // workspace cascade). Seeded only by the tests that reach the audit emit.
  function seedOwnerPersonal(): void {
    namespaceRepo.seedNamespace({
      handle: 'uid-owner',
      type: 'personal',
      displayName: 'Owner',
      linkedUserId: 'uid-owner',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    namespaceRepo.seedMember('uid-owner', { uid: 'uid-owner', role: 'owner', joinedAt: '2026-01-01T00:00:00.000Z' });
  }
  beforeEach(() => {
    namespaceRepo = seededRepo();
    auditRepo = new InMemoryAuditRepository();
  });

  it('cascade deletes the namespace, every member, and arrayRemoves organizations', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: ownerCaller });
    const result = await deleteNamespace({ handle: HANDLE }, scope);
    expect(result).toEqual({ handle: HANDLE });
    expect(namespaceRepo.namespaces.get(HANDLE)).toBeUndefined();
    expect(namespaceRepo.members.get(HANDLE)).toBeUndefined();
    for (const uid of ['uid-owner', 'uid-member', 'uid-admin']) {
      expect(namespaceRepo.userOrganizations.get(uid)).toEqual([]);
    }
  });

  it('refuses while a surviving agent holds one of its skills, but not for its own private agents', async () => {
    seedOwnerPersonal();
    const agentDefinitionRepo = new InMemoryAgentDefinitionRepository();
    const held = { skills: [{ namespace: HANDLE, id: 'sdtm-mapping' }] };
    await agentDefinitionRepo.upsert('own-private', agentInput({ namespace: HANDLE, visibility: 'private', ...held }));
    await agentDefinitionRepo.upsert('foreign', agentInput({ namespace: 'other', visibility: 'public', ...held }));
    const scope = createTestScope({ namespaceRepo, auditRepo, agentDefinitionRepo, caller: ownerCaller });

    await expect(deleteNamespace({ handle: HANDLE }, scope)).rejects.toBeInstanceOf(ConflictError);
    expect(namespaceRepo.namespaces.get(HANDLE)).toBeDefined();

    await agentDefinitionRepo.update('foreign', { skills: [] });
    await deleteNamespace({ handle: HANDLE }, scope);
    expect(namespaceRepo.namespaces.get(HANDLE)).toBeUndefined();
  });

  it('rejects admin role with ForbiddenError (owner only)', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: adminCaller });
    await expect(deleteNamespace({ handle: HANDLE }, scope)).rejects.toBeInstanceOf(ForbiddenError);
    expect(namespaceRepo.namespaces.get(HANDLE)).toBeDefined();
  });

  it('rejects member role with ForbiddenError', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: memberCaller });
    await expect(deleteNamespace({ handle: HANDLE }, scope)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('throws NotFoundError when the namespace does not exist', async () => {
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      caller: userCaller('uid-owner', ['ghost'], new Map([['ghost', 'owner']])),
    });
    await expect(deleteNamespace({ handle: 'ghost' }, scope)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('emits namespace.deleted once per trail it is filed in', async () => {
    seedOwnerPersonal();
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: ownerCaller });
    await deleteNamespace({ handle: HANDLE }, scope);
    const events = auditRepo.getAll().filter((e) => e.action === 'namespace.deleted');
    expect(events).toHaveLength(2);
    expect(events.every((event) => event.entityId === HANDLE)).toBe(true);
    // Same entity in both trails: the owner's copy says it is one.
    expect(events.map((event) => event.basis).sort()).toEqual([
      'Owner deleted workspace via API',
      'Owner deleted workspace via API (copy for the owner)',
    ]);
  });

  it('files a user owner\'s deletion in the deleted workspace\'s own trail and in their personal namespace', async () => {
    seedOwnerPersonal();
    const recording = new RecordingAuditRepo();
    const scope = createTestScope({ namespaceRepo, auditRepo: recording, caller: ownerCaller });
    await deleteNamespace({ handle: HANDLE }, scope);
    // The deleted workspace's trail is kept (soft delete, #1313) and read by a
    // system actor, so it records its own deletion; the owner can no longer
    // read it, so a copy goes to their personal namespace.
    expect(recording.appendedNamespaces).toEqual([HANDLE, 'uid-owner']);
    expect(namespaceRepo.namespaces.get('uid-owner')).toBeDefined();
  });

  it('files a user owner\'s deletion only in the deleted workspace when they have no personal namespace', async () => {
    const recording = new RecordingAuditRepo();
    const scope = createTestScope({ namespaceRepo, auditRepo: recording, caller: ownerCaller });
    await deleteNamespace({ handle: HANDLE }, scope);
    expect(recording.appendedNamespaces).toEqual([HANDLE]);
  });

  it('emits the audit event BEFORE the cascade delete (FK target still present)', async () => {
    const orderedRepo = new OrderedNamespaceRepo();
    orderedRepo.seedNamespace({
      handle: HANDLE,
      type: 'organization',
      displayName: 'Acme Co.',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    orderedRepo.seedMember(HANDLE, { uid: 'uid-owner', role: 'owner', joinedAt: '2026-01-01T00:00:00.000Z' });
    orderedRepo.seedNamespace({
      handle: 'uid-owner',
      type: 'personal',
      displayName: 'Owner',
      linkedUserId: 'uid-owner',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    orderedRepo.seedMember('uid-owner', { uid: 'uid-owner', role: 'owner', joinedAt: '2026-01-01T00:00:00.000Z' });

    let tick = 0;
    let emitAt = -1;
    const recording = new RecordingAuditRepo();
    const originalAppend = recording.append.bind(recording);
    recording.append = async (event) => {
      emitAt = tick++;
      return originalAppend(event);
    };
    orderedRepo.bindClock(() => tick++);

    const scope = createTestScope({ namespaceRepo: orderedRepo, auditRepo: recording, caller: ownerCaller });
    await deleteNamespace({ handle: HANDLE }, scope);

    expect(emitAt).toBeGreaterThanOrEqual(0);
    expect(orderedRepo.cascadeAt).toBeGreaterThan(emitAt);
  });

  it('apiKey caller (no personal namespace) files the deletion only in the deleted workspace', async () => {
    const recording = new RecordingAuditRepo();
    const scope = createTestScope({ namespaceRepo, auditRepo: recording });
    const result = await deleteNamespace({ handle: HANDLE }, scope);
    expect(result).toEqual({ handle: HANDLE });
    // No personal namespace to copy it to: only the deleted workspace's trail.
    expect(recording.appendedNamespaces).toEqual([HANDLE]);
  });

  it('rejects a personal namespace — deleting one only re-bootstraps it on the next getMe', async () => {
    seedOwnerPersonal();
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      caller: userCaller('uid-owner', ['uid-owner'], new Map([['uid-owner', 'owner']])),
    });
    await expect(deleteNamespace({ handle: 'uid-owner' }, scope)).rejects.toBeInstanceOf(
      PreconditionFailedError,
    );
    expect(namespaceRepo.namespaces.get('uid-owner')).toBeDefined();
    expect(auditRepo.getAll().filter((e) => e.action === 'namespace.deleted')).toHaveLength(0);
  });

  it('rejects a personal namespace for an apiKey caller too', async () => {
    seedOwnerPersonal();
    const scope = createTestScope({ namespaceRepo, auditRepo });
    await expect(deleteNamespace({ handle: 'uid-owner' }, scope)).rejects.toBeInstanceOf(
      PreconditionFailedError,
    );
    expect(namespaceRepo.namespaces.get('uid-owner')).toBeDefined();
  });
});

describe('resetNamespace handler', () => {
  let namespaceRepo: InMemoryNamespaceRepo;
  let auditRepo: InMemoryAuditRepository;
  let processRepo: InMemoryProcessRepository;

  beforeEach(async () => {
    resetFactorySequence();
    namespaceRepo = seededRepo();
    auditRepo = new InMemoryAuditRepository();
    processRepo = new InMemoryProcessRepository();
    await processRepo.saveWorkflowDefinition(
      buildWorkflowDefinition({ name: 'flow-a', version: 1, namespace: HANDLE }),
    );
    await processRepo.saveWorkflowDefinition(
      buildWorkflowDefinition({ name: 'flow-a', version: 2, namespace: HANDLE }),
    );
    await processRepo.saveWorkflowDefinition(
      buildWorkflowDefinition({ name: 'flow-b', version: 1, namespace: HANDLE }),
    );
    await processRepo.saveWorkflowDefinition(
      buildWorkflowDefinition({ name: 'other-flow', version: 1, namespace: 'other-ws' }),
    );
  });

  it('deletes every workflow in the workspace and keeps the workspace and its members', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, processRepo, caller: ownerCaller });

    const result = await resetNamespace({ handle: HANDLE }, scope);

    expect(result).toEqual({ handle: HANDLE, deletedWorkflows: 2, deletedRuns: 0 });
    expect(await processRepo.isWorkflowNameDeleted(HANDLE, 'flow-a')).toBe(true);
    expect(await processRepo.isWorkflowNameDeleted(HANDLE, 'flow-b')).toBe(true);
    expect(namespaceRepo.namespaces.get(HANDLE)).toBeDefined();
    expect(namespaceRepo.members.get(HANDLE)).toHaveLength(3);
  });

  it('leaves workflows in other workspaces untouched', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, processRepo, caller: ownerCaller });
    await resetNamespace({ handle: HANDLE }, scope);
    expect(await processRepo.isWorkflowNameDeleted('other-ws', 'other-flow')).toBe(false);
  });

  it('resets a personal namespace — the one destructive action it does allow', async () => {
    namespaceRepo.seedNamespace({
      handle: 'uid-owner',
      type: 'personal',
      displayName: 'Owner',
      linkedUserId: 'uid-owner',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    namespaceRepo.seedMember('uid-owner', { uid: 'uid-owner', role: 'owner', joinedAt: '2026-01-01T00:00:00.000Z' });
    await processRepo.saveWorkflowDefinition(
      buildWorkflowDefinition({ name: 'personal-flow', version: 1, namespace: 'uid-owner' }),
    );
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      processRepo,
      caller: userCaller('uid-owner', ['uid-owner'], new Map([['uid-owner', 'owner']])),
    });

    const result = await resetNamespace({ handle: 'uid-owner' }, scope);

    expect(result.deletedWorkflows).toBe(1);
    expect(namespaceRepo.namespaces.get('uid-owner')).toBeDefined();
  });

  it('rejects admin role with ForbiddenError (owner only)', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, processRepo, caller: adminCaller });
    await expect(resetNamespace({ handle: HANDLE }, scope)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await processRepo.isWorkflowNameDeleted(HANDLE, 'flow-a')).toBe(false);
  });

  it('throws NotFoundError when the namespace does not exist', async () => {
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      processRepo,
      caller: userCaller('uid-owner', ['ghost'], new Map([['ghost', 'owner']])),
    });
    await expect(resetNamespace({ handle: 'ghost' }, scope)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('emits namespace.reset anchored to the surviving workspace', async () => {
    const recording = new RecordingAuditRepo();
    const scope = createTestScope({
      namespaceRepo,
      auditRepo: recording,
      processRepo,
      caller: ownerCaller,
    });

    await resetNamespace({ handle: HANDLE }, scope);

    const events = recording.getAll().filter((e) => e.action === 'namespace.reset');
    expect(events).toHaveLength(1);
    expect(events[0]?.entityId).toBe(HANDLE);
    expect(events[0]?.outputSnapshot).toMatchObject({ deletedWorkflows: 2 });
    expect(recording.appendedNamespaces).toContain(HANDLE);
  });

  it('is a no-op that still succeeds on an empty workspace', async () => {
    const emptyRepo = new InMemoryProcessRepository();
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      processRepo: emptyRepo,
      caller: ownerCaller,
    });
    await expect(resetNamespace({ handle: HANDLE }, scope)).resolves.toEqual({
      handle: HANDLE,
      deletedWorkflows: 0,
      deletedRuns: 0,
    });
  });
});

describe('leaveNamespace handler', () => {
  let namespaceRepo: InMemoryNamespaceRepo;
  let auditRepo: InMemoryAuditRepository;
  beforeEach(() => {
    namespaceRepo = seededRepo();
    auditRepo = new InMemoryAuditRepository();
  });

  it('removes the caller from the workspace and arrayRemoves organizations', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: memberCaller });
    const result = await leaveNamespace({ handle: HANDLE }, scope);
    expect(result).toEqual({ handle: HANDLE });
    expect(namespaceRepo.members.get(HANDLE)?.map((m) => m.uid)).not.toContain('uid-member');
    expect(namespaceRepo.userOrganizations.get('uid-member')).toEqual([]);
  });

  it('owner cannot leave — precondition_failed', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: ownerCaller });
    await expect(leaveNamespace({ handle: HANDLE }, scope)).rejects.toBeInstanceOf(
      PreconditionFailedError,
    );
    expect(namespaceRepo.members.get(HANDLE)?.map((m) => m.uid)).toContain('uid-owner');
  });

  it('rejects apiKey caller (no `self` for a system actor)', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo });
    await expect(leaveNamespace({ handle: HANDLE }, scope)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('cannot leave a personal namespace (caught by owner guard)', async () => {
    namespaceRepo.seedNamespace({
      handle: 'marek',
      type: 'personal',
      displayName: 'Marek',
      linkedUserId: 'uid-marek',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    namespaceRepo.seedMember('marek', { uid: 'uid-marek', role: 'owner', joinedAt: '2026-01-01T00:00:00.000Z' });
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      caller: userCaller('uid-marek', ['marek'], new Map([['marek', 'owner']])),
    });
    await expect(leaveNamespace({ handle: 'marek' }, scope)).rejects.toBeInstanceOf(
      PreconditionFailedError,
    );
  });

  it('not-found namespace surfaces as NotFoundError', async () => {
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      caller: userCaller('uid-member', [], new Map()),
    });
    await expect(leaveNamespace({ handle: 'ghost' }, scope)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('non-member surfaces as anti-enum NotFoundError', async () => {
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      caller: userCaller('uid-stranger', [], new Map()),
    });
    await expect(leaveNamespace({ handle: HANDLE }, scope)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('404s a token restricted to another workspace, though its user is a member here', async () => {
    namespaceRepo.seedNamespace({ handle: 'other', type: 'organization', displayName: 'Other', createdAt: '2026-01-01T00:00:00.000Z' });
    namespaceRepo.seedMember('other', { uid: 'uid-member', role: 'member', joinedAt: '2026-01-01T00:00:00.000Z' });
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: restrictedTokenCaller('uid-member', 'other', 'tok-1') });
    await expect(leaveNamespace({ handle: HANDLE }, scope)).rejects.toBeInstanceOf(NotFoundError);
    expect(namespaceRepo.members.get(HANDLE)?.map((m) => m.uid)).toContain('uid-member');
  });

  it('emits namespace.member_left on success', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: memberCaller });
    await leaveNamespace({ handle: HANDLE }, scope);
    const events = auditRepo.getAll().filter((e) => e.action === 'namespace.member_left');
    expect(events).toHaveLength(1);
    expect(events[0]?.actorId).toBe('uid-member');
    expect(events[0]?.entityId).toBe(HANDLE);
  });

  it('attributes the audit event to the mutated workspace (FK-valid on Postgres)', async () => {
    const recording = new RecordingAuditRepo();
    const scope = createTestScope({ namespaceRepo, auditRepo: recording, caller: memberCaller });
    await leaveNamespace({ handle: HANDLE }, scope);
    expect(recording.appendedNamespaces).toEqual([HANDLE]);
  });
});

describe('removeNamespaceMember handler', () => {
  let namespaceRepo: InMemoryNamespaceRepo;
  let auditRepo: InMemoryAuditRepository;
  beforeEach(() => {
    namespaceRepo = seededRepo();
    auditRepo = new InMemoryAuditRepository();
  });

  it('admin removes a regular member; atomic with organizations arrayRemove', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: adminCaller });
    const result = await removeNamespaceMember({ handle: HANDLE, uid: 'uid-member' }, scope);
    expect(result).toEqual({ handle: HANDLE, uid: 'uid-member' });
    expect(namespaceRepo.members.get(HANDLE)?.map((m) => m.uid)).not.toContain('uid-member');
    expect(namespaceRepo.userOrganizations.get('uid-member')).toEqual([]);
  });

  it('member role cannot remove anyone', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: memberCaller });
    await expect(
      removeNamespaceMember({ handle: HANDLE, uid: 'uid-owner' }, scope),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('cannot remove the workspace owner', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: adminCaller });
    await expect(
      removeNamespaceMember({ handle: HANDLE, uid: 'uid-owner' }, scope),
    ).rejects.toBeInstanceOf(PreconditionFailedError);
    expect(namespaceRepo.members.get(HANDLE)?.map((m) => m.uid)).toContain('uid-owner');
  });

  it('unknown member surfaces as NotFoundError', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: ownerCaller });
    await expect(
      removeNamespaceMember({ handle: HANDLE, uid: 'uid-ghost' }, scope),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('emits namespace.member_removed on success', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: ownerCaller });
    await removeNamespaceMember({ handle: HANDLE, uid: 'uid-member' }, scope);
    const events = auditRepo.getAll().filter((e) => e.action === 'namespace.member_removed');
    expect(events).toHaveLength(1);
    expect(events[0]?.entityId).toBe(HANDLE);
  });

  it('attributes the audit event to the mutated workspace (FK-valid on Postgres)', async () => {
    const recording = new RecordingAuditRepo();
    const scope = createTestScope({ namespaceRepo, auditRepo: recording, caller: ownerCaller });
    await removeNamespaceMember({ handle: HANDLE, uid: 'uid-member' }, scope);
    expect(recording.appendedNamespaces).toEqual([HANDLE]);
  });
});

describe('updateNamespaceMemberRole handler', () => {
  let namespaceRepo: InMemoryNamespaceRepo;
  let auditRepo: InMemoryAuditRepository;
  beforeEach(() => {
    namespaceRepo = seededRepo();
    auditRepo = new InMemoryAuditRepository();
  });

  it('owner promotes a member to admin; returns entity-echo', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: ownerCaller });
    const result = await updateNamespaceMemberRole(
      { handle: HANDLE, uid: 'uid-member', role: 'admin' },
      scope,
    );
    expect(result.member.role).toBe('admin');
    expect(namespaceRepo.members.get(HANDLE)?.find((m) => m.uid === 'uid-member')?.role).toBe('admin');
  });

  it('admin cannot change roles (owner-only)', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: adminCaller });
    await expect(
      updateNamespaceMemberRole({ handle: HANDLE, uid: 'uid-member', role: 'admin' }, scope),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('cannot change the workspace owner’s role', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: ownerCaller });
    await expect(
      updateNamespaceMemberRole({ handle: HANDLE, uid: 'uid-owner', role: 'admin' }, scope),
    ).rejects.toBeInstanceOf(PreconditionFailedError);
  });

  it('unknown member surfaces as NotFoundError', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: ownerCaller });
    await expect(
      updateNamespaceMemberRole({ handle: HANDLE, uid: 'uid-ghost', role: 'admin' }, scope),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('emits namespace.member_role_changed on success', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, caller: ownerCaller });
    await updateNamespaceMemberRole({ handle: HANDLE, uid: 'uid-member', role: 'admin' }, scope);
    const events = auditRepo.getAll().filter((e) => e.action === 'namespace.member_role_changed');
    expect(events).toHaveLength(1);
    expect(events[0]?.entityId).toBe(HANDLE);
  });

  it('attributes the audit event to the mutated workspace (FK-valid on Postgres)', async () => {
    const recording = new RecordingAuditRepo();
    const scope = createTestScope({ namespaceRepo, auditRepo: recording, caller: ownerCaller });
    await updateNamespaceMemberRole({ handle: HANDLE, uid: 'uid-member', role: 'admin' }, scope);
    expect(recording.appendedNamespaces).toEqual([HANDLE]);
  });
});

async function modelRegistry(): Promise<InMemoryModelRegistryRepository> {
  const models = new InMemoryModelRegistryRepository();
  await models.upsert(registryEntry('openai/gpt-5.2'));
  await models.upsert(registryEntry('openai/gpt-4', { retiredAt: '2026-01-01T00:00:00.000Z' }));
  await models.upsert(registryEntry('acme/text-only', { supportsTools: false }));
  return models;
}

describe('updateNamespace default model', () => {
  it('sets the workspace default model and clears it with null', async () => {
    const namespaceRepo = seededRepo();
    const scope = createTestScope({ namespaceRepo, modelRegistryRepo: await modelRegistry(), caller: ownerCaller });
    expect((await updateNamespace({ handle: HANDLE, defaultModel: 'openai/gpt-5.2' }, scope)).namespace.defaultModel).toBe('openai/gpt-5.2');
    expect((await updateNamespace({ handle: HANDLE, defaultModel: null }, scope)).namespace.defaultModel).toBeUndefined();
  });

  it('refuses an unknown, retired or tool-less model', async () => {
    const scope = createTestScope({ namespaceRepo: seededRepo(), modelRegistryRepo: await modelRegistry(), caller: ownerCaller });
    for (const defaultModel of ['nobody/no-such-model', 'openai/gpt-4', 'acme/text-only']) {
      await expect(updateNamespace({ handle: HANDLE, defaultModel }, scope)).rejects.toBeInstanceOf(ValidationError);
    }
  });
});

describe('updateNamespace reasoning effort', () => {
  it('sets the workspace reasoning effort and clears it with default', async () => {
    const scope = createTestScope({ namespaceRepo: seededRepo(), caller: ownerCaller });
    expect((await updateNamespace({ handle: HANDLE, reasoningEffort: 'low' }, scope)).namespace.reasoningEffort).toBe('low');
    expect((await updateNamespace({ handle: HANDLE, reasoningEffort: 'default' }, scope)).namespace.reasoningEffort).toBeUndefined();
  });
});

describe('setMyModelSettings handler', () => {
  let namespaceRepo: InMemoryNamespaceRepo;
  let auditRepo: InMemoryAuditRepository;
  let models: InMemoryModelRegistryRepository;
  beforeEach(async () => {
    namespaceRepo = seededRepo();
    auditRepo = new InMemoryAuditRepository();
    models = await modelRegistry();
  });

  it('sets one setting without touching the other, then clears both, and audits it', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, modelRegistryRepo: models, caller: memberCaller });
    await setMyModelSettings({ handle: HANDLE, outputBudget: 'max' }, scope);
    const set = await setMyModelSettings({ handle: HANDLE, defaultModel: 'openai/gpt-5.2' }, scope);
    expect(set.member).toMatchObject({ uid: 'uid-member', outputBudget: 'max', defaultModel: 'openai/gpt-5.2' });

    const cleared = await setMyModelSettings({ handle: HANDLE, outputBudget: null, defaultModel: null }, scope);
    expect(cleared.member.outputBudget).toBeUndefined();
    expect(cleared.member.defaultModel).toBeUndefined();
    expect((await auditRepo.getAll()).map((event) => event.action)).toEqual([
      'namespace.member_model_settings_changed',
      'namespace.member_model_settings_changed',
      'namespace.member_model_settings_changed',
    ]);
  });

  it('sets and clears their own reasoning effort, and audits what it was before', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, modelRegistryRepo: models, caller: memberCaller });
    expect((await setMyModelSettings({ handle: HANDLE, reasoningEffort: 'high' }, scope)).member.reasoningEffort).toBe('high');
    expect((await setMyModelSettings({ handle: HANDLE, reasoningEffort: null }, scope)).member.reasoningEffort).toBeUndefined();
    const [, cleared] = await auditRepo.getAll();
    expect(cleared?.outputSnapshot).toMatchObject({ previous: { reasoningEffort: 'high' }, reasoningEffort: null });
  });

  it('refuses a retired or tool-less default model', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, modelRegistryRepo: models, caller: memberCaller });
    await expect(setMyModelSettings({ handle: HANDLE, defaultModel: 'openai/gpt-4' }, scope)).rejects.toBeInstanceOf(ValidationError);
    await expect(setMyModelSettings({ handle: HANDLE, defaultModel: 'acme/text-only' }, scope)).rejects.toBeInstanceOf(ValidationError);
  });

  it('refuses an API key, which has no member settings of its own', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo, modelRegistryRepo: models });
    await expect(setMyModelSettings({ handle: HANDLE, outputBudget: 'low' }, scope)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('404s a token restricted to another workspace, though its user is a member here', async () => {
    const scope = createTestScope({
      namespaceRepo, auditRepo, modelRegistryRepo: models,
      caller: restrictedTokenCaller('uid-member', 'other', 'tok-1'),
    });
    await expect(setMyModelSettings({ handle: HANDLE, outputBudget: 'low' }, scope)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('answers 404 to a non-member, so the workspace is not revealed', async () => {
    const scope = createTestScope({
      namespaceRepo, auditRepo, modelRegistryRepo: models,
      caller: userCaller('uid-stranger', ['other'], new Map([['other', 'member']])),
    });
    await expect(setMyModelSettings({ handle: HANDLE, outputBudget: 'low' }, scope)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('lets a member of a shared personal workspace set their own settings', async () => {
    namespaceRepo.seedNamespace({ handle: 'jane', type: 'personal', displayName: 'Jane', linkedUserId: 'uid-jane', createdAt: '2026-01-01T00:00:00.000Z' });
    namespaceRepo.seedMember('jane', { uid: 'uid-jane', role: 'owner', joinedAt: '2026-01-01T00:00:00.000Z' });
    namespaceRepo.seedMember('jane', { uid: 'uid-guest', role: 'member', joinedAt: '2026-01-02T00:00:00.000Z' });
    const scope = createTestScope({
      namespaceRepo, auditRepo, modelRegistryRepo: models,
      caller: userCaller('uid-guest', ['jane'], new Map([['jane', 'member']])),
    });
    const result = await setMyModelSettings({ handle: 'jane', outputBudget: 'low' }, scope);
    expect(result.member).toMatchObject({ uid: 'uid-guest', outputBudget: 'low' });
  });
});
