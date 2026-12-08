import { describe, it, expect, beforeEach } from 'vitest';
import {
  InMemoryUserDirectoryService,
  InMemoryUserProfileRepository,
} from '@mediforce/platform-core/testing';
import {
  createTestScope,
  deploymentAdminCaller,
  userCaller,
} from '../../../repositories/__tests__/create-test-scope';
import { ForbiddenError } from '../../../errors';
import type { CallerIdentity } from '../../../auth';
import { assertDeploymentAdmin, readDeploymentAdmins } from '../_deployment-admins';

describe('_deployment-admins (#1389)', () => {
  let userDirectory: InMemoryUserDirectoryService;
  let userProfileRepo: InMemoryUserProfileRepository;

  beforeEach(() => {
    userDirectory = new InMemoryUserDirectoryService();
    userDirectory.addUser({ uid: 'u-ann', email: 'ann@example.com', displayName: 'Ann Ops' });
    userDirectory.addUser({ uid: 'u-bob', email: 'bob@example.com' });
    userProfileRepo = new InMemoryUserProfileRepository();
  });

  const scopeFor = (caller?: CallerIdentity) =>
    createTestScope({ userDirectory, userProfileRepo, ...(caller !== undefined ? { caller } : {}) });

  describe('readDeploymentAdmins', () => {
    it('reads names and emails, with null for what the directory does not know', async () => {
      await userProfileRepo.setDeploymentAdmin('u-ann', true);
      await userProfileRepo.setDeploymentAdmin('u-bob', true);

      const admins = await readDeploymentAdmins(scopeFor());

      expect(admins).toEqual(
        expect.arrayContaining([
          { displayName: 'Ann Ops', email: 'ann@example.com' },
          { displayName: null, email: 'bob@example.com' },
        ]),
      );
      expect(admins).toHaveLength(2);
    });
  });

  describe('assertDeploymentAdmin', () => {
    it('passes a deployment admin and the system API key', async () => {
      await expect(
        assertDeploymentAdmin(scopeFor(deploymentAdminCaller('u-ann', ['solo'])), 'Deleting images'),
      ).resolves.toBeUndefined();
      await expect(assertDeploymentAdmin(scopeFor(), 'Deleting images')).resolves.toBeUndefined();
    });

    it('refuses a workspace owner, naming the deployment admins and the workaround', async () => {
      await userProfileRepo.setDeploymentAdmin('u-ann', true);
      const owner = userCaller('u-owner', ['alpha'], new Map([['alpha', 'owner']]));

      const refusal = assertDeploymentAdmin(scopeFor(owner), 'Deleting images', 'Try the catalog.');

      await expect(refusal).rejects.toBeInstanceOf(ForbiddenError);
      await expect(refusal).rejects.toThrow(/^Deleting images.*Ann Ops \(ann@example\.com\)\. Try the catalog\.$/);
    });

    it('says how the first deployment admin is granted when there is none', async () => {
      const member = userCaller('u-member', ['alpha']);

      await expect(assertDeploymentAdmin(scopeFor(member), 'Deleting images')).rejects.toThrow(
        /none yet — whoever runs this deployment grants one with/,
      );
    });
  });
});
