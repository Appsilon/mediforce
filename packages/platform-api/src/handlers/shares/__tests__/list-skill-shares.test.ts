import { describe, it, expect } from 'vitest';
import { shareSkill } from '../share-skill';
import { listSkillShares } from '../list-skill-shares';
import { OWNER, TARGET, scopeWithSkill } from './fixtures';

describe('listSkillShares', () => {
  it('lists an empty array when no shares exist', async () => {
    const scope = await scopeWithSkill();
    expect((await listSkillShares({ namespace: OWNER, id: 'sdtm-mapping' }, scope)).shares).toEqual([]);
  });

  it('lists a granted share', async () => {
    const scope = await scopeWithSkill();
    await shareSkill({ namespace: OWNER, id: 'sdtm-mapping', targetNamespace: TARGET }, scope);
    expect((await listSkillShares({ namespace: OWNER, id: 'sdtm-mapping' }, scope)).shares.map((s) => s.targetNamespace)).toEqual([TARGET]);
  });

  it('the reachability check (may-hold-skills.ts) reads shares via listGrantedByUnchecked, unscoped by caller visibility', async () => {
    const scope = await scopeWithSkill();
    await shareSkill({ namespace: OWNER, id: 'sdtm-mapping', targetNamespace: TARGET }, scope);
    const shares = await scope.shares.listGrantedByUnchecked('skill', OWNER, 'sdtm-mapping');
    expect(shares.map((s) => s.targetNamespace)).toContain(TARGET);
  });
});
