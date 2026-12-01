import type { Namespace } from '@mediforce/platform-core';
import { InMemorySkillRepository } from '@mediforce/platform-core/testing';
import { createTestScope, userCaller, InMemoryNamespaceRepo } from '../../../testing/index';
import type { CallerScope } from '../../../repositories/index';

export const OWNER = 'appsilon';
export const TARGET = 'other-ws';

function namespace(handle: string): Namespace {
  return { handle, type: 'organization', displayName: handle, createdAt: '2026-01-01T00:00:00.000Z' };
}

export function namespaceRepo(): InMemoryNamespaceRepo {
  const repo = new InMemoryNamespaceRepo();
  repo.namespaces.set(OWNER, namespace(OWNER));
  repo.namespaces.set(TARGET, namespace(TARGET));
  return repo;
}

export async function scopeWithSkill(caller = userCaller('uid-1', [OWNER])): Promise<CallerScope> {
  const skillRepo = new InMemorySkillRepository();
  const ownerScope = createTestScope({ caller: userCaller('uid-1', [OWNER]), namespaceRepo: namespaceRepo(), skillRepo });
  await ownerScope.skills.create({
    namespace: OWNER,
    id: 'sdtm-mapping',
    name: 'sdtm-mapping',
    description: 'Map raw data to SDTM',
    visibility: 'private',
    contentHash: 'hash-1',
    files: [{ path: 'SKILL.md', contents: '---\nname: sdtm-mapping\ndescription: x\n---\n' }],
  });
  return createTestScope({ caller, namespaceRepo: namespaceRepo(), skillRepo });
}

export async function scopeWithAgent(
  caller = userCaller('uid-1', [OWNER]),
): Promise<{ scope: CallerScope; agentId: string }> {
  const scope = createTestScope({ caller, namespaceRepo: namespaceRepo() });
  const agent = await scope.agentDefinitions.create({
    kind: 'plugin',
    name: 'SDTM Mapper',
    iconName: 'Bot',
    description: '',
    foundationModel: 'anthropic/claude-sonnet-4',
    systemPrompt: '',
    inputDescription: '',
    outputDescription: '',
    namespace: OWNER,
    visibility: 'private',
  });
  return { scope, agentId: agent.id };
}
