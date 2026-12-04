import type { CallerScope } from '../../repositories/index';
import type { UnshareSkillInput, UnshareSkillOutput } from '../../contract/shares';
import { actorFromCaller } from '../_helpers';

export async function unshareSkill(
  input: UnshareSkillInput,
  scope: CallerScope,
): Promise<UnshareSkillOutput> {
  const { namespace, id, targetNamespace } = input;
  await scope.shares.revoke('skill', namespace, id, targetNamespace);

  await scope.system.audit.append({
    ...actorFromCaller(scope),
    action: 'skill.unshared',
    description: `Skill '${id}' unshared from '${namespace}' with '${targetNamespace}'`,
    timestamp: new Date().toISOString(),
    inputSnapshot: { namespace, id, targetNamespace },
    outputSnapshot: { targetNamespace },
    basis: 'Skill unshared via API',
    entityType: 'skill',
    entityId: id,
    namespace,
  });

  return { success: true };
}
