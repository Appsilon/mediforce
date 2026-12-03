import type { ResourceShare, ResourceShareKind } from '../schemas/resource-share';

export type ResourceShareWrite = Omit<ResourceShare, 'grantedAt'>;

export interface ResourceShareRepository {
  grant(write: ResourceShareWrite): Promise<ResourceShare>;
  revoke(
    resourceKind: ResourceShareKind,
    ownerNamespace: string,
    resourceId: string,
    targetNamespace: string,
  ): Promise<void>;
  /** Every share granted on this resource, revoked in one call — used before
   *  deleting the resource itself, so a reused id never inherits a grant a
   *  failure mid-loop would have left behind. */
  revokeAll(
    resourceKind: ResourceShareKind,
    ownerNamespace: string,
    resourceId: string,
  ): Promise<void>;
  listGrantedBy(
    resourceKind: ResourceShareKind,
    ownerNamespace: string,
    resourceId: string,
  ): Promise<ResourceShare[]>;
  /** Every share granted to this Namespace — what it may reach beyond its own
   *  resources and the public ones. */
  listGrantedTo(
    resourceKind: ResourceShareKind,
    targetNamespace: string,
  ): Promise<ResourceShare[]>;
}
