import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import type {
  AgentDefinition,
  AgentOAuthToken,
  Namespace,
  OAuthProviderConfig,
} from '@mediforce/platform-core';
import {
  InMemoryAgentOAuthTokenRepository,
  InMemoryOAuthProviderRepository,
} from '@mediforce/platform-core/testing';

// ---- Shared state + fake platform services ----
//
// `vi.hoisted` so the state and its closures exist before `vi.mock`'s
// factory is evaluated — same pattern as mcp-journey.test.ts.
const fake = vi.hoisted(() => {
  const agents = new Map<string, unknown>();
  const namespaces = new Map<string, unknown>();
  // members[namespaceHandle][uid] = { uid, role, joinedAt }
  const members = new Map<string, Map<string, unknown>>();
  const oauthProviderRepo = {} as unknown;
  const agentOAuthTokenRepo = {} as unknown;

  const services = {
    namespaceRepo: {
      getNamespace: async (handle: string) => namespaces.get(handle) ?? null,
      getMember: async (handle: string, uid: string) =>
        members.get(handle)?.get(uid) ?? null,
      getNamespacesByUser: async (uid: string) => {
        const result: Array<{ handle: string }> = [];
        for (const [handle, byUid] of members.entries()) {
          if (byUid.has(uid)) result.push({ handle });
        }
        return result;
      },
      getMembershipsForUser: async (uid: string) => {
        const out: Array<{ handle: string; role: 'owner' | 'admin' | 'member' }> = [];
        for (const [handle, byUid] of members.entries()) {
          const member = byUid.get(uid) as
            | { role: 'owner' | 'admin' | 'member' }
            | undefined;
          if (member) out.push({ handle, role: member.role });
        }
        return out;
      },
    },
    agentDefinitionRepo: {
      getById: async (id: string) => agents.get(id) ?? null,
    },
    // The HTTP server the journey agent binds to; its auth names the provider.
    toolCatalogRepo: {
      getById: async (_namespace: string, id: string) =>
        id === 'github-mcp'
          ? {
              id,
              type: 'http',
              url: 'https://api.example.com/mcp',
              auth: { type: 'oauth', provider: 'github', headerName: 'Authorization', headerValueTemplate: 'Bearer {token}' },
            }
          : null,
    },
    auditRepo: {
      append: async (_event: unknown) => undefined,
    },
    oauthProviderRepo,
    agentOAuthTokenRepo,
    auditRepo: {
      append: async () => undefined,
      getByEntity: async () => [],
      getByProcess: async () => [],
      getByProcessInNamespaces: async () => [],
      getByActor: async () => [],
    },
  };

  return {
    state: { agents, namespaces, members },
    services,
    // Replaced per-test by `beforeEach` so each test has fresh repos.
    setRepos(options: {
      oauthProviderRepo: unknown;
      agentOAuthTokenRepo: unknown;
    }): void {
      (services as { oauthProviderRepo: unknown }).oauthProviderRepo = options.oauthProviderRepo;
      (services as { agentOAuthTokenRepo: unknown }).agentOAuthTokenRepo = options.agentOAuthTokenRepo;
    },
    addMember(handle: string, uid: string, role: 'owner' | 'admin' | 'member'): void {
      const forNs = members.get(handle) ?? new Map<string, unknown>();
      forNs.set(uid, {
        uid,
        role,
        joinedAt: '2026-01-01T00:00:00.000Z',
      });
      members.set(handle, forNs);
    },
  };
});

const mockResolveSessionUserId = vi.hoisted(() => vi.fn());

vi.mock('@/lib/platform-services', () => ({
  getPlatformServices: () => fake.services,
}));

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

// Route handlers imported AFTER vi.mock declarations so they resolve the
// aliased `@/lib/platform-services` and `@mediforce/platform-infra` to the
// fakes above.
import * as adminProvidersRoute from '@/app/api/admin/oauth-providers/route';
import * as oauthStartRoute from '@/app/api/agents/[id]/oauth/[provider]/start/route';
import * as oauthTokenRoute from '@/app/api/agents/[id]/oauth/[provider]/route';
import * as oauthListRoute from '@/app/api/agents/[id]/oauth/route';
import * as oauthCallbackRoute from '@/app/api/oauth/[provider]/callback/route';

// ---- Fixtures ----

const APPSILON: Namespace = {
  handle: 'appsilon',
  type: 'organization',
  displayName: 'Appsilon',
  createdAt: '2026-01-01T00:00:00.000Z',
};

const UID = 'firebase-uid-1';
const PLATFORM_SECRET = 'test-platform-secret';

const providerCreateInput = {
  id: 'github',
  name: 'GitHub',
  clientId: 'client-id-xyz',
  clientSecret: 'client-secret-xyz',
  authorizeUrl: 'https://github.com/login/oauth/authorize',
  tokenUrl: 'https://github.com/login/oauth/access_token',
  revokeUrl: 'https://api.github.com/applications/client-id-xyz/token',
  userInfoUrl: 'https://api.github.com/user',
  scopes: ['repo', 'read:user'],
};

function buildAgentWithOAuthBinding(): AgentDefinition {
  return {
    id: 'agent-1',
    kind: 'plugin',
    runtimeId: 'claude-code-agent',
    name: 'Journey Agent',
    iconName: 'Bot',
    description: '',
    foundationModel: 'anthropic/claude-sonnet-4',
    systemPrompt: '',
    inputDescription: '',
    outputDescription: '',
    mcpServers: {
      gh: { type: 'http', catalogId: 'github-mcp' },
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function tokenExchangeResponse(overrides: Record<string, unknown> = {}): Response {
  return new Response(
    JSON.stringify({
      access_token: 'gho_journey_access',
      refresh_token: 'gho_journey_refresh',
      expires_in: 3600,
      scope: 'repo read:user',
      token_type: 'bearer',
      ...overrides,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

function userInfoResponse(overrides: Record<string, unknown> = {}): Response {
  return new Response(
    JSON.stringify({ id: 10001, login: 'journey-user', ...overrides }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

// ---- HTTP helpers ----

function adminListProviders(ns: string): Promise<Response> {
  const url = new URL(`http://localhost/api/admin/oauth-providers?namespace=${ns}`);
  const req = new NextRequest(url.toString(), {
    headers: { cookie: 'authjs.session-token=tok-123' },
  });
  return Promise.resolve(adminProvidersRoute.GET(req));
}

function adminCreateProvider(ns: string, body: unknown): Promise<Response> {
  const url = new URL(`http://localhost/api/admin/oauth-providers?namespace=${ns}`);
  const req = new NextRequest(url.toString(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      cookie: 'authjs.session-token=tok-123',
    },
    body: JSON.stringify(body),
  });
  return Promise.resolve(adminProvidersRoute.POST(req));
}

function userStartOAuth(
  agentId: string,
  providerSlug: string,
  ns: string,
  serverName: string,
): Promise<Response> {
  const url = new URL(
    `http://localhost/api/agents/${agentId}/oauth/${providerSlug}/start?namespace=${ns}`,
  );
  const req = new NextRequest(url.toString(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      cookie: 'authjs.session-token=tok-123',
    },
    body: JSON.stringify({ serverName }),
  });
  return Promise.resolve(
    oauthStartRoute.POST(req, {
      params: Promise.resolve({ id: agentId, provider: providerSlug }),
    }),
  );
}

function userCallback(
  providerSlug: string,
  state: string,
  code: string,
): Promise<Response> {
  const url = new URL(
    `http://localhost/api/oauth/${providerSlug}/callback?code=${code}&state=${encodeURIComponent(state)}`,
  );
  const req = new NextRequest(url.toString());
  return Promise.resolve(
    oauthCallbackRoute.GET(req, {
      params: Promise.resolve({ provider: providerSlug }),
    }),
  );
}

function userListOAuthTokens(agentId: string, ns: string): Promise<Response> {
  const url = new URL(
    `http://localhost/api/agents/${agentId}/oauth?namespace=${ns}`,
  );
  const req = new NextRequest(url.toString(), {
    method: 'GET',
    headers: { cookie: 'authjs.session-token=tok-123' },
  });
  return Promise.resolve(
    oauthListRoute.GET(req, { params: Promise.resolve({ id: agentId }) }),
  );
}

function userDeleteToken(
  agentId: string,
  providerSlug: string,
  ns: string,
  serverName: string,
  revokeAtProvider: boolean,
): Promise<Response> {
  const url = new URL(
    `http://localhost/api/agents/${agentId}/oauth/${providerSlug}?namespace=${ns}&serverName=${serverName}&revokeAtProvider=${revokeAtProvider}`,
  );
  const req = new NextRequest(url.toString(), {
    method: 'DELETE',
    headers: { cookie: 'authjs.session-token=tok-123' },
  });
  return Promise.resolve(
    oauthTokenRoute.DELETE(req, {
      params: Promise.resolve({ id: agentId, provider: providerSlug }),
    }),
  );
}

// ---- Tests ----

describe('MCP OAuth journey — admin CRUD + user connect flow + disconnect/revoke', () => {
  const originalKey = process.env.PLATFORM_API_KEY;
  let originalFetch: typeof globalThis.fetch;
  let fetchMock: ReturnType<typeof vi.fn>;
  let providerRepo: InMemoryOAuthProviderRepository;
  let tokenRepo: InMemoryAgentOAuthTokenRepository;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.PLATFORM_API_KEY = PLATFORM_SECRET;
    mockResolveSessionUserId.mockResolvedValue(UID);

    // Fresh repos per test, attached to the shared services closure.
    providerRepo = new InMemoryOAuthProviderRepository();
    tokenRepo = new InMemoryAgentOAuthTokenRepository();
    fake.setRepos({
      oauthProviderRepo: providerRepo,
      agentOAuthTokenRepo: tokenRepo,
    });

    // Seed baseline namespace + agent.
    fake.state.namespaces.clear();
    fake.state.agents.clear();
    fake.state.members.clear();
    fake.state.namespaces.set(APPSILON.handle, APPSILON);
    fake.state.agents.set('agent-1', buildAgentWithOAuthBinding());
    // The seeded UID is an admin of `appsilon` — covers both admin-only
    // routes and namespace-membership gates.
    fake.addMember(APPSILON.handle, UID, 'admin');

    originalFetch = globalThis.fetch;
    fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;
  });

  afterEach(() => {
    process.env.PLATFORM_API_KEY = originalKey;
    globalThis.fetch = originalFetch;
  });

  it('[JOURNEY] admin registers GitHub provider, user connects, disconnects, reconnects, and revokes', async () => {
    // 1. Admin creates the OAuth provider config.
    const createRes = await adminCreateProvider('appsilon', providerCreateInput);
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { provider: OAuthProviderConfig };
    expect(created.provider.id).toBe('github');

    // 2. User lists providers — sees GitHub.
    const listRes = await adminListProviders('appsilon');
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { providers: OAuthProviderConfig[] };
    expect(listBody.providers).toHaveLength(1);
    expect(listBody.providers[0].id).toBe('github');

    // 3. User's agent has an OAuth HTTP binding seeded via in-memory repo
    //    in `beforeEach` — we don't re-POST here.

    // 4. User requests an OAuth authorize URL.
    const startRes1 = await userStartOAuth('agent-1', 'github', 'appsilon', 'gh');
    expect(startRes1.status).toBe(200);
    const startBody1 = (await startRes1.json()) as { authorizeUrl: string; state: string };
    expect(startBody1.state).toBeTruthy();
    const authorizeUrl1 = new URL(startBody1.authorizeUrl);
    expect(authorizeUrl1.origin).toBe('https://github.com');
    expect(authorizeUrl1.searchParams.get('client_id')).toBe('client-id-xyz');
    expect(authorizeUrl1.searchParams.get('state')).toBe(startBody1.state);

    // 5. Provider redirects to callback — we mock token exchange + userinfo.
    fetchMock.mockResolvedValueOnce(tokenExchangeResponse());
    fetchMock.mockResolvedValueOnce(userInfoResponse());

    const callbackRes1 = await userCallback('github', startBody1.state, 'first-code');
    expect(callbackRes1.status).toBe(302);
    const redirectLocation1 = callbackRes1.headers.get('Location') ?? '';
    expect(redirectLocation1).toContain('/appsilon/agents/definitions/agent-1');
    expect(redirectLocation1).toContain('connected=gh');

    const stored1 = await tokenRepo.get('appsilon', 'agent-1', 'gh');
    expect(stored1).not.toBeNull();
    expect(stored1?.accessToken).toBe('gho_journey_access');
    expect(stored1?.refreshToken).toBe('gho_journey_refresh');
    expect(stored1?.accountLogin).toBe('journey-user');

    // 6. User lists agent OAuth status — sees connected.
    const tokenListRes1 = await userListOAuthTokens('agent-1', 'appsilon');
    expect(tokenListRes1.status).toBe(200);
    const tokenList1 = (await tokenListRes1.json()) as {
      tokens: Array<Record<string, unknown>>;
    };
    expect(tokenList1.tokens).toHaveLength(1);
    expect(tokenList1.tokens[0].serverName).toBe('gh');
    expect(tokenList1.tokens[0].accountLogin).toBe('journey-user');
    expect(tokenList1.tokens[0]).not.toHaveProperty('accessToken');

    // 7. User disconnects with revokeAtProvider=false.
    const disconnectRes = await userDeleteToken(
      'agent-1',
      'github',
      'appsilon',
      'gh',
      false,
    );
    expect(disconnectRes.status).toBe(200);
    expect(await tokenRepo.get('appsilon', 'agent-1', 'gh')).toBeNull();

    // Provider revoke was NOT called.
    const revokeUrls = fetchMock.mock.calls
      .map(([url]) => url as string)
      .filter((url) => url === providerCreateInput.revokeUrl);
    expect(revokeUrls).toHaveLength(0);

    // 8. User re-runs start + callback → reconnected.
    const startRes2 = await userStartOAuth('agent-1', 'github', 'appsilon', 'gh');
    const startBody2 = (await startRes2.json()) as { state: string };

    fetchMock.mockResolvedValueOnce(
      tokenExchangeResponse({ access_token: 'second_access', refresh_token: 'second_refresh' }),
    );
    fetchMock.mockResolvedValueOnce(
      userInfoResponse({ id: 10001, login: 'journey-user' }),
    );

    const callbackRes2 = await userCallback('github', startBody2.state, 'second-code');
    expect(callbackRes2.status).toBe(302);

    const stored2 = await tokenRepo.get('appsilon', 'agent-1', 'gh');
    expect(stored2?.accessToken).toBe('second_access');

    // 9. User revokes with revokeAtProvider=true.
    fetchMock.mockResolvedValueOnce(new Response('ok', { status: 200 }));

    const revokeRes = await userDeleteToken(
      'agent-1',
      'github',
      'appsilon',
      'gh',
      true,
    );
    expect(revokeRes.status).toBe(200);
    expect(await tokenRepo.get('appsilon', 'agent-1', 'gh')).toBeNull();

    // Verify provider revoke endpoint was POSTed exactly once with the token.
    const revokeCalls = fetchMock.mock.calls.filter(
      ([url]) => (url as string) === providerCreateInput.revokeUrl,
    );
    expect(revokeCalls).toHaveLength(1);
    const [, revokeInit] = revokeCalls[0] as [string, RequestInit];
    const revokeBody = (revokeInit.body as string) ?? '';
    expect(revokeBody).toContain('token=second_access');
  });

  it('[JOURNEY] tampered state at callback aborts the flow — no token persisted', async () => {
    await adminCreateProvider('appsilon', providerCreateInput);

    const startRes = await userStartOAuth('agent-1', 'github', 'appsilon', 'gh');
    const startBody = (await startRes.json()) as { state: string };

    // Corrupt the state: flip the first character of the signature (after the
    // dot). Position 1 of any base64url segment is never a boundary character
    // with padding bits, so all 6 bits are meaningful and the change is always
    // detectable by constantTimeEqual. Changing the last character is fragile
    // because the 43rd char of a 32-byte HMAC encoding has only 4 meaningful
    // bits — replacing it with 'A' (value 0) is a no-op when those 4 bits are
    // already 0, causing the signature check to pass and the test to flake.
    const dot = startBody.state.indexOf('.');
    const firstSigChar = startBody.state[dot + 1] ?? 'A';
    const tampered =
      startBody.state.slice(0, dot + 1) +
      (firstSigChar === 'A' ? 'B' : 'A') +
      startBody.state.slice(dot + 2);
    const callbackRes = await userCallback('github', tampered, 'code-x');
    expect(callbackRes.status).toBe(302);
    expect(callbackRes.headers.get('Location') ?? '').toContain(
      'oauthError=invalid-state',
    );

    expect(await tokenRepo.get('appsilon', 'agent-1', 'gh')).toBeNull();
    // No token/userinfo fetches were issued.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('[JOURNEY] start fails when provider is not configured in namespace', async () => {
    // No admin create — only the agent exists.
    const startRes = await userStartOAuth('agent-1', 'github', 'appsilon', 'gh');
    expect(startRes.status).toBe(404);
    const body = (await startRes.json()) as { error: string };
    expect(body.error).toContain('github');
  });

  it('[JOURNEY] token list shape is UI-safe — never contains secrets', async () => {
    await adminCreateProvider('appsilon', providerCreateInput);

    // Persist a token directly via the repo (simulate a prior connect).
    const token: AgentOAuthToken = {
      provider: 'github',
      accessToken: 'should-not-leak',
      refreshToken: 'should-not-leak-either',
      expiresAt: Date.now() + 3600_000,
      scope: 'repo read:user',
      providerUserId: '999',
      accountLogin: 'leak-test',
      connectedAt: Date.now(),
      connectedBy: UID,
    };
    await tokenRepo.put('appsilon', 'agent-1', 'gh', token);

    const listRes = await userListOAuthTokens('agent-1', 'appsilon');
    const body = (await listRes.json()) as { tokens: Array<Record<string, unknown>> };
    expect(body.tokens).toHaveLength(1);
    const serialized = JSON.stringify(body.tokens[0]);
    expect(serialized).not.toContain('should-not-leak');
    expect(body.tokens[0]).not.toHaveProperty('accessToken');
    expect(body.tokens[0]).not.toHaveProperty('refreshToken');
  });

  // Regression tests for PR #263 review findings #1, #2 and #3. Each uses
  // the same repo-mocked scaffolding as the journey above; only the seed
  // and assertions change.

  it('[AUTHZ] admin GET hides clientSecret end-to-end', async () => {
    await adminCreateProvider('appsilon', providerCreateInput);

    const listRes = await adminListProviders('appsilon');
    const body = (await listRes.json()) as { providers: Array<Record<string, unknown>> };
    expect(body.providers).toHaveLength(1);
    expect(JSON.stringify(body)).not.toContain('client-secret-xyz');
    expect(body.providers[0]).not.toHaveProperty('clientSecret');
  });

  it('[AUTHZ] a plain (non-admin) member lists providers but cannot create one', async () => {
    const plainUid = 'plain-member-uid';
    fake.addMember('appsilon', plainUid, 'member');
    mockResolveSessionUserId.mockResolvedValue(plainUid);

    const createRes = await adminCreateProvider('appsilon', providerCreateInput);
    expect(createRes.status).toBe(403);

    const listRes = await adminListProviders('appsilon');
    expect(listRes.status).toBe(200);
  });

  it('[AUTHZ] start rejects cross-namespace caller with 404', async () => {
    // Second namespace exists but the journey UID is not a member there.
    const OTHER = { ...APPSILON, handle: 'other-ns', displayName: 'Other' };
    fake.state.namespaces.set(OTHER.handle, OTHER);
    await adminCreateProvider('appsilon', providerCreateInput);

    const startRes = await userStartOAuth('agent-1', 'github', 'other-ns', 'gh');
    expect(startRes.status).toBe(404);
    // Token was NOT persisted to `other-ns`.
    expect(await tokenRepo.get('other-ns', 'agent-1', 'gh')).toBeNull();
  });

  it('[AUTHZ] delete rejects cross-namespace caller with 403 and leaves token intact', async () => {
    const OTHER = { ...APPSILON, handle: 'other-ns', displayName: 'Other' };
    fake.state.namespaces.set(OTHER.handle, OTHER);

    // Seed a token owned by `other-ns`.
    const token: AgentOAuthToken = {
      provider: 'github',
      accessToken: 'survives-attack',
      refreshToken: 'r',
      expiresAt: Date.now() + 3600_000,
      scope: 'repo',
      providerUserId: '1',
      accountLogin: 'victim',
      connectedAt: Date.now(),
      connectedBy: 'other-user',
    };
    await tokenRepo.put('other-ns', 'agent-1', 'gh', token);

    const deleteRes = await userDeleteToken('agent-1', 'github', 'other-ns', 'gh', false);
    expect(deleteRes.status).toBe(403);
    // The other-ns token must still be there — cross-tenant delete denied.
    const surviving = await tokenRepo.get('other-ns', 'agent-1', 'gh');
    expect(surviving?.accessToken).toBe('survives-attack');
  });

  it('[AUTHZ] list tokens filters by caller namespace — other namespace leaks nothing', async () => {
    const OTHER = { ...APPSILON, handle: 'other-ns', displayName: 'Other' };
    fake.state.namespaces.set(OTHER.handle, OTHER);

    // Seed a token in `other-ns` that the caller should NOT see.
    const secretToken: AgentOAuthToken = {
      provider: 'github',
      accessToken: 'other-ns-secret',
      refreshToken: 'r',
      expiresAt: Date.now() + 3600_000,
      scope: 'repo',
      providerUserId: '1',
      accountLogin: 'victim',
      connectedAt: Date.now(),
      connectedBy: 'other-user',
    };
    await tokenRepo.put('other-ns', 'agent-1', 'gh', secretToken);

    const listRes = await userListOAuthTokens('agent-1', 'other-ns');
    expect(listRes.status).toBe(200);
    const json = (await listRes.json()) as { tokens: unknown[] };
    expect(json.tokens).toEqual([]);
  });
});
