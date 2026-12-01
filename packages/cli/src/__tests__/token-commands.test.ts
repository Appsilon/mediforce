import { describe, it, expect, vi, beforeEach } from 'vitest';
import { tokenListCommand } from '../commands/token-list';
import { tokenRevokeCommand } from '../commands/token-revoke';
import { captureOutput, jsonResponse } from './test-helpers';

beforeEach(() => {
  vi.restoreAllMocks();
});

const BASE_ENV = { MEDIFORCE_API_KEY: 'k' };

const LIVE_TOKEN = {
  id: 'tok-1',
  uid: 'uid-ada',
  name: 'CI bot',
  tokenPrefix: 'mf_pat_AbCd',
  namespace: 'alpha',
  expiresAt: null,
  lastUsedAt: '2026-11-29T10:00:00.000Z',
  revokedAt: null,
  createdAt: '2026-11-01T10:00:00.000Z',
  status: 'active',
};

describe('token list command', () => {
  it('prints each token by prefix, never a secret', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ tokens: [LIVE_TOKEN] }));
    const output = captureOutput();

    const code = await tokenListCommand({ argv: [], env: BASE_ENV, output });

    expect(code).toBe(0);
    const text = output.stdoutLines.join('\n');
    expect(text).toMatch(/Personal access tokens \(1\)/);
    expect(text).toMatch(/tok-1\s+CI bot\s+mf_pat_AbCd…\s+active\s+alpha\s+2026-11-29T10:00:00.000Z\s+never/);
  });

  it('passes --uid through for the system API key', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ tokens: [] }));
    const output = captureOutput();

    await tokenListCommand({ argv: ['--uid', 'uid-ada'], env: BASE_ENV, output });

    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain('/api/tokens?uid=uid-ada');
    expect(output.stdoutLines.join('\n')).toMatch(/No personal access tokens/);
  });
});

describe('token revoke command', () => {
  it('DELETEs the token and confirms', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ token: { ...LIVE_TOKEN, revokedAt: '2026-11-30T10:00:00.000Z', status: 'revoked' } }),
    );
    const output = captureOutput();

    const code = await tokenRevokeCommand({ argv: ['tok-1'], env: BASE_ENV, output });

    expect(code).toBe(0);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(String(url)).toContain('/api/tokens/tok-1');
    expect((init as RequestInit | undefined)?.method).toBe('DELETE');
    expect(output.stdoutLines.join('\n')).toMatch(/Revoked personal access token tok-1/);
  });
});
