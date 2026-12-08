import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextResponse } from 'next/server';

const mockResolveSessionUserId = vi.fn();
const mockGetMembershipsForUser = vi.fn();
const mockGetWorkspaceProcessRoles = vi.fn();
const mockFindByHash = vi.fn();
const mockRecordUse = vi.fn();
const mockGetProfile = vi.fn();

vi.mock('@mediforce/platform-infra', () => ({
  getSharedPostgresClient: () => ({ db: {} }),
  resolveSessionUserId: (...args: unknown[]) => mockResolveSessionUserId(...args),
  getWorkspaceProcessRoles: (...args: unknown[]) => mockGetWorkspaceProcessRoles(...args),
  PostgresUserProfileRepository: class {
    getProfile(...args: unknown[]) {
      return mockGetProfile(...args);
    }
  },
  PostgresPersonalAccessTokenRepository: class {
    findByHash(...args: unknown[]) {
      return mockFindByHash(...args);
    }
    recordUse(...args: unknown[]) {
      return mockRecordUse(...args);
    }
  },
}));

const SESSION_COOKIE = { cookie: 'authjs.session-token=session-token-abc' };

import {
  resolveCallerIdentity,
  callerCanAccess,
  requireNamespaceAccess,
  filterByNamespace,
  type CallerIdentity,
} from '../api-auth';

const fakeNamespaceRepo = {
  getMembershipsForUser: mockGetMembershipsForUser,
} as never;

function makeRequest(headers: Record<string, string>): Request {
  return new Request('http://localhost/api/test', { headers });
}

describe('resolveCallerIdentity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Holding no process roles is the default state; the tests that care
    // override it.
    mockGetWorkspaceProcessRoles.mockResolvedValue(new Map());
    mockGetProfile.mockResolvedValue(null);
    process.env.PLATFORM_API_KEY = 'test-api-key';
  });

  it('returns apiKey identity for valid PLATFORM_API_KEY', async () => {
    const result = await resolveCallerIdentity(
      makeRequest({ 'X-Api-Key': 'test-api-key' }),
      fakeNamespaceRepo,
    );
    expect(result).toEqual({ kind: 'apiKey', isSystemActor: true });
  });

  it('rejects the retired PLATFORM_ADMIN_API_KEY with 401', async () => {
    vi.stubEnv('PLATFORM_ADMIN_API_KEY', 'admin-key');
    const result = await resolveCallerIdentity(
      makeRequest({ 'X-Api-Key': 'admin-key' }),
      fakeNamespaceRepo,
    ).finally(() => vi.unstubAllEnvs());
    expect(result).toBeInstanceOf(NextResponse);
    expect((result as NextResponse).status).toBe(401);
  });

  it('returns 401 for missing auth', async () => {
    const result = await resolveCallerIdentity(
      makeRequest({}),
      fakeNamespaceRepo,
    );
    expect(result).toBeInstanceOf(NextResponse);
    expect((result as NextResponse).status).toBe(401);
  });

  it('returns 401 for an invalid/expired session cookie', async () => {
    mockResolveSessionUserId.mockResolvedValue(null);
    const result = await resolveCallerIdentity(
      makeRequest(SESSION_COOKIE),
      fakeNamespaceRepo,
    );
    expect(result).toBeInstanceOf(NextResponse);
    expect((result as NextResponse).status).toBe(401);
  });

  it('returns user identity with namespaces + roles populated from getMembershipsForUser', async () => {
    mockResolveSessionUserId.mockResolvedValue('user-1');
    mockGetMembershipsForUser.mockResolvedValue([
      { handle: 'org-a', role: 'owner' },
      { handle: 'org-b', role: 'admin' },
      { handle: 'org-c', role: 'member' },
    ]);

    const result = await resolveCallerIdentity(
      makeRequest(SESSION_COOKIE),
      fakeNamespaceRepo,
    );

    expect(result).toEqual({
      kind: 'user',
      uid: 'user-1',
      namespaces: new Set(['org-a', 'org-b', 'org-c']),
      namespaceRoles: new Map([
        ['org-a', 'owner'],
        ['org-b', 'admin'],
        ['org-c', 'member'],
      ]),
      namespaceProcessRoles: new Map(),
      deploymentAdmin: false,
      isSystemActor: false,
      // Carried so a password change can revoke every session except this one.
      sessionToken: 'session-token-abc',
    });
  });

  it('carries the deployment-admin flag from the profile (ADR-0036)', async () => {
    mockResolveSessionUserId.mockResolvedValue('user-1');
    mockGetMembershipsForUser.mockResolvedValue([{ handle: 'solo', role: 'owner' }]);
    mockGetProfile.mockResolvedValue({ mustChangePassword: false, deploymentAdmin: true });

    const result = await resolveCallerIdentity(makeRequest(SESSION_COOKIE), fakeNamespaceRepo);

    expect(result).toMatchObject({ kind: 'user', uid: 'user-1', deploymentAdmin: true });
    expect(mockGetProfile).toHaveBeenCalledWith('user-1');
  });

  it('carries the caller’s process roles per namespace, omitting the empty ones', async () => {
    mockResolveSessionUserId.mockResolvedValue('user-1');
    mockGetMembershipsForUser.mockResolvedValue([
      { handle: 'org-a', role: 'owner' },
      { handle: 'org-b', role: 'member' },
    ]);
    mockGetWorkspaceProcessRoles.mockResolvedValue(
      new Map([['org-a', new Set(['reviewer', 'approver'])]]),
    );

    const result = (await resolveCallerIdentity(
      makeRequest(SESSION_COOKIE),
      fakeNamespaceRepo,
    )) as Extract<CallerIdentity, { kind: 'user' }>;

    // Absent means "holds no roles there", not "unknown" — org-b is a
    // membership with no grants, so it gets no entry rather than an empty set.
    expect(result.namespaceProcessRoles).toEqual(
      new Map([['org-a', new Set(['reviewer', 'approver'])]]),
    );
    expect(mockGetWorkspaceProcessRoles).toHaveBeenCalledWith({}, 'user-1');
  });

  it('drops process roles for a workspace the caller is no longer a member of', async () => {
    // Roles compose with Membership by AND (ADR-0019). The removal cascade
    // deletes these rows, so a grant surviving here is already a bug — this
    // filter keeps it from reaching a handler if one ever does.
    mockResolveSessionUserId.mockResolvedValue('user-1');
    mockGetMembershipsForUser.mockResolvedValue([{ handle: 'org-a', role: 'member' }]);
    mockGetWorkspaceProcessRoles.mockResolvedValue(
      new Map([
        ['org-a', new Set(['reviewer'])],
        ['org-gone', new Set(['approver'])],
      ]),
    );

    const result = (await resolveCallerIdentity(
      makeRequest(SESSION_COOKIE),
      fakeNamespaceRepo,
    )) as Extract<CallerIdentity, { kind: 'user' }>;

    expect(result.namespaceProcessRoles).toEqual(new Map([['org-a', new Set(['reviewer'])]]));
  });

  it('rejects wrong API key and falls through to the session check', async () => {
    const result = await resolveCallerIdentity(
      makeRequest({ 'X-Api-Key': 'wrong-key' }),
      fakeNamespaceRepo,
    );
    expect(result).toBeInstanceOf(NextResponse);
    expect((result as NextResponse).status).toBe(401);
  });
});

describe('resolveCallerIdentity — personal access tokens (ADR-0032)', () => {
  const PAT = 'mf_pat_0123456789abcdefghijklmnopqrstuvwxyzABCDEFG';

  function storedToken(overrides: Record<string, unknown> = {}) {
    return {
      id: 'tok-1',
      uid: 'user-1',
      name: 'CI bot',
      tokenPrefix: 'mf_pat_0123',
      namespace: null,
      expiresAt: null,
      lastUsedAt: null,
      revokedAt: null,
      createdAt: '2026-11-01T00:00:00.000Z',
      ...overrides,
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetWorkspaceProcessRoles.mockResolvedValue(new Map([['org-a', new Set(['reviewer'])], ['org-b', new Set(['approver'])]]));
    mockGetMembershipsForUser.mockResolvedValue([
      { handle: 'org-a', role: 'member' },
      { handle: 'org-b', role: 'admin' },
    ]);
    mockRecordUse.mockResolvedValue(undefined);
    mockGetProfile.mockResolvedValue({ mustChangePassword: false, deploymentAdmin: true });
    process.env.PLATFORM_API_KEY = 'test-api-key';
  });

  it('carries deployment admin through an unrestricted token, never a restricted one', async () => {
    mockFindByHash.mockResolvedValue(storedToken());
    const unrestricted = await resolveCallerIdentity(makeRequest({ Authorization: `Bearer ${PAT}` }), fakeNamespaceRepo);
    expect(unrestricted).toMatchObject({ deploymentAdmin: true });

    mockFindByHash.mockResolvedValue(storedToken({ namespace: 'org-a' }));
    const restricted = await resolveCallerIdentity(makeRequest({ Authorization: `Bearer ${PAT}` }), fakeNamespaceRepo);
    expect(restricted).toMatchObject({ deploymentAdmin: false });
  });

  it('resolves a Bearer token to its user, carrying the token id and no session', async () => {
    mockFindByHash.mockResolvedValue(storedToken());

    const result = await resolveCallerIdentity(makeRequest({ Authorization: `Bearer ${PAT}` }), fakeNamespaceRepo);

    expect(result).toMatchObject({ kind: 'user', uid: 'user-1', tokenId: 'tok-1', isSystemActor: false });
    const caller = result as Extract<CallerIdentity, { kind: 'user' }>;
    expect([...caller.namespaces]).toEqual(['org-a', 'org-b']);
    expect(caller.sessionToken).toBeUndefined();
    expect(mockResolveSessionUserId).not.toHaveBeenCalled();
  });

  it('accepts the token in X-Api-Key, so the CLI works unchanged', async () => {
    mockFindByHash.mockResolvedValue(storedToken());

    const result = await resolveCallerIdentity(makeRequest({ 'X-Api-Key': PAT }), fakeNamespaceRepo);

    expect(result).toMatchObject({ kind: 'user', uid: 'user-1', tokenId: 'tok-1' });
  });

  it('narrows a workspace-restricted token to that workspace, roles included', async () => {
    mockFindByHash.mockResolvedValue(storedToken({ namespace: 'org-a' }));

    const result = await resolveCallerIdentity(makeRequest({ Authorization: `Bearer ${PAT}` }), fakeNamespaceRepo);

    const caller = result as Extract<CallerIdentity, { kind: 'user' }>;
    expect([...caller.namespaces]).toEqual(['org-a']);
    expect([...caller.namespaceRoles.keys()]).toEqual(['org-a']);
    expect([...caller.namespaceProcessRoles.keys()]).toEqual(['org-a']);
    expect(caller.restrictedTo).toBe('org-a');
  });

  it.each([
    ['unknown', null],
    ['revoked', storedToken({ revokedAt: '2026-11-02T00:00:00.000Z' })],
    ['expired', storedToken({ expiresAt: '2026-11-02T00:00:00.000Z' })],
  ])('returns 401 for an %s token without falling through to the session cookie', async (_label, stored) => {
    mockFindByHash.mockResolvedValue(stored);
    mockResolveSessionUserId.mockResolvedValue('user-1');

    const result = await resolveCallerIdentity(
      makeRequest({ Authorization: `Bearer ${PAT}`, ...SESSION_COOKIE }),
      fakeNamespaceRepo,
    );

    expect(result).toBeInstanceOf(NextResponse);
    expect((result as NextResponse).status).toBe(401);
    expect(mockResolveSessionUserId).not.toHaveBeenCalled();
  });

  it('returns 401 for an unresolved token even when a valid session cookie rides along', async () => {
    mockFindByHash.mockResolvedValue(null);
    mockResolveSessionUserId.mockResolvedValue('user-1');

    const result = await resolveCallerIdentity(
      makeRequest({ 'X-Api-Key': PAT, ...SESSION_COOKIE }),
      fakeNamespaceRepo,
    );

    expect((result as NextResponse).status).toBe(401);
    expect(mockGetMembershipsForUser).not.toHaveBeenCalled();
  });

  it('records use only when lastUsedAt is stale', async () => {
    mockFindByHash.mockResolvedValue(storedToken({ lastUsedAt: new Date().toISOString() }));
    await resolveCallerIdentity(makeRequest({ Authorization: `Bearer ${PAT}` }), fakeNamespaceRepo);
    expect(mockRecordUse).not.toHaveBeenCalled();

    mockFindByHash.mockResolvedValue(storedToken({ lastUsedAt: null }));
    await resolveCallerIdentity(makeRequest({ Authorization: `Bearer ${PAT}` }), fakeNamespaceRepo);
    expect(mockRecordUse).toHaveBeenCalledWith('tok-1', expect.any(Date));
  });

  it('keeps PLATFORM_API_KEY the role-bypassing system actor', async () => {
    const result = await resolveCallerIdentity(makeRequest({ 'X-Api-Key': 'test-api-key' }), fakeNamespaceRepo);

    expect(result).toEqual({ kind: 'apiKey', isSystemActor: true });
    expect(mockFindByHash).not.toHaveBeenCalled();
  });
});

describe('callerCanAccess', () => {
  it('apiKey can access any namespace', () => {
    expect(callerCanAccess({ kind: 'apiKey', isSystemActor: true }, 'any-ns')).toBe(true);
  });

  it('user can access own namespace', () => {
    const caller: CallerIdentity = { kind: 'user', uid: 'u1', namespaces: new Set(['my-ns']), namespaceRoles: new Map([['my-ns', 'member']]), isSystemActor: false };
    expect(callerCanAccess(caller, 'my-ns')).toBe(true);
  });

  it('user cannot access other namespace', () => {
    const caller: CallerIdentity = { kind: 'user', uid: 'u1', namespaces: new Set(['my-ns']), namespaceRoles: new Map([['my-ns', 'member']]), isSystemActor: false };
    expect(callerCanAccess(caller, 'other-ns')).toBe(false);
  });
});

describe('requireNamespaceAccess', () => {
  it('returns null for apiKey', () => {
    expect(requireNamespaceAccess({ kind: 'apiKey', isSystemActor: true }, 'any')).toBeNull();
  });

  it('returns null for member', () => {
    const caller: CallerIdentity = { kind: 'user', uid: 'u1', namespaces: new Set(['ns']), namespaceRoles: new Map([['ns', 'member']]), isSystemActor: false };
    expect(requireNamespaceAccess(caller, 'ns')).toBeNull();
  });

  it('returns 403 for non-member', () => {
    const caller: CallerIdentity = { kind: 'user', uid: 'u1', namespaces: new Set(['ns']), namespaceRoles: new Map([['ns', 'member']]), isSystemActor: false };
    const result = requireNamespaceAccess(caller, 'other-ns');
    expect(result).toBeInstanceOf(NextResponse);
    expect(result!.status).toBe(403);
  });

  it('returns 403 for undefined namespace', () => {
    const caller: CallerIdentity = { kind: 'user', uid: 'u1', namespaces: new Set(['ns']), namespaceRoles: new Map([['ns', 'member']]), isSystemActor: false };
    const result = requireNamespaceAccess(caller, undefined);
    expect(result).toBeInstanceOf(NextResponse);
    expect(result!.status).toBe(403);
  });
});

describe('filterByNamespace', () => {
  const items = [
    { namespace: 'org-a', name: 'wf-1' },
    { namespace: 'org-b', name: 'wf-2' },
    { namespace: 'org-a', name: 'wf-3' },
  ];

  it('apiKey returns all', () => {
    expect(filterByNamespace({ kind: 'apiKey', isSystemActor: true }, items)).toEqual(items);
  });

  it('user sees only own namespace', () => {
    const caller: CallerIdentity = { kind: 'user', uid: 'u1', namespaces: new Set(['org-a']), namespaceRoles: new Map([['org-a', 'member']]), isSystemActor: false };
    expect(filterByNamespace(caller, items)).toEqual([
      { namespace: 'org-a', name: 'wf-1' },
      { namespace: 'org-a', name: 'wf-3' },
    ]);
  });

  it('user with no matching namespace sees nothing', () => {
    const caller: CallerIdentity = { kind: 'user', uid: 'u1', namespaces: new Set(['org-c']), namespaceRoles: new Map([['org-c', 'member']]), isSystemActor: false };
    expect(filterByNamespace(caller, items)).toEqual([]);
  });
});
