import { describe, it, expect } from 'vitest';
import type { Namespace } from '@mediforce/platform-core';
import { InMemorySkillRepository } from '@mediforce/platform-core/testing';
import { createTestScope, userCaller, InMemoryNamespaceRepo } from '../../../testing/index';
import type { CallerScope } from '../../../repositories/index';
import { NotFoundError, ValidationError } from '../../../errors';
import { updateSkill } from '../../skills/update-skill';
import { shareSkill } from '../share-skill';
import { unshareSkill } from '../unshare-skill';
import { listSkillShares } from '../list-skill-shares';
import { shareAgent } from '../share-agent';
import { unshareAgent } from '../unshare-agent';
import { listAgentShares } from '../list-agent-shares';

const OWNER = 'appsilon';
const TARGET = 'other-ws';

function namespace(handle: string): Namespace {
  return { handle, type: 'organization', displayName: handle, createdAt: '2026-01-01T00:00:00.000Z' };
}

function namespaceRepo(): InMemoryNamespaceRepo {
  const repo = new InMemoryNamespaceRepo();
  repo.namespaces.set(OWNER, namespace(OWNER));
  repo.namespaces.set(TARGET, namespace(TARGET));
  return repo;
}

async function scopeWithSkill(caller = userCaller('uid-1', [OWNER])): Promise<CallerScope> {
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

async function scopeWithAgent(caller = userCaller('uid-1', [OWNER])): Promise<{ scope: CallerScope; agentId: string }> {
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

describe('shareSkill / unshareSkill / listSkillShares', () => {
  it('grants, lists, and revokes a Skill share', async () => {
    const scope = await scopeWithSkill();
    const { share } = await shareSkill({ namespace: OWNER, id: 'sdtm-mapping', targetNamespace: TARGET }, scope);
    expect(share.targetNamespace).toBe(TARGET);

    const listed = await listSkillShares({ namespace: OWNER, id: 'sdtm-mapping' }, scope);
    expect(listed.shares.map((s) => s.targetNamespace)).toEqual([TARGET]);

    await unshareSkill({ namespace: OWNER, id: 'sdtm-mapping', targetNamespace: TARGET }, scope);
    expect((await listSkillShares({ namespace: OWNER, id: 'sdtm-mapping' }, scope)).shares).toEqual([]);
  });

  it('unshare of an absent grant is a no-op, not an error', async () => {
    const scope = await scopeWithSkill();
    await expect(unshareSkill({ namespace: OWNER, id: 'sdtm-mapping', targetNamespace: TARGET }, scope)).resolves.toEqual({ success: true });
  });

  it('anti-enumerates: a non-member sees the Skill as missing, same as any other read', async () => {
    const scope = await scopeWithSkill(userCaller('uid-2', [TARGET]));
    await expect(shareSkill({ namespace: OWNER, id: 'sdtm-mapping', targetNamespace: TARGET }, scope)).rejects.toThrow(NotFoundError);
  });

  it('refuses a nonexistent Skill', async () => {
    const scope = await scopeWithSkill();
    await expect(shareSkill({ namespace: OWNER, id: 'missing', targetNamespace: TARGET }, scope)).rejects.toThrow(NotFoundError);
  });

  it('refuses a target Namespace that does not exist', async () => {
    const scope = await scopeWithSkill();
    await expect(shareSkill({ namespace: OWNER, id: 'sdtm-mapping', targetNamespace: 'ghost-ws' }, scope)).rejects.toThrow(ValidationError);
  });

  it('refuses sharing a Skill with its own owning Namespace', async () => {
    const scope = await scopeWithSkill();
    await expect(shareSkill({ namespace: OWNER, id: 'sdtm-mapping', targetNamespace: OWNER }, scope)).rejects.toThrow(ValidationError);
  });

  it('allows sharing a public Skill — redundant, but harmless (ADR-0032 decision 3)', async () => {
    const scope = await scopeWithSkill();
    await updateSkill({ namespace: OWNER, id: 'sdtm-mapping', visibility: 'public' }, scope);
    const { share } = await shareSkill({ namespace: OWNER, id: 'sdtm-mapping', targetNamespace: TARGET }, scope);
    expect(share.targetNamespace).toBe(TARGET);
    expect((await listSkillShares({ namespace: OWNER, id: 'sdtm-mapping' }, scope)).shares).toHaveLength(1);
  });
});

describe('shareAgent / unshareAgent / listAgentShares', () => {
  it('grants, lists, and revokes an Agent share', async () => {
    const { scope, agentId } = await scopeWithAgent();
    const { share } = await shareAgent({ id: agentId, targetNamespace: TARGET }, scope);
    expect(share.targetNamespace).toBe(TARGET);

    const listed = await listAgentShares({ id: agentId }, scope);
    expect(listed.shares.map((s) => s.targetNamespace)).toEqual([TARGET]);

    await unshareAgent({ id: agentId, targetNamespace: TARGET }, scope);
    expect((await listAgentShares({ id: agentId }, scope)).shares).toEqual([]);
  });

  it('refuses a caller who is not a member of the owning Namespace', async () => {
    const { agentId } = await scopeWithAgent();
    const outsiderScope = createTestScope({ caller: userCaller('uid-2', [TARGET]), namespaceRepo: namespaceRepo() });
    await expect(shareAgent({ id: agentId, targetNamespace: TARGET }, outsiderScope)).rejects.toThrow();
  });

  it('refuses a nonexistent Agent', async () => {
    const { scope } = await scopeWithAgent();
    await expect(shareAgent({ id: 'agent-def-9999', targetNamespace: TARGET }, scope)).rejects.toThrow(NotFoundError);
  });
});

it('the reachability check (may-hold-skills.ts) reads shares via listGrantedByUnchecked, unscoped by caller visibility', async () => {
  const scope = await scopeWithSkill();
  await shareSkill({ namespace: OWNER, id: 'sdtm-mapping', targetNamespace: TARGET }, scope);
  const shares = await scope.shares.listGrantedByUnchecked('skill', OWNER, 'sdtm-mapping');
  expect(shares.map((s) => s.targetNamespace)).toContain(TARGET);
});
