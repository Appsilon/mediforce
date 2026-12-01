import { ResourceShareSchema, type ResourceShare, type ResourceShareKind } from '../schemas/resource-share';
import type { ResourceShareRepository, ResourceShareWrite } from '../interfaces/resource-share-repository';

export class InMemoryResourceShareRepository implements ResourceShareRepository {
  private readonly shares = new Map<string, ResourceShare>();

  private key(resourceKind: ResourceShareKind, ownerNamespace: string, resourceId: string, targetNamespace: string): string {
    return `${resourceKind}/${ownerNamespace}/${resourceId}/${targetNamespace}`;
  }

  async grant(write: ResourceShareWrite): Promise<ResourceShare> {
    const key = this.key(write.resourceKind, write.ownerNamespace, write.resourceId, write.targetNamespace);
    const stored = ResourceShareSchema.parse({ ...write, grantedAt: new Date().toISOString() });
    this.shares.set(key, stored);
    return structuredClone(stored);
  }

  async revoke(
    resourceKind: ResourceShareKind,
    ownerNamespace: string,
    resourceId: string,
    targetNamespace: string,
  ): Promise<void> {
    this.shares.delete(this.key(resourceKind, ownerNamespace, resourceId, targetNamespace));
  }

  async revokeAll(
    resourceKind: ResourceShareKind,
    ownerNamespace: string,
    resourceId: string,
  ): Promise<void> {
    for (const share of await this.listGrantedBy(resourceKind, ownerNamespace, resourceId)) {
      this.shares.delete(this.key(resourceKind, ownerNamespace, resourceId, share.targetNamespace));
    }
  }

  async listGrantedBy(
    resourceKind: ResourceShareKind,
    ownerNamespace: string,
    resourceId: string,
  ): Promise<ResourceShare[]> {
    return [...this.shares.values()]
      .filter(
        (share) =>
          share.resourceKind === resourceKind &&
          share.ownerNamespace === ownerNamespace &&
          share.resourceId === resourceId,
      )
      .sort((left, right) => (left.targetNamespace < right.targetNamespace ? -1 : 1))
      .map((share) => structuredClone(share));
  }

  async listGrantedTo(resourceKind: ResourceShareKind, targetNamespace: string): Promise<ResourceShare[]> {
    return [...this.shares.values()]
      .filter((share) => share.resourceKind === resourceKind && share.targetNamespace === targetNamespace)
      .sort((left, right) => (left.ownerNamespace < right.ownerNamespace ? -1 : 1))
      .map((share) => structuredClone(share));
  }
}
