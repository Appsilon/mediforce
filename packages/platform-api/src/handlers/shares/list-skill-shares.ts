import { NotFoundError } from '../../errors';
import type { CallerScope } from '../../repositories/index';
import type { ListSkillSharesInput, ListSkillSharesOutput } from '../../contract/shares';

export async function listSkillShares(
  input: ListSkillSharesInput,
  scope: CallerScope,
): Promise<ListSkillSharesOutput> {
  const { namespace, id } = input;
  const skill = await scope.skills.getById(namespace, id);
  if (skill === null) {
    throw new NotFoundError(`Skill '${id}' not found in namespace '${namespace}'`);
  }
  const shares = await scope.shares.listGrantedBy('skill', namespace, id);
  return { shares };
}
