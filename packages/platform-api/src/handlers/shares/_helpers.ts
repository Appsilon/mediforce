import { ValidationError } from '../../errors';
import type { CallerScope } from '../../repositories/index';

export async function assertShareableTarget(
  scope: CallerScope,
  ownerNamespace: string,
  targetNamespace: string,
): Promise<void> {
  if (targetNamespace === ownerNamespace) {
    throw new ValidationError(`cannot share with its own namespace '${ownerNamespace}'`);
  }
  const target = await scope.workspaces.getNamespace(targetNamespace);
  if (target === null) {
    throw new ValidationError(`namespace '${targetNamespace}' does not exist`);
  }
}
