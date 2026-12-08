import { describe, it, expect, beforeEach } from 'vitest';
import {
  InMemoryAuditRepository,
  InMemoryUserDirectoryService,
  InMemoryUserProfileRepository,
} from '@mediforce/platform-core/testing';
import { createTestScope, userCaller } from '../../../repositories/__tests__/create-test-scope';
import type { CallerIdentity } from '../../../auth';
import { listDeploymentAdmins } from '../list-deployment-admins';

describe('listDeploymentAdmins (#1389)', () => {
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
