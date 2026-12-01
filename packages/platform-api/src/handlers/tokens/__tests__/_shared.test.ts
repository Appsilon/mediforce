import { describe, it, expect } from 'vitest';
import type { PersonalAccessToken } from '@mediforce/platform-core';
import { userCaller } from '../../../testing/index';
import { toPersonalAccessTokenView, tokenAuditNamespace } from '../_shared';
import { ada, createTokenFixture } from './fixtures';

const NOW = new Date('2026-09-07T12:00:00.000Z');

function token(overrides: Partial<PersonalAccessToken> = {}): PersonalAccessToken {
  return {
    id: 'tok-1',
    uid: 'uid-ada',
    name: 'CI bot',
    tokenPrefix: 'mf_pat_abcd',
    namespace: null,
    expiresAt: null,
    lastUsedAt: null,
    revokedAt: null,
    createdAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('toPersonalAccessTokenView', () => {
  it('keeps the stored fields and adds the status as of now', () => {
    expect(toPersonalAccessTokenView(token(), NOW)).toEqual({ ...token(), status: 'active' });
    expect(toPersonalAccessTokenView(token({ expiresAt: '2026-09-07T11:00:00.000Z' }), NOW).status).toBe('expired');
    expect(toPersonalAccessTokenView(token({ revokedAt: '2026-09-02T00:00:00.000Z' }), NOW).status).toBe('revoked');
  });
});

describe('tokenAuditNamespace', () => {
  it('uses the workspace the token is restricted to', async () => {
    const { scopeFor } = createTokenFixture();
    expect(await tokenAuditNamespace(scopeFor(ada), 'uid-ada', 'alpha')).toBe('alpha');
  });

  it('falls back to the user’s personal workspace', async () => {
    const { scopeFor } = createTokenFixture();
    expect(await tokenAuditNamespace(scopeFor(ada), 'uid-ada', null)).toBe('ada');
  });

  it('returns null for a user with no workspace to attribute to', async () => {
    const { scopeFor } = createTokenFixture();
    expect(await tokenAuditNamespace(scopeFor(userCaller('uid-lonely', [])), 'uid-lonely', null)).toBeNull();
  });
});
