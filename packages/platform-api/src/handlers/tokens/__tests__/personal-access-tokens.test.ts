import { describe, it, expect, beforeEach } from 'vitest';
import {
  InMemoryAuditRepository,
  InMemoryPersonalAccessTokenRepository,
} from '@mediforce/platform-core/testing';
import type { CallerIdentity } from '../../../auth';
import { InMemoryNamespaceRepo, createTestScope, tokenCaller, userCaller } from '../../../testing/index';
import { ForbiddenError, NotFoundError, PreconditionFailedError, ValidationError } from '../../../errors';
import { hashPersonalAccessToken } from '../../../services/personal-access-token';
import { createPersonalAccessToken } from '../create-personal-access-token';
import { listPersonalAccessTokens } from '../list-personal-access-tokens';
import { revokePersonalAccessToken } from '../revoke-personal-access-token';

const apiKeyCaller: CallerIdentity = { kind: 'apiKey', isSystemActor: true };

describe('personal access token handlers', () => {
  let namespaceRepo: InMemoryNamespaceRepo;
  let auditRepo: InMemoryAuditRepository;
  let tokens: InMemoryPersonalAccessTokenRepository;

  beforeEach(() => {
    namespaceRepo = new InMemoryNamespaceRepo();
    namespaceRepo.seedNamespace({
      handle: 'alpha',
      type: 'organization',
      displayName: 'Alpha Labs',
      createdAt: new Date().toISOString(),
    });
    namespaceRepo.seedNamespace({
      handle: 'ada',
      type: 'personal',
      displayName: 'Ada',
      linkedUserId: 'uid-ada',
      createdAt: new Date().toISOString(),
    });
    namespaceRepo.seedMember('alpha', { uid: 'uid-bob', role: 'member', joinedAt: new Date().toISOString() });
    auditRepo = new InMemoryAuditRepository();
    tokens = new InMemoryPersonalAccessTokenRepository();
  });

  function scopeFor(caller: CallerIdentity) {
    return createTestScope({ caller, namespaceRepo, auditRepo, personalAccessTokenRepo: tokens });
  }

  const ada = userCaller('uid-ada', ['ada', 'alpha']);

  describe('createPersonalAccessToken', () => {
    it('returns the plaintext once and stores only its hash', async () => {
      const result = await createPersonalAccessToken({ name: 'CI bot' }, scopeFor(ada));

      expect(result.plaintext).toMatch(/^mf_pat_[A-Za-z0-9_-]{43}$/);
      expect(result.token.tokenPrefix).toBe(result.plaintext.slice(0, 11));
      expect(result.token).toMatchObject({ uid: 'uid-ada', name: 'CI bot', namespace: null, expiresAt: null, status: 'active' });
      expect(result.token).not.toHaveProperty('sha256Hash');

      const found = await tokens.findByHash(hashPersonalAccessToken(result.plaintext));
      expect(found?.id).toBe(result.token.id);
    });

    it('sets the expiry and the workspace restriction', async () => {
      const before = Date.now();
      const result = await createPersonalAccessToken(
        { name: 'nightly', namespace: 'alpha', expiresInDays: 30 },
        scopeFor(ada),
      );

      expect(result.token.namespace).toBe('alpha');
      const expiresAt = Date.parse(result.token.expiresAt ?? '');
      expect(expiresAt - before).toBeGreaterThanOrEqual(30 * 24 * 60 * 60 * 1000 - 1000);
      expect(expiresAt - before).toBeLessThanOrEqual(30 * 24 * 60 * 60 * 1000 + 1000);
    });

    it('refuses a restriction to a workspace the user is not a member of', async () => {
      await expect(
        createPersonalAccessToken({ name: 'escape', namespace: 'beta' }, scopeFor(ada)),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('refuses a personal access token caller', async () => {
      await expect(
        createPersonalAccessToken({ name: 'child' }, scopeFor(tokenCaller('uid-ada', ['alpha'], 'tok-1'))),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('refuses the system API key, which has no user to mint for', async () => {
      await expect(
        createPersonalAccessToken({ name: 'orphan' }, scopeFor(apiKeyCaller)),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('refuses a user who belongs to no workspace', async () => {
      await expect(
        createPersonalAccessToken({ name: 'nowhere' }, scopeFor(userCaller('uid-lonely', []))),
      ).rejects.toBeInstanceOf(PreconditionFailedError);
    });

    it('audits the token id and prefix but never the plaintext', async () => {
      const result = await createPersonalAccessToken({ name: 'CI bot' }, scopeFor(ada));

      const [event] = auditRepo.getAll();
      expect(event).toMatchObject({
        action: 'personal_access_token.created',
        actorId: 'uid-ada',
        actorType: 'user',
        entityId: result.token.id,
      });
      expect(JSON.stringify(event)).not.toContain(result.plaintext);
    });
  });

  describe('listPersonalAccessTokens', () => {
    it('lists only the caller’s own tokens, newest first, revoked included', async () => {
      const first = await createPersonalAccessToken({ name: 'first' }, scopeFor(ada));
      await new Promise((resolve) => setTimeout(resolve, 5));
      const second = await createPersonalAccessToken({ name: 'second' }, scopeFor(ada));
      await createPersonalAccessToken({ name: 'other' }, scopeFor(userCaller('uid-bob', ['alpha'])));
      await revokePersonalAccessToken({ id: first.token.id }, scopeFor(ada));

      const { tokens: listed } = await listPersonalAccessTokens({}, scopeFor(ada));

      expect(listed.map((token) => token.id)).toEqual([second.token.id, first.token.id]);
      expect(listed.map((token) => token.status)).toEqual(['active', 'revoked']);
    });

    it('lets a token list its own user’s tokens', async () => {
      const created = await createPersonalAccessToken({ name: 'self' }, scopeFor(ada));

      const { tokens: listed } = await listPersonalAccessTokens({}, scopeFor(tokenCaller('uid-ada', ['alpha'], created.token.id)));

      expect(listed.map((token) => token.id)).toEqual([created.token.id]);
    });

    it('refuses a user naming someone else', async () => {
      await expect(listPersonalAccessTokens({ uid: 'uid-bob' }, scopeFor(ada))).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('makes the system API key name the user', async () => {
      await expect(listPersonalAccessTokens({}, scopeFor(apiKeyCaller))).rejects.toBeInstanceOf(ValidationError);

      await createPersonalAccessToken({ name: 'ada’s' }, scopeFor(ada));
      const { tokens: listed } = await listPersonalAccessTokens({ uid: 'uid-ada' }, scopeFor(apiKeyCaller));
      expect(listed).toHaveLength(1);
    });
  });

  describe('revokePersonalAccessToken', () => {
    it('revokes the caller’s own token and audits it', async () => {
      const created = await createPersonalAccessToken({ name: 'CI bot' }, scopeFor(ada));

      const { token } = await revokePersonalAccessToken({ id: created.token.id }, scopeFor(ada));

      expect(token.status).toBe('revoked');
      expect(auditRepo.getAll().map((event) => event.action)).toContain('personal_access_token.revoked');
    });

    it('404s someone else’s token, so ids cannot be probed', async () => {
      const created = await createPersonalAccessToken({ name: 'bob’s' }, scopeFor(userCaller('uid-bob', ['alpha'])));

      await expect(revokePersonalAccessToken({ id: created.token.id }, scopeFor(ada))).rejects.toBeInstanceOf(NotFoundError);
      expect((await tokens.getById(created.token.id))?.revokedAt).toBeNull();
    });

    it('404s a token that is already revoked', async () => {
      const created = await createPersonalAccessToken({ name: 'twice' }, scopeFor(ada));
      await revokePersonalAccessToken({ id: created.token.id }, scopeFor(ada));

      await expect(revokePersonalAccessToken({ id: created.token.id }, scopeFor(ada))).rejects.toBeInstanceOf(NotFoundError);
    });

    it('refuses a token caller, even on itself', async () => {
      const created = await createPersonalAccessToken({ name: 'self' }, scopeFor(ada));

      await expect(
        revokePersonalAccessToken({ id: created.token.id }, scopeFor(tokenCaller('uid-ada', ['alpha'], created.token.id))),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('lets the system API key revoke any user’s token', async () => {
      const created = await createPersonalAccessToken({ name: 'leaked' }, scopeFor(ada));

      const { token } = await revokePersonalAccessToken({ id: created.token.id }, scopeFor(apiKeyCaller));

      expect(token.status).toBe('revoked');
    });
  });
});
