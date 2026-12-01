import { NotFoundError } from '../../errors';
import type { CallerScope } from '../../repositories/index';
import type { ShareSkillInput, ShareSkillOutput } from '../../contract/shares';
import { actorFromCaller } from '../_helpers';
import { assertShareableTarget } from './_helpers';

export async function shareSkill(
  input: ShareSkillInput,
  scope: CallerScope,
): Promise<ShareSkillOutput> {
  const { namespace, id, targetNamespace } = input;
  const skill = await scope.skills.getById(namespace, id);
  if (skill === null) {
    throw new NotFoundError(`Skill '${id}' not found in namespace '${namespace}'`);
  }
  await assertShareableTarget(scope, namespace, targetNamespace);

  const actor = actorFromCaller(scope);
  const share = await scope.shares.grant({
    resourceKind: 'skill',
    ownerNamespace: namespace,
    resourceId: id,
    targetNamespace,
    grantedBy: actor.actorId,
  });

  await scope.system.audit.append({
    ...actor,
    action: 'skill.shared',
    description: `Skill '${id}' shared from '${namespace}' with '${targetNamespace}'`,
    timestamp: new Date().toISOString(),
    inputSnapshot: { namespace, id, targetNamespace },
    outputSnapshot: { targetNamespace },
    basis: 'Skill shared via API',
    entityType: 'skill',
    entityId: id,
    namespace,
  });

  return { share };
}
