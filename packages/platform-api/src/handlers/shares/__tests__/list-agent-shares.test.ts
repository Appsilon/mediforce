import { describe, it, expect } from 'vitest';
import { shareAgent } from '../share-agent';
import { listAgentShares } from '../list-agent-shares';
import { TARGET, scopeWithAgent } from './fixtures';

describe('listAgentShares', () => {
  it('lists an empty array when no shares exist', async () => {
    const { scope, agentId } = await scopeWithAgent();
    expect((await listAgentShares({ id: agentId }, scope)).shares).toEqual([]);
  });

  it('lists a granted share', async () => {
    const { scope, agentId } = await scopeWithAgent();
    await shareAgent({ id: agentId, targetNamespace: TARGET }, scope);
    expect((await listAgentShares({ id: agentId }, scope)).shares.map((s) => s.targetNamespace)).toEqual([TARGET]);
  });
});
