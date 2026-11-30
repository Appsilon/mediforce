import { describe, it, expect, beforeEach } from 'vitest';
import { tokenCaller, userCaller } from '../../../testing/index';
import { ForbiddenError, ValidationError } from '../../../errors';
import { createPersonalAccessToken } from '../create-personal-access-token';
import { listPersonalAccessTokens } from '../list-personal-access-tokens';
import { revokePersonalAccessToken } from '../revoke-personal-access-token';
import { ada, apiKeyCaller, createTokenFixture, type TokenFixture } from './fixtures';

describe('listPersonalAccessTokens', () => {
  let fixture: TokenFixture;

  beforeEach(() => {
    fixture = createTokenFixture();
  });

  it('lists only the caller’s own tokens, newest first, revoked included', async () => {
    const first = await createPersonalAccessToken({ name: 'first' }, fixture.scopeFor(ada));
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await createPersonalAccessToken({ name: 'second' }, fixture.scopeFor(ada));
    await createPersonalAccessToken({ name: 'other' }, fixture.scopeFor(userCaller('uid-bob', ['alpha'])));
    await revokePersonalAccessToken({ id: first.token.id }, fixture.scopeFor(ada));

    const { tokens: listed } = await listPersonalAccessTokens({}, fixture.scopeFor(ada));

    expect(listed.map((token) => token.id)).toEqual([second.token.id, first.token.id]);
    expect(listed.map((token) => token.status)).toEqual(['active', 'revoked']);
  });

  it('lets a token list its own user’s tokens', async () => {
    const created = await createPersonalAccessToken({ name: 'self' }, fixture.scopeFor(ada));

    const { tokens: listed } = await listPersonalAccessTokens(
      {},
      fixture.scopeFor(tokenCaller('uid-ada', ['alpha'], created.token.id)),
    );

    expect(listed.map((token) => token.id)).toEqual([created.token.id]);
  });

  it('refuses a user naming someone else', async () => {
    await expect(listPersonalAccessTokens({ uid: 'uid-bob' }, fixture.scopeFor(ada))).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('makes the system API key name the user', async () => {
    await expect(listPersonalAccessTokens({}, fixture.scopeFor(apiKeyCaller))).rejects.toBeInstanceOf(ValidationError);

    await createPersonalAccessToken({ name: 'ada’s' }, fixture.scopeFor(ada));
    const { tokens: listed } = await listPersonalAccessTokens({ uid: 'uid-ada' }, fixture.scopeFor(apiKeyCaller));
    expect(listed).toHaveLength(1);
  });
});
