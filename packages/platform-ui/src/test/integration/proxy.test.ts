// packages/platform-ui/src/test/integration/proxy.test.ts
// Describes the proxy (formerly middleware.ts in Next 15) auth contract for
// the MCP permissions refactor. Green since Step 0 landed; per-endpoint
// admin gating now lives in handlers (`assertCallerIsNamespaceAdmin`).

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockResolveSessionUserId = vi.fn();
const mockFindByHash = vi.fn();

vi.mock('@mediforce/platform-infra', () => ({
  getSharedPostgresClient: () => ({ db: {} }),
  resolveSessionUserId: (...args: unknown[]) => mockResolveSessionUserId(...args),
  PostgresPersonalAccessTokenRepository: class {
    findByHash(...args: unknown[]) {
      return mockFindByHash(...args);
    }
  },
  // `resolveCallerIdentity` resolves the caller's process roles alongside
  // their memberships (ADR-0019). No route under test reads them, so an
  // empty map is the honest stub.
  getWorkspaceProcessRoles: async () => new Map(),
}));

import { proxy } from '../../proxy';

function makeRequest(
  path: string,
  options: { method?: string; headers?: Record<string, string> } = {},
): NextRequest {
  return new NextRequest(`http://localhost${path}`, {
    method: options.method ?? 'GET',
    headers: options.headers ?? {},
  });
}

async function readJsonBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text.length === 0) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

describe('middleware auth guard', () => {
  beforeEach(() => {
    vi.stubEnv('PLATFORM_API_KEY', 'test-secret-key');
  });

  it('returns 401 when /api/workflow-definitions is called without X-Api-Key', async () => {
    const res = await proxy(makeRequest('/api/workflow-definitions'));
    expect(res.status).toBe(401);
    const body = await readJsonBody(res);
    expect(body).toEqual({ error: 'Unauthorized' });
  });

  it('returns 401 when X-Api-Key is wrong', async () => {
    const res = await proxy(
      makeRequest('/api/workflow-definitions', { headers: { 'X-Api-Key': 'wrong-key' } }),
    );
    expect(res.status).toBe(401);
    const body = await readJsonBody(res);
    expect(body).toEqual({ error: 'Unauthorized' });
  });

  it('passes through when X-Api-Key matches PLATFORM_API_KEY', async () => {
    const res = await proxy(
      makeRequest('/api/workflow-definitions', { headers: { 'X-Api-Key': 'test-secret-key' } }),
    );
    expect(res.status).not.toBe(401);
    const body = await readJsonBody(res);
    expect(body).not.toEqual({ error: 'Unauthorized' });
  });
});

describe('middleware public routes', () => {
  beforeEach(() => {
    vi.stubEnv('PLATFORM_API_KEY', 'test-secret-key');
  });

  it('allows GET /api/health without any key', async () => {
    const res = await proxy(makeRequest('/api/health'));
    expect(res.status).not.toBe(401);
  });

  it('allows GET /api/oauth/:provider/callback without any key', async () => {
    const res = await proxy(makeRequest('/api/oauth/github-mock/callback'));
    expect(res.status).not.toBe(401);
  });
});

describe('middleware admin prefix', () => {
  beforeEach(() => {
    vi.stubEnv('PLATFORM_API_KEY', 'test-secret-key');
  });

  it('returns 401 when /api/admin/tool-catalog is called without key', async () => {
    const res = await proxy(makeRequest('/api/admin/tool-catalog'));
    expect(res.status).toBe(401);
  });

  it('passes through /api/admin/tool-catalog with valid PLATFORM_API_KEY', async () => {
    // Both PLATFORM_API_KEY and PLATFORM_ADMIN_API_KEY mint the same apiKey
    // identity at this layer; per-endpoint admin role enforcement is in
    // `assertCallerIsNamespaceAdmin` (closes #218).
    const res = await proxy(
      makeRequest('/api/admin/tool-catalog', { headers: { 'X-Api-Key': 'test-secret-key' } }),
    );
    expect(res.status).not.toBe(401);
  });
});

describe('middleware preflight', () => {
  beforeEach(() => {
    vi.stubEnv('PLATFORM_API_KEY', 'test-secret-key');
  });

  it('allows OPTIONS preflight without auth', async () => {
    const res = await proxy(makeRequest('/api/workflow-definitions', { method: 'OPTIONS' }));
    expect(res.status).toBe(204);
  });
});

describe('middleware NextAuth session', () => {
  const SESSION_COOKIE = 'authjs.session-token=session-token-abc';

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('PLATFORM_API_KEY', 'test-secret-key');
  });

  it('passes when a valid session cookie resolves to a uid', async () => {
    mockResolveSessionUserId.mockResolvedValue('test-user-uid');
    const res = await proxy(
      makeRequest('/api/agents', { headers: { cookie: SESSION_COOKIE } }),
    );
    expect(res.status).not.toBe(401);
  });

  it('returns 401 when the session cookie is invalid or expired', async () => {
    mockResolveSessionUserId.mockResolvedValue(null);
    const res = await proxy(
      makeRequest('/api/agents', { headers: { cookie: SESSION_COOKIE } }),
    );
    expect(res.status).toBe(401);
  });

  it('accepts X-Api-Key when present even if no session cookie is set', async () => {
    // Regression guard: session support must not break server-to-server X-Api-Key auth
    const res = await proxy(
      makeRequest('/api/agents', { headers: { 'X-Api-Key': 'test-secret-key' } }),
    );
    expect(res.status).not.toBe(401);
    expect(mockResolveSessionUserId).not.toHaveBeenCalled();
  });

  it('accepts a valid session cookie even when X-Api-Key is wrong', async () => {
    // Either credential is sufficient
    mockResolveSessionUserId.mockResolvedValue('test-user-uid');
    const res = await proxy(
      makeRequest('/api/agents', {
        headers: { cookie: SESSION_COOKIE, 'X-Api-Key': 'wrong' },
      }),
    );
    expect(res.status).not.toBe(401);
  });
});

describe('middleware personal access tokens (ADR-0032)', () => {
  const PAT = 'mf_pat_0123456789abcdefghijklmnopqrstuvwxyzABCDEFG';
  const live = { id: 'tok-1', uid: 'u-1', revokedAt: null, expiresAt: null };

  beforeEach(() => {
    vi.stubEnv('PLATFORM_API_KEY', 'test-secret-key');
    mockFindByHash.mockReset();
    mockResolveSessionUserId.mockReset();
    mockResolveSessionUserId.mockResolvedValue(null);
  });

  it('passes a live token in Authorization: Bearer', async () => {
    mockFindByHash.mockResolvedValue(live);
    const res = await proxy(makeRequest('/api/workflow-definitions', { headers: { Authorization: `Bearer ${PAT}` } }));
    expect(res.status).not.toBe(401);
  });

  it('passes a live token in X-Api-Key', async () => {
    mockFindByHash.mockResolvedValue(live);
    const res = await proxy(makeRequest('/api/workflow-definitions', { headers: { 'X-Api-Key': PAT } }));
    expect(res.status).not.toBe(401);
  });

  it.each([
    ['unknown', null],
    ['revoked', { ...live, revokedAt: '2026-01-01T00:00:00.000Z' }],
    ['expired', { ...live, expiresAt: '2026-01-01T00:00:00.000Z' }],
  ])('returns 401 for an %s token', async (_label, stored) => {
    mockFindByHash.mockResolvedValue(stored);
    const res = await proxy(makeRequest('/api/workflow-definitions', { headers: { Authorization: `Bearer ${PAT}` } }));
    expect(res.status).toBe(401);
  });

  it('returns 401 for a dead token even when a valid session cookie rides along', async () => {
    mockFindByHash.mockResolvedValue(null);
    mockResolveSessionUserId.mockResolvedValue('u-1');
    const res = await proxy(
      makeRequest('/api/tickets', {
        headers: { Authorization: `Bearer ${PAT}`, cookie: 'authjs.session-token=session-token-abc' },
      }),
    );
    expect(res.status).toBe(401);
    expect(mockResolveSessionUserId).not.toHaveBeenCalled();
  });

  it('allows the Authorization header in CORS preflight', async () => {
    const res = await proxy(
      makeRequest('/api/workflow-definitions', { method: 'OPTIONS', headers: { origin: 'http://localhost:3000' } }),
    );
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('Authorization');
  });
});
