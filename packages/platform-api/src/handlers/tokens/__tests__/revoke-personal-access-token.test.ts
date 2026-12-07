import { describe, it, expect, beforeEach } from 'vitest';
import { tokenCaller, userCaller } from '../../../testing/index';
import { ForbiddenError, NotFoundError } from '../../../errors';
import { createPersonalAccessToken } from '../create-personal-access-token';
import { revokePersonalAccessToken } from '../revoke-personal-access-token';
import { ada, apiKeyCaller, createTokenFixture, type TokenFixture } from './fixtures';

describe('revokePersonalAccessToken', () => {
  let fixture: TokenFixture;

  beforeEach(() => {
    fixture = createTokenFixture();
  });

  it('revokes the caller’s own token and audits it', async () => {
    const created = await createPersonalAccessToken({ name: 'CI bot' }, fixture.scopeFor(ada));

    const { token } = await revokePersonalAccessToken({ id: created.token.id }, fixture.scopeFor(ada));

    expect(token.status).toBe('revoked');
    expect(fixture.auditRepo.getAll().map((event) => event.action)).toContain('personal_access_token.revoked');
  });

  it('404s someone else’s token, so ids cannot be probed', async () => {
    const created = await createPersonalAccessToken({ name: 'bob’s' }, fixture.scopeFor(userCaller('uid-bob', ['alpha'])));

    await expect(revokePersonalAccessToken({ id: created.token.id }, fixture.scopeFor(ada))).rejects.toBeInstanceOf(NotFoundError);
    expect((await fixture.tokens.getById(created.token.id))?.revokedAt).toBeNull();
  });

  it('404s a token that is already revoked', async () => {
    const created = await createPersonalAccessToken({ name: 'twice' }, fixture.scopeFor(ada));
    await revokePersonalAccessToken({ id: created.token.id }, fixture.scopeFor(ada));

    await expect(revokePersonalAccessToken({ id: created.token.id }, fixture.scopeFor(ada))).rejects.toBeInstanceOf(NotFoundError);
  });

  it('refuses a token caller, even on itself', async () => {
    const created = await createPersonalAccessToken({ name: 'self' }, fixture.scopeFor(ada));

    await expect(
      revokePersonalAccessToken(
        { id: created.token.id },
        fixture.scopeFor(tokenCaller('uid-ada', ['alpha'], created.token.id)),
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('lets the system API key revoke any user’s token', async () => {
    const created = await createPersonalAccessToken({ name: 'leaked' }, fixture.scopeFor(ada));

    const { token } = await revokePersonalAccessToken({ id: created.token.id }, fixture.scopeFor(apiKeyCaller));

    expect(token.status).toBe('revoked');
  });
});
