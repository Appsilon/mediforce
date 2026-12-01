import { fileTreeBytes } from '@mediforce/platform-core';
import type { CallerScope } from '../../repositories/index';
import type { ListSkillsInput, ListSkillsOutput } from '../../contract/skills';

/** A workspace's Skills; with `includePublic`, followed by every other
 *  workspace's public ones and every private one shared with this workspace
 *  (ADR-0034): the Skills an Agent of that workspace may hold. */
export async function listSkills(input: ListSkillsInput, scope: CallerScope): Promise<ListSkillsOutput> {
  const own = await scope.skills.list(input.namespace);
  if (input.includePublic !== true) return { skills: own };
  const others = (await scope.skills.listPublic()).filter((skill) => skill.namespace !== input.namespace);
  const seen = new Set([...own, ...others].map((skill) => `${skill.namespace}/${skill.id}`));
  const grants = await scope.shares.listGrantedTo('skill', input.namespace);
  const shared = await Promise.all(
    grants
      .filter((grant) => seen.has(`${grant.ownerNamespace}/${grant.resourceId}`) === false)
      .map((grant) => scope.skills.getByIdUnchecked(grant.ownerNamespace, grant.resourceId)),
  );
  const sharedSummaries = shared
    .filter((skill) => skill !== null)
    .map(({ files, ...summary }) => ({ ...summary, paths: files.map((file) => file.path), size: fileTreeBytes(files) }));
  return { skills: [...own, ...others, ...sharedSummaries] };
}
