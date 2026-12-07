import { NotFoundError } from '../../errors';
import type { CallerScope } from '../../repositories/index';
import type { UnshareAgentInput, UnshareAgentOutput } from '../../contract/shares';
import { actorFromCaller } from '../_helpers';

export async function unshareAgent(
  input: UnshareAgentInput,
  scope: CallerScope,
): Promise<UnshareAgentOutput> {
  const { id, targetNamespace } = input;
  const agent = await scope.agentDefinitions.getById(id);
  if (agent === null) {
    throw new NotFoundError(`Agent '${id}' not found`);
  }
  if (agent.namespace !== undefined) {
    await scope.shares.revoke('agent', agent.namespace, id, targetNamespace);
  }

  await scope.system.audit.append({
    ...actorFromCaller(scope),
    action: 'agent.unshared',
    description: `Agent '${id}' unshared from '${agent.namespace ?? '(none)'}' with '${targetNamespace}'`,
    timestamp: new Date().toISOString(),
    inputSnapshot: { id, namespace: agent.namespace, targetNamespace },
    outputSnapshot: { targetNamespace },
    basis: 'Agent unshared via API',
    entityType: 'agent',
    entityId: id,
    namespace: agent.namespace,
  });

  return { success: true };
}
