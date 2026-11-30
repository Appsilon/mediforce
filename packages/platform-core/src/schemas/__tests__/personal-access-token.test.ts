import { describe, it, expect } from 'vitest';
import {
  PERSONAL_ACCESS_TOKEN_LAST_USED_DEBOUNCE_MS,
  personalAccessTokenStatus,
  shouldRecordPersonalAccessTokenUse,
} from '../personal-access-token';

const NOW = new Date('2026-11-30T12:00:00.000Z');
const PAST = '2026-11-29T12:00:00.000Z';
const FUTURE = '2026-12-01T12:00:00.000Z';

describe('personalAccessTokenStatus', () => {
  it('is active with no expiry and no revocation', () => {
    expect(personalAccessTokenStatus({ revokedAt: null, expiresAt: null }, NOW)).toBe('active');
  });

  it('is active before its expiry', () => {
    expect(personalAccessTokenStatus({ revokedAt: null, expiresAt: FUTURE }, NOW)).toBe('active');
  });

  it('is expired at and after its expiry', () => {
    expect(personalAccessTokenStatus({ revokedAt: null, expiresAt: NOW.toISOString() }, NOW)).toBe('expired');
    expect(personalAccessTokenStatus({ revokedAt: null, expiresAt: PAST }, NOW)).toBe('expired');
  });

  it('reads a revoked token as revoked even once it has also expired', () => {
    expect(personalAccessTokenStatus({ revokedAt: PAST, expiresAt: PAST }, NOW)).toBe('revoked');
  });
});

describe('shouldRecordPersonalAccessTokenUse', () => {
  it('records a token that was never used', () => {
    expect(shouldRecordPersonalAccessTokenUse({ lastUsedAt: null }, NOW)).toBe(true);
  });

  it('skips a token used inside the debounce window', () => {
    const recent = new Date(NOW.getTime() - PERSONAL_ACCESS_TOKEN_LAST_USED_DEBOUNCE_MS + 1000).toISOString();
    expect(shouldRecordPersonalAccessTokenUse({ lastUsedAt: recent }, NOW)).toBe(false);
  });

  it('records a token last used a full window ago', () => {
    const stale = new Date(NOW.getTime() - PERSONAL_ACCESS_TOKEN_LAST_USED_DEBOUNCE_MS).toISOString();
    expect(shouldRecordPersonalAccessTokenUse({ lastUsedAt: stale }, NOW)).toBe(true);
  });
});
