import { describe, it, expect, beforeEach } from 'vitest';
import { tokenCaller, userCaller } from '../../../testing/index';
import { ForbiddenError, PreconditionFailedError } from '../../../errors';
import { hashPersonalAccessToken } from '../../../services/personal-access-token';
import { createPersonalAccessToken } from '../create-personal-access-token';
import { ada, apiKeyCaller, createTokenFixture, type TokenFixture } from './fixtures';

describe('createPersonalAccessToken', () => {
  let fixture: TokenFixture;

  beforeEach(() => {
    fixture = createTokenFixture();
  });

  it('returns the plaintext once and stores only its hash', async () => {
    const result = await createPersonalAccessToken({ name: 'CI bot' }, fixture.scopeFor(ada));

    expect(result.plaintext).toMatch(/^mf_pat_[A-Za-z0-9_-]{43}$/);
    expect(result.token.tokenPrefix).toBe(result.plaintext.slice(0, 11));
    expect(result.token).toMatchObject({ uid: 'uid-ada', name: 'CI bot', namespace: null, expiresAt: null, status: 'active' });
    expect(result.token).not.toHaveProperty('sha256Hash');

    const found = await fixture.tokens.findByHash(hashPersonalAccessToken(result.plaintext));
    expect(found?.id).toBe(result.token.id);
  });

  it('sets the expiry and the workspace restriction', async () => {
    const before = Date.now();
    const result = await createPersonalAccessToken(
      { name: 'nightly', namespace: 'alpha', expiresInDays: 30 },
      fixture.scopeFor(ada),
    );

    expect(result.token.namespace).toBe('alpha');
    const expiresAt = Date.parse(result.token.expiresAt ?? '');
    expect(expiresAt - before).toBeGreaterThanOrEqual(30 * 24 * 60 * 60 * 1000 - 1000);
    expect(expiresAt - before).toBeLessThanOrEqual(30 * 24 * 60 * 60 * 1000 + 1000);
  });

  it('refuses a restriction to a workspace the user is not a member of', async () => {
    await expect(
      createPersonalAccessToken({ name: 'escape', namespace: 'beta' }, fixture.scopeFor(ada)),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('refuses a personal access token caller', async () => {
    await expect(
      createPersonalAccessToken({ name: 'child' }, fixture.scopeFor(tokenCaller('uid-ada', ['alpha'], 'tok-1'))),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('refuses the system API key, which has no user to mint for', async () => {
    await expect(
      createPersonalAccessToken({ name: 'orphan' }, fixture.scopeFor(apiKeyCaller)),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('refuses a user who belongs to no workspace', async () => {
    await expect(
      createPersonalAccessToken({ name: 'nowhere' }, fixture.scopeFor(userCaller('uid-lonely', []))),
    ).rejects.toBeInstanceOf(PreconditionFailedError);
  });

  it('audits the token id and prefix but never the plaintext', async () => {
    const result = await createPersonalAccessToken({ name: 'CI bot' }, fixture.scopeFor(ada));

    const [event] = fixture.auditRepo.getAll();
    expect(event).toMatchObject({
      action: 'personal_access_token.created',
      actorId: 'uid-ada',
      actorType: 'user',
      entityId: result.token.id,
    });
    expect(JSON.stringify(event)).not.toContain(result.plaintext);
  });
});
