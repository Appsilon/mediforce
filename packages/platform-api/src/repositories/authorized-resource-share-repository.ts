import type {
  ResourceShare,
  ResourceShareKind,
  ResourceShareRepository,
  ResourceShareWrite,
} from '@mediforce/platform-core';
import type { CallerIdentity } from '../auth';
import { AuthorizedScope } from './authorized-repository';

export class AuthorizedResourceShareRepository extends AuthorizedScope {
  constructor(
    caller: CallerIdentity,
    private readonly raw: ResourceShareRepository,
  ) {
    super(caller);
  }

  grant = async (write: ResourceShareWrite): Promise<ResourceShare> => {
    this.assertNamespaceWrite(write.ownerNamespace);
    return this.raw.grant(write);
  };

  revoke = async (
    resourceKind: ResourceShareKind,
    ownerNamespace: string,
    resourceId: string,
    targetNamespace: string,
  ): Promise<void> => {
    this.assertNamespaceWrite(ownerNamespace);
    await this.raw.revoke(resourceKind, ownerNamespace, resourceId, targetNamespace);
  };

  listGrantedBy = async (
    resourceKind: ResourceShareKind,
    ownerNamespace: string,
    resourceId: string,
  ): Promise<ResourceShare[]> => {
    this.assertNamespaceWrite(ownerNamespace);
    return this.raw.listGrantedBy(resourceKind, ownerNamespace, resourceId);
  };

  revokeAll = async (
    resourceKind: ResourceShareKind,
    ownerNamespace: string,
    resourceId: string,
  ): Promise<void> => {
    this.assertNamespaceWrite(ownerNamespace);
    await this.raw.revokeAll(resourceKind, ownerNamespace, resourceId);
  };

  listGrantedByUnchecked = (
    resourceKind: ResourceShareKind,
    ownerNamespace: string,
    resourceId: string,
  ): Promise<ResourceShare[]> => this.raw.listGrantedBy(resourceKind, ownerNamespace, resourceId);

  /** What has been shared into this Namespace — readable by its own members,
   *  the same gate `AuthorizedSkillRepository.list` uses. */
  listGrantedTo = async (resourceKind: ResourceShareKind, targetNamespace: string): Promise<ResourceShare[]> => {
    if (this.canSeeNamespace(targetNamespace) === false) return [];
    return this.raw.listGrantedTo(resourceKind, targetNamespace);
  };
}
