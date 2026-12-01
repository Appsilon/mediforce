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
  listGrantedBy(
    resourceKind: ResourceShareKind,
    ownerNamespace: string,
    resourceId: string,
  ): Promise<ResourceShare[]>;
}
