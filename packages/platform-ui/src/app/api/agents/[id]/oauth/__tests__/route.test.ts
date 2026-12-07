import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import type { AgentOAuthToken } from '@mediforce/platform-core';

// ---- Mocks ----

const mockResolveSessionUserId = vi.fn();
const mockTokenListByAgent = vi.fn();
const mockGetMember = vi.fn();
const mockGetMembershipsForUser = vi.fn();

vi.mock('@mediforce/platform-infra', () => ({
  getSharedPostgresClient: () => ({ db: {} }),
  resolveSessionUserId: (...args: unknown[]) => mockResolveSessionUserId(...args),
  // `resolveCallerIdentity` resolves the caller's process roles alongside
  // their memberships (ADR-0019). No route under test reads them, so an
  // empty map is the honest stub.
  getWorkspaceProcessRoles: async () => new Map(),
  // …and their profile, for the deployment-admin flag (ADR-0036). No profile
  // row is the state of every user nobody granted.
  PostgresUserProfileRepository: class {
    async getProfile() {
      return null;
    }
  },
}));

vi.mock('@/lib/platform-services', () => ({
  getPlatformServices: () => ({
    agentOAuthTokenRepo: { listByAgent: mockTokenListByAgent },
    namespaceRepo: {
      getMember: mockGetMember,
      getMembershipsForUser: mockGetMembershipsForUser,
    },
  }),
}));

const memberAppsilon = {
  uid: 'uid-1',
  role: 'member' as const,
  joinedAt: '2026-01-01T00:00:00.000Z',
};

import { GET } from '../route';

// ---- Helpers ----

function makeGetRequest(
  agentId: string,
  namespace: string | null,
  sessionCookie: string | null = 'authjs.session-token=tok-123',
): NextRequest {
  const url = new URL(`http://localhost/api/agents/${agentId}/oauth`);
  if (namespace !== null) url.searchParams.set('namespace', namespace);
  const headers: Record<string, string> = {};
  if (sessionCookie !== null) headers.cookie = sessionCookie;
  return new NextRequest(url.toString(), { method: 'GET', headers });
}

const makeParams = (id: string) => Promise.resolve({ id });

function buildToken(
  overrides: Partial<AgentOAuthToken & { serverName: string }> = {},
): AgentOAuthToken & { serverName: string } {
  return {
    serverName: 'gh',
    provider: 'github',
    accessToken: 'access-token-xyz',
    refreshToken: 'refresh-token-xyz',
    expiresAt: 1_800_000_000_000,
    scope: 'repo read:user',
    providerUserId: '12345',
    accountLogin: '@testuser',
    connectedAt: 1_700_000_000_000,
    connectedBy: 'uid-1',
    ...overrides,
  };
}

// ---- Tests ----

describe('GET /api/agents/:id/oauth', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockResolveSessionUserId.mockResolvedValue('uid-1');
    mockGetMember.mockResolvedValue(memberAppsilon);
    mockGetMembershipsForUser.mockResolvedValue([{ handle: 'appsilon', role: 'member' as const }]);
  });

  it('[DATA] returns tokens with public fields only (no access/refresh tokens)', async () => {
    mockTokenListByAgent.mockResolvedValue([buildToken()]);

    const res = await GET(
      makeGetRequest('agent-1', 'appsilon'),
      { params: makeParams('agent-1') },
    );
    const json = (await res.json()) as { tokens: Array<Record<string, unknown>> };

    expect(res.status).toBe(200);
    expect(json.tokens).toHaveLength(1);
    const entry = json.tokens[0];
    expect(entry.serverName).toBe('gh');
    expect(entry.provider).toBe('github');
    expect(entry.accountLogin).toBe('@testuser');
    expect(entry.providerUserId).toBe('12345');
    expect(entry.scope).toBe('repo read:user');
    expect(entry.expiresAt).toBe(1_800_000_000_000);
    expect(entry.connectedAt).toBe(1_700_000_000_000);
    expect(entry.connectedBy).toBe('uid-1');
    expect(entry).not.toHaveProperty('accessToken');
    expect(entry).not.toHaveProperty('refreshToken');
  });

  it('[DATA] returns multiple tokens for different servers', async () => {
    mockTokenListByAgent.mockResolvedValue([
      buildToken({ serverName: 'gh-one', accountLogin: '@one' }),
      buildToken({ serverName: 'gh-two', accountLogin: '@two' }),
    ]);

    const res = await GET(
      makeGetRequest('agent-1', 'appsilon'),
      { params: makeParams('agent-1') },
    );
    const json = (await res.json()) as { tokens: Array<Record<string, unknown>> };

    expect(res.status).toBe(200);
    expect(json.tokens).toHaveLength(2);
    expect(json.tokens.map((t) => t.serverName).sort()).toEqual(['gh-one', 'gh-two']);
  });

  it('[DATA] returns empty array when no tokens exist', async () => {
    mockTokenListByAgent.mockResolvedValue([]);

    const res = await GET(
      makeGetRequest('agent-1', 'appsilon'),
      { params: makeParams('agent-1') },
    );
    const json = (await res.json()) as { tokens: unknown[] };

    expect(res.status).toBe(200);
    expect(json.tokens).toEqual([]);
  });

  it('[ERROR] 401 when session cookie missing', async () => {
    const res = await GET(
      makeGetRequest('agent-1', 'appsilon', null),
      { params: makeParams('agent-1') },
    );
    expect(res.status).toBe(401);
    expect(mockTokenListByAgent).not.toHaveBeenCalled();
  });

  it('[ERROR] 401 when session cannot be resolved', async () => {
    mockResolveSessionUserId.mockResolvedValue(null);

    const res = await GET(
      makeGetRequest('agent-1', 'appsilon'),
      { params: makeParams('agent-1') },
    );
    expect(res.status).toBe(401);
  });

  it('[ERROR] 400 when namespace missing', async () => {
    const res = await GET(
      makeGetRequest('agent-1', null),
      { params: makeParams('agent-1') },
    );
    expect(res.status).toBe(400);
    expect(mockTokenListByAgent).not.toHaveBeenCalled();
  });

  it('[ISOLATION] queries scoped to the requested namespace + agent', async () => {
    mockGetMembershipsForUser.mockResolvedValue([{ handle: 'other-ns', role: 'member' as const }]);
    mockTokenListByAgent.mockResolvedValue([]);

    await GET(
      makeGetRequest('other-agent', 'other-ns'),
      { params: makeParams('other-agent') },
    );

    expect(mockTokenListByAgent).toHaveBeenCalledWith('other-ns', 'other-agent');
  });

  it('[AUTHZ] caller who is not a member of the namespace gets an empty list', async () => {
    mockTokenListByAgent.mockResolvedValue([]);

    const res = await GET(
      makeGetRequest('agent-1', 'other-ns'),
      { params: makeParams('agent-1') },
    );
    const json = (await res.json()) as { tokens: unknown[] };

    expect(res.status).toBe(200);
    expect(json.tokens).toEqual([]);
    expect(mockTokenListByAgent).not.toHaveBeenCalled();
  });

  it('[AUTHZ] membership is read once from getMembershipsForUser per request', async () => {
    mockTokenListByAgent.mockResolvedValue([]);

    await GET(
      makeGetRequest('agent-1', 'appsilon'),
      { params: makeParams('agent-1') },
    );
    expect(mockGetMembershipsForUser).toHaveBeenCalledWith('uid-1');
  });
});
