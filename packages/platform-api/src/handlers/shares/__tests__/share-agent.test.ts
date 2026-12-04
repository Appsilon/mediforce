import { describe, it, expect } from 'vitest';
import { NotFoundError } from '../../../errors';
import { shareAgent } from '../share-agent';
import { listAgentShares } from '../list-agent-shares';
import { TARGET, namespaceRepo, scopeWithAgent } from './fixtures';
import { createTestScope, userCaller } from '../../../testing/index';

describe('shareAgent', () => {
  it('grants an Agent share', async () => {
    const { scope, agentId } = await scopeWithAgent();
    const { share } = await shareAgent({ id: agentId, targetNamespace: TARGET }, scope);
    expect(share.targetNamespace).toBe(TARGET);
    expect((await listAgentShares({ id: agentId }, scope)).shares.map((s) => s.targetNamespace)).toEqual([TARGET]);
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
