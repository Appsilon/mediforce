import {
  InMemoryAuditRepository,
  InMemoryPersonalAccessTokenRepository,
} from '@mediforce/platform-core/testing';
import type { CallerIdentity } from '../../../auth';
import { InMemoryNamespaceRepo, createTestScope, userCaller } from '../../../testing/index';

export const apiKeyCaller: CallerIdentity = { kind: 'apiKey', isSystemActor: true };

/** Ada: personal workspace `ada`, member of `alpha`. */
export const ada = userCaller('uid-ada', ['ada', 'alpha']);

export interface TokenFixture {
  namespaceRepo: InMemoryNamespaceRepo;
  auditRepo: InMemoryAuditRepository;
  tokens: InMemoryPersonalAccessTokenRepository;
  scopeFor: (caller: CallerIdentity) => ReturnType<typeof createTestScope>;
}

/** Workspaces `alpha` (organization, Bob a member) and `ada` (Ada's personal one). */
export function createTokenFixture(): TokenFixture {
  const namespaceRepo = new InMemoryNamespaceRepo();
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
  const auditRepo = new InMemoryAuditRepository();
  const tokens = new InMemoryPersonalAccessTokenRepository();

  return {
    namespaceRepo,
    auditRepo,
    tokens,
    scopeFor: (caller) => createTestScope({ caller, namespaceRepo, auditRepo, personalAccessTokenRepo: tokens }),
  };
}
