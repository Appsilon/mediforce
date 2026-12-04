import { describe, it, expect } from 'vitest';
import { shareSkill } from '../share-skill';
import { unshareSkill } from '../unshare-skill';
import { listSkillShares } from '../list-skill-shares';
import { OWNER, TARGET, scopeWithSkill } from './fixtures';

describe('unshareSkill', () => {
  it('revokes a Skill share', async () => {
    const scope = await scopeWithSkill();
    await shareSkill({ namespace: OWNER, id: 'sdtm-mapping', targetNamespace: TARGET }, scope);
    await unshareSkill({ namespace: OWNER, id: 'sdtm-mapping', targetNamespace: TARGET }, scope);
    expect((await listSkillShares({ namespace: OWNER, id: 'sdtm-mapping' }, scope)).shares).toEqual([]);
  });

  it('unshare of an absent grant is a no-op, not an error', async () => {
    const scope = await scopeWithSkill();
    await expect(unshareSkill({ namespace: OWNER, id: 'sdtm-mapping', targetNamespace: TARGET }, scope)).resolves.toEqual({ success: true });
  });
});
