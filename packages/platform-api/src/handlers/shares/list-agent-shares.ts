import { NotFoundError } from '../../errors';
import type { CallerScope } from '../../repositories/index';
import type { ListAgentSharesInput, ListAgentSharesOutput } from '../../contract/shares';

export async function listAgentShares(
  input: ListAgentSharesInput,
  scope: CallerScope,
): Promise<ListAgentSharesOutput> {
  const agent = await scope.agentDefinitions.getById(input.id);
  if (agent === null) {
    throw new NotFoundError(`Agent '${input.id}' not found`);
  }
  if (agent.namespace === undefined) {
    return { shares: [] };
  }
  const shares = await scope.shares.listGrantedBy('agent', agent.namespace, input.id);
  return { shares };
}
