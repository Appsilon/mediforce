import { describe, it, expect, beforeEach } from 'vitest';
import type { UserDirectoryService } from '@mediforce/platform-core';
import {
  InMemoryAuditRepository,
  InMemoryImageCatalogRepository,
  InMemoryUserDirectoryService,
} from '@mediforce/platform-core/testing';
import { DEFAULT_IMAGE_CATALOG_ENTRIES } from '@mediforce/platform-core';
import { InMemoryNamespaceRepo, createTestScope, restrictedTokenCaller, stubUserDirectory, userCaller } from '../../../testing/index';
import { getMe } from '../get-me';
import { ForbiddenError, ValidationError } from '../../../errors';

function directoryWith(uid: string, metadata: { email: string | null; displayName: string | null }): UserDirectoryService {
  return stubUserDirectory({
    async getUserMetadata(requested: string) {
      if (requested !== uid) return null;
      return { ...metadata, lastSignInTime: null, photoURL: null };
    },
  });
}

describe('getMe handler', () => {
  let namespaceRepo: InMemoryNamespaceRepo;
  let auditRepo: InMemoryAuditRepository;

  beforeEach(() => {
    namespaceRepo = new InMemoryNamespaceRepo();
    auditRepo = new InMemoryAuditRepository();
  });

  it('rejects apiKey caller without an explicit uid (no identity to attribute)', async () => {
    const scope = createTestScope({ namespaceRepo, auditRepo });
    const error = await getMe({}, scope).catch((reason) => reason);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).message).toBe(
      'apiKey caller must pass `uid` to GET /api/users/me — there is no implicit identity for system actors',
    );
  });

  it('apiKey caller may target a uid explicitly (admin / CLI escape hatch)', async () => {
    const directory = directoryWith('uid-1', { email: 'alice@example.test', displayName: 'Alice' });
    const scope = createTestScope({ namespaceRepo, auditRepo, userDirectory: directory });

    const result = await getMe({ uid: 'uid-1' }, scope);

    expect(result.user.uid).toBe('uid-1');
    expect(result.namespaces[0]?.handle).toBe('alice');
  });

  it('rejects a user caller asking for a different uid', async () => {
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      caller: userCaller('uid-1', []),
    });

    await expect(getMe({ uid: 'uid-other' }, scope)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('shows a restricted token only its workspace, and bootstraps nothing outside it', async () => {
    namespaceRepo.seedNamespace({ handle: 'org-a', type: 'organization', displayName: 'A', createdAt: '2026-01-01T00:00:00.000Z' });
    namespaceRepo.seedNamespace({ handle: 'org-b', type: 'organization', displayName: 'B', createdAt: '2026-01-01T00:00:00.000Z' });
    namespaceRepo.seedMember('org-a', { uid: 'uid-1', role: 'member', joinedAt: '2026-01-01T00:00:00.000Z' });
    namespaceRepo.seedMember('org-b', { uid: 'uid-1', role: 'admin', joinedAt: '2026-01-01T00:00:00.000Z' });
    const directory = directoryWith('uid-1', { email: 'alice@example.test', displayName: 'Alice' });
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      userDirectory: directory,
      caller: restrictedTokenCaller('uid-1', 'org-a', 'tok-1'),
    });

    const result = await getMe({}, scope);

    expect(result.namespaces.map((n) => n.handle)).toEqual(['org-a']);
    expect(namespaceRepo.namespaces.has('alice')).toBe(false);
    expect(auditRepo.getAll()).toEqual([]);
  });

  it('creates personal namespace inline when missing and returns it as owner', async () => {
    const directory = directoryWith('uid-1', { email: 'alice@example.test', displayName: 'Alice' });
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      userDirectory: directory,
      caller: userCaller('uid-1', []),
    });

    const result = await getMe({}, scope);

    expect(result.user).toEqual({
      uid: 'uid-1',
      email: 'alice@example.test',
      displayName: 'Alice',
      mustChangePassword: false,
      hasPassword: false,
      deploymentAdmin: false,
    });
    expect(result.namespaces).toHaveLength(1);
    expect(result.namespaces[0]).toMatchObject({
      handle: 'alice',
      type: 'personal',
      role: 'owner',
    });
    expect(namespaceRepo.namespaces.get('alice')?.linkedUserId).toBe('uid-1');
    const members = namespaceRepo.members.get('alice') ?? [];
    expect(members.map((m) => m.uid)).toEqual(['uid-1']);
  });

  it('emits user.personal_namespace_created exactly once when bootstrap runs', async () => {
    const directory = directoryWith('uid-1', { email: 'alice@example.test', displayName: 'Alice' });
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      userDirectory: directory,
      caller: userCaller('uid-1', []),
    });

    await getMe({}, scope);

    const events = auditRepo.getAll().filter((e) => e.action === 'user.personal_namespace_created');
    expect(events).toHaveLength(1);
    expect(events[0]?.entityId).toBe('alice');
  });

  it('seeds the bootstrapped workspace with the images a step falls back to (#1376)', async () => {
    // Most workspaces are born here, not in `createNamespace`, so seeding only
    // the hand-made path would leave the majority on the empty catalog.
    const directory = directoryWith('uid-1', { email: 'alice@example.test', displayName: 'Alice' });
    const imageCatalogRepo = new InMemoryImageCatalogRepository();
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      imageCatalogRepo,
      userDirectory: directory,
      caller: userCaller('uid-1', []),
    });

    await getMe({}, scope);

    expect((await imageCatalogRepo.list('alice')).map((entry) => entry.source)).toEqual(
      DEFAULT_IMAGE_CATALOG_ENTRIES.map((seed) => ({ kind: 'referenced', reference: seed.reference })),
    );
    const created = auditRepo.getAll().find((e) => e.action === 'user.personal_namespace_created');
    expect(created?.outputSnapshot).toMatchObject({
      seededImageCatalogEntries: DEFAULT_IMAGE_CATALOG_ENTRIES.length,
    });
  });

  it('still answers the profile read when the catalog seed fails', async () => {
    // Every signed-in client blocks on this read, so a catalog that refuses
    // its rows must cost the rows and not the session.
    const directory = directoryWith('uid-1', { email: 'alice@example.test', displayName: 'Alice' });
    const imageCatalogRepo = new InMemoryImageCatalogRepository();
    imageCatalogRepo.upsert = async () => {
      throw new Error('image catalog unavailable');
    };
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      imageCatalogRepo,
      userDirectory: directory,
      caller: userCaller('uid-1', []),
    });

    const result = await getMe({}, scope);

    expect(result.namespaces[0]).toMatchObject({ handle: 'alice', type: 'personal' });
    const created = auditRepo.getAll().find((e) => e.action === 'user.personal_namespace_created');
    expect(created?.outputSnapshot).toMatchObject({ seededImageCatalogEntries: 0 });
  });

  it('grants the owner workflow-manager on the workspace it bootstraps', async () => {
    // ADR-0020: the same grant `createNamespace` writes for an organization.
    // A personal workspace is the one workspace nobody creates by hand, so
    // without this its owner holds the role only where migration 0046 reached
    // — and a workspace bootstrapped after that migration ran has no holder of
    // the role every gated list and every restricted step names.
    const directory = new InMemoryUserDirectoryService();
    directory.addUser({ uid: 'uid-1', email: 'alice@example.test', displayName: 'Alice' });
    directory.addMember('uid-1', 'alice');
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      userDirectory: directory,
      caller: userCaller('uid-1', []),
    });

    await getMe({}, scope);

    expect(await directory.getGrantsForUser('uid-1', 'alice')).toEqual([
      { role: 'workflow-manager', workflowName: null },
    ]);
    const created = auditRepo.getAll().find((e) => e.action === 'user.personal_namespace_created');
    expect(created?.outputSnapshot).toMatchObject({ ownerRoleGranted: true });
  });

  it('still returns the profile when the role grant fails, and says so in the audit trail', async () => {
    // Every signed-in client blocks on this read before it can render, so a
    // directory that refuses the grant must cost the role, not the session.
    const directory = stubUserDirectory({
      async getUserMetadata() {
        return { email: 'alice@example.test', displayName: 'Alice', lastSignInTime: null, photoURL: null };
      },
      async grantRole() {
        throw new Error('directory unavailable');
      },
    });
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      userDirectory: directory,
      caller: userCaller('uid-1', []),
    });

    const result = await getMe({}, scope);

    expect(result.namespaces[0]?.handle).toBe('alice');
    const created = auditRepo.getAll().find((e) => e.action === 'user.personal_namespace_created');
    expect(created?.outputSnapshot).toMatchObject({ ownerRoleGranted: false });
  });

  it('does not create or emit when personal namespace already exists', async () => {
    namespaceRepo.seedNamespace({
      handle: 'alice',
      type: 'personal',
      displayName: 'Alice',
      linkedUserId: 'uid-1',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    namespaceRepo.seedMember('alice', {
      uid: 'uid-1',
      role: 'owner',
      joinedAt: '2026-01-01T00:00:00.000Z',
    });
    const directory = directoryWith('uid-1', { email: 'alice@example.test', displayName: 'Alice' });
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      userDirectory: directory,
      caller: userCaller('uid-1', ['alice']),
    });

    const result = await getMe({}, scope);

    expect(result.namespaces).toHaveLength(1);
    expect(result.namespaces[0]?.handle).toBe('alice');
    expect(auditRepo.getAll().some((e) => e.action === 'user.personal_namespace_created')).toBe(false);
  });

  it('is idempotent across repeat calls — only the first creates', async () => {
    const directory = directoryWith('uid-1', { email: 'alice@example.test', displayName: 'Alice' });
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      userDirectory: directory,
      caller: userCaller('uid-1', []),
    });

    await getMe({}, scope);
    // Second call: simulate the route layer rebuilding scope.caller from the
    // bootstrapped membership (which is what `resolveCallerIdentity` does).
    const scope2 = createTestScope({
      namespaceRepo,
      auditRepo,
      userDirectory: directory,
      caller: userCaller('uid-1', ['alice'], new Map([['alice', 'owner']])),
    });
    const second = await getMe({}, scope2);

    expect(second.namespaces).toHaveLength(1);
    const createdEvents = auditRepo.getAll().filter((e) => e.action === 'user.personal_namespace_created');
    expect(createdEvents).toHaveLength(1);
  });

  it('includes organization memberships with their role alongside the personal namespace', async () => {
    namespaceRepo.seedNamespace({
      handle: 'acme',
      type: 'organization',
      displayName: 'Acme Co.',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    namespaceRepo.seedMember('acme', {
      uid: 'uid-1',
      role: 'admin',
      joinedAt: '2026-02-01T00:00:00.000Z',
    });
    const directory = directoryWith('uid-1', { email: 'alice@example.test', displayName: 'Alice' });
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      userDirectory: directory,
      caller: userCaller('uid-1', ['acme'], new Map([['acme', 'admin']])),
    });

    const result = await getMe({}, scope);

    const handlesAndRoles = result.namespaces.map((n) => [n.handle, n.role]).sort();
    expect(handlesAndRoles).toEqual([
      ['acme', 'admin'],
      ['alice', 'owner'],
    ]);
  });

  it('returns nullable user fields when userDirectory is unconfigured', async () => {
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      userDirectory: null,
      caller: userCaller('uid-1', []),
    });

    const result = await getMe({}, scope);

    expect(result.user.email).toBeNull();
    expect(result.user.displayName).toBeNull();
    // No userDirectory → email is null, so generateHandle falls back to the
    // uid as seed. `'uid-1'` is already a valid handle, so no further
    // transformation; the PERSONAL_HANDLE_FALLBACK ('user') only kicks in
    // when the seed sanitises down to an empty string.
    expect(result.namespaces[0]?.handle).toBe('uid-1');
  });

  it('appends a numeric suffix when the base handle is already taken', async () => {
    namespaceRepo.seedNamespace({
      handle: 'alice',
      type: 'personal',
      displayName: 'someone else',
      linkedUserId: 'uid-other',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const directory = directoryWith('uid-1', { email: 'alice@example.test', displayName: 'Alice' });
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      userDirectory: directory,
      caller: userCaller('uid-1', []),
    });

    const result = await getMe({}, scope);

    expect(result.namespaces[0]?.handle).toBe('alice-2');
    expect(result.namespaces[0]?.role).toBe('owner');
  });

  it('projects mustChangePassword: false when no users/{uid} profile exists', async () => {
    const directory = directoryWith('uid-marek', { email: 'marek@example.test', displayName: 'Marek' });
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      userDirectory: directory,
      caller: userCaller('uid-marek', []),
    });

    const result = await getMe({}, scope);

    expect(result.user.mustChangePassword).toBe(false);
  });

  it('projects mustChangePassword: true when the profile flag is set', async () => {
    const { InMemoryUserProfileRepository } = await import('@mediforce/platform-core/testing');
    const userProfileRepo = new InMemoryUserProfileRepository();
    await userProfileRepo.setMustChangePassword('uid-marek', true);
    const directory = directoryWith('uid-marek', { email: 'marek@example.test', displayName: 'Marek' });
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      userProfileRepo,
      userDirectory: directory,
      caller: userCaller('uid-marek', []),
    });

    const result = await getMe({}, scope);

    expect(result.user.mustChangePassword).toBe(true);
  });

  it('projects mustChangePassword: false for a stale flag when password auth is disabled', async () => {
    const { InMemoryUserProfileRepository } = await import('@mediforce/platform-core/testing');
    const userProfileRepo = new InMemoryUserProfileRepository();
    await userProfileRepo.setMustChangePassword('uid-marek', true);
    const directory = directoryWith('uid-marek', { email: 'marek@example.test', displayName: 'Marek' });
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      userProfileRepo,
      userDirectory: directory,
      caller: userCaller('uid-marek', []),
      passwordAuthEnabled: false,
    });

    const result = await getMe({}, scope);

    expect(result.user.mustChangePassword).toBe(false);
    // The row is left intact — re-enabling password auth restores the gate.
    expect((await userProfileRepo.getProfile('uid-marek'))?.mustChangePassword).toBe(true);
  });

  describe('federated accounts (#1048)', () => {
    async function gatedScope(linkedProvider: string | null) {
      const { InMemoryUserProfileRepository, InMemoryCredentialsRepository } = await import('@mediforce/platform-core/testing');
      const userProfileRepo = new InMemoryUserProfileRepository();
      await userProfileRepo.setMustChangePassword('uid-marek', true);
      const credentialsRepo = new InMemoryCredentialsRepository();
      if (linkedProvider !== null) credentialsRepo.seedFederatedAccount('uid-marek', linkedProvider);
      const directory = directoryWith('uid-marek', { email: 'marek@example.test', displayName: 'Marek' });
      const scope = createTestScope({
        namespaceRepo,
        auditRepo,
        userProfileRepo,
        credentialsRepo,
        userDirectory: directory,
        caller: userCaller('uid-marek', []),
      });
      return { scope, userProfileRepo };
    }

    it('projects mustChangePassword: false for a user with a linked Google account', async () => {
      const { scope, userProfileRepo } = await gatedScope('google');

      const result = await getMe({}, scope);

      expect(result.user.mustChangePassword).toBe(false);
      // Projected, not cleared — the stored flag is untouched.
      expect((await userProfileRepo.getProfile('uid-marek'))?.mustChangePassword).toBe(true);
    });

    it('projects mustChangePassword: false for a user with a linked customer-sso OIDC account', async () => {
      const { scope } = await gatedScope('customer-sso');

      const result = await getMe({}, scope);

      expect(result.user.mustChangePassword).toBe(false);
    });

    it('keeps mustChangePassword: true for an email-only (magic-link) user', async () => {
      const { scope } = await gatedScope(null);

      const result = await getMe({}, scope);

      expect(result.user.mustChangePassword).toBe(true);
    });
  });

  it('projects deploymentAdmin from the profile, false when no profile exists (#1389)', async () => {
    const { InMemoryUserProfileRepository } = await import('@mediforce/platform-core/testing');
    const userProfileRepo = new InMemoryUserProfileRepository();
    const directory = directoryWith('uid-marek', { email: 'marek@example.test', displayName: 'Marek' });
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      userProfileRepo,
      userDirectory: directory,
      caller: userCaller('uid-marek', []),
    });

    expect((await getMe({}, scope)).user.deploymentAdmin).toBe(false);
    await userProfileRepo.setDeploymentAdmin('uid-marek', true);
    expect((await getMe({}, scope)).user.deploymentAdmin).toBe(true);
  });

  it('projects deploymentAdmin: false through a token restricted to one workspace', async () => {
    const { InMemoryUserProfileRepository } = await import('@mediforce/platform-core/testing');
    const userProfileRepo = new InMemoryUserProfileRepository();
    await userProfileRepo.setDeploymentAdmin('uid-1', true);
    namespaceRepo.seedNamespace({ handle: 'org-a', type: 'organization', displayName: 'A', createdAt: '2026-01-01T00:00:00.000Z' });
    namespaceRepo.seedMember('org-a', { uid: 'uid-1', role: 'member', joinedAt: '2026-01-01T00:00:00.000Z' });
    const scope = createTestScope({
      namespaceRepo,
      auditRepo,
      userProfileRepo,
      caller: restrictedTokenCaller('uid-1', 'org-a', 'tok-1'),
    });

    expect((await getMe({}, scope)).user.deploymentAdmin).toBe(false);
  });

  it('projects hasPassword from the credentials port', async () => {
    const { InMemoryCredentialsRepository } = await import('@mediforce/platform-core/testing');
    const directory = directoryWith('uid-marek', { email: 'marek@example.test', displayName: 'Marek' });

    const withoutPassword = new InMemoryCredentialsRepository();
    const noneResult = await getMe(
      {},
      createTestScope({
        namespaceRepo,
        auditRepo,
        userDirectory: directory,
        credentialsRepo: withoutPassword,
        caller: userCaller('uid-marek', []),
      }),
    );
    expect(noneResult.user.hasPassword).toBe(false);

    const withPassword = new InMemoryCredentialsRepository();
    await withPassword.setPasswordHash('uid-marek', '$2b$04$notarealhashbutstoredallthesame');
    const setResult = await getMe(
      {},
      createTestScope({
        namespaceRepo,
        auditRepo,
        userDirectory: directory,
        credentialsRepo: withPassword,
        caller: userCaller('uid-marek', []),
      }),
    );
    expect(setResult.user.hasPassword).toBe(true);
  });
});
