import { describe, it, expect, beforeEach } from 'vitest';
import {
  InMemoryAuditRepository,
  InMemoryUserDirectoryService,
  InMemoryUserProfileRepository,
} from '@mediforce/platform-core/testing';
import { createTestScope, deploymentAdminCaller, userCaller } from '../../../repositories/__tests__/create-test-scope';
import { ForbiddenError, NotFoundError } from '../../../errors';
import type { CallerIdentity } from '../../../auth';
import { listDeploymentAdmins } from '../list-deployment-admins';
import { setDeploymentAdmin } from '../set-deployment-admin';

describe('deployment admins (#1389)', () => {
  let userDirectory: InMemoryUserDirectoryService;
  let userProfileRepo: InMemoryUserProfileRepository;
  let auditRepo: InMemoryAuditRepository;

  beforeEach(() => {
    userDirectory = new InMemoryUserDirectoryService();
    userDirectory.addUser({ uid: 'u-ann', email: 'ann@example.com', displayName: 'Ann Ops' });
    userDirectory.addUser({ uid: 'u-bob', email: 'bob@example.com' });
    userProfileRepo = new InMemoryUserProfileRepository();
    auditRepo = new InMemoryAuditRepository();
  });

  const scopeFor = (caller?: CallerIdentity) =>
    createTestScope({ userDirectory, userProfileRepo, auditRepo, ...(caller !== undefined ? { caller } : {}) });

  describe('setDeploymentAdmin', () => {
    it('grants and revokes by email for the system API key, and audits both', async () => {
      const scope = scopeFor();

      const granted = await setDeploymentAdmin({ email: 'ann@example.com', deploymentAdmin: true }, scope);
      expect(granted).toEqual({ user: { uid: 'u-ann', email: 'ann@example.com', deploymentAdmin: true } });
      expect((await userProfileRepo.getProfile('u-ann'))?.deploymentAdmin).toBe(true);

      await setDeploymentAdmin({ email: 'ann@example.com', deploymentAdmin: false }, scope);
      expect((await userProfileRepo.getProfile('u-ann'))?.deploymentAdmin).toBe(false);

      const actions = auditRepo.getAll().map((event) => [event.action, event.entityId]);
      expect(actions).toEqual([
        ['deployment_admin.granted', 'u-ann'],
        ['deployment_admin.revoked', 'u-ann'],
      ]);
    });

    it('refuses a user caller — even a deployment admin cannot mint another', async () => {
      const scope = scopeFor(deploymentAdminCaller('u-ann', ['solo'], new Map([['solo', 'owner']])));

      await expect(
        setDeploymentAdmin({ email: 'bob@example.com', deploymentAdmin: true }, scope),
      ).rejects.toBeInstanceOf(ForbiddenError);
      expect(await userProfileRepo.getProfile('u-bob')).toBeNull();
    });

    it('404s an email nobody signed up with', async () => {
      await expect(
        setDeploymentAdmin({ email: 'ghost@example.com', deploymentAdmin: true }, scopeFor()),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  describe('listDeploymentAdmins', () => {
    it('lists display names and emails to any signed-in user', async () => {
      await userProfileRepo.setDeploymentAdmin('u-ann', true);
      await userProfileRepo.setDeploymentAdmin('u-bob', true);
      await userProfileRepo.setDeploymentAdmin('u-bob', false);

      const result = await listDeploymentAdmins({}, scopeFor(userCaller('u-member', ['alpha'])));

      expect(result).toEqual({ admins: [{ displayName: 'Ann Ops', email: 'ann@example.com' }] });
    });

    it('answers an empty list on a deployment nobody has been granted on', async () => {
      await expect(listDeploymentAdmins({}, scopeFor(userCaller('u-member', [])))).resolves.toEqual({ admins: [] });
    });
  });
});
