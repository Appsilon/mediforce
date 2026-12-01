import { NotFoundError, ValidationError } from '../../errors';
import type { CallerScope } from '../../repositories/index';
import type { ShareAgentInput, ShareAgentOutput } from '../../contract/shares';
import { actorFromCaller } from '../_helpers';
import { assertShareableTarget } from './_helpers';

export async function shareAgent(
  input: ShareAgentInput,
  scope: CallerScope,
): Promise<ShareAgentOutput> {
  const { id, targetNamespace } = input;
  const agent = await scope.agentDefinitions.getById(id);
  if (agent === null) {
    throw new NotFoundError(`Agent '${id}' not found`);
  }
  if (agent.namespace === undefined) {
    throw new ValidationError(`agent '${id}' has no namespace of its own to share from`);
  }
  await assertShareableTarget(scope, agent.namespace, targetNamespace);

  const actor = actorFromCaller(scope);
  const share = await scope.shares.grant({
    resourceKind: 'agent',
    ownerNamespace: agent.namespace,
    resourceId: id,
    targetNamespace,
    grantedBy: actor.actorId,
  });

  await scope.system.audit.append({
    ...actor,
    action: 'agent.shared',
    description: `Agent '${id}' shared from '${agent.namespace}' with '${targetNamespace}'`,
    timestamp: new Date().toISOString(),
    inputSnapshot: { id, namespace: agent.namespace, targetNamespace },
    outputSnapshot: { targetNamespace },
    basis: 'Agent shared via API',
    entityType: 'agent',
    entityId: id,
    namespace: agent.namespace,
  });

  return { share };
}
