import type { DeleteAgentInput, DeleteAgentOutput } from '../../contract/agents';
import type { CallerScope } from '../../repositories/index';
import { actorFromCaller, loadOr404 } from '../_helpers';

export async function deleteAgent(
  input: DeleteAgentInput,
  scope: CallerScope,
): Promise<DeleteAgentOutput> {
  // Load first so the audit snapshot can reference the pre-delete shape;
  // wrapper's `delete` will also enforce the namespace-write gate.
  const existing = await loadOr404(scope.agentDefinitions.getById(input.id), 'Agent not found');
  await scope.agentDefinitions.delete(input.id);
  if (existing.namespace !== undefined) {
    const shares = await scope.shares.listGrantedBy('agent', existing.namespace, input.id);
    await Promise.all(shares.map((share) =>
      scope.shares.revoke('agent', existing.namespace!, input.id, share.targetNamespace)));
  }
  const actor = actorFromCaller(scope);
  await scope.system.audit.append({
    ...actor,
    action: 'agent.deleted',
    description: `Agent '${existing.name ?? input.id}' deleted`,
    timestamp: new Date().toISOString(),
    inputSnapshot: { agentId: input.id, namespace: existing.namespace ?? null },
    outputSnapshot: {},
    basis: 'Agent deleted via API',
    entityType: 'agentDefinition',
    entityId: input.id,
    ...(existing.namespace !== undefined ? { namespace: existing.namespace } : {}),
  });
  return { success: true };
}
