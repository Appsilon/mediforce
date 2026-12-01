import { describe, it, expect } from 'vitest';
import { NotFoundError, ValidationError } from '../../../errors';
import { updateSkill } from '../../skills/update-skill';
import { shareSkill } from '../share-skill';
import { listSkillShares } from '../list-skill-shares';
import { OWNER, TARGET, scopeWithSkill } from './fixtures';
import { userCaller } from '../../../testing/index';

describe('shareSkill', () => {
  it('grants a Skill share', async () => {
    const scope = await scopeWithSkill();
    const { share } = await shareSkill({ namespace: OWNER, id: 'sdtm-mapping', targetNamespace: TARGET }, scope);
    expect(share.targetNamespace).toBe(TARGET);
    expect((await listSkillShares({ namespace: OWNER, id: 'sdtm-mapping' }, scope)).shares.map((s) => s.targetNamespace)).toEqual([TARGET]);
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
  });
});
