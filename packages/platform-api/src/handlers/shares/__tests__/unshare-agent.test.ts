import { describe, it, expect } from 'vitest';
import { shareAgent } from '../share-agent';
import { unshareAgent } from '../unshare-agent';
import { listAgentShares } from '../list-agent-shares';
import { TARGET, scopeWithAgent } from './fixtures';

describe('unshareAgent', () => {
  it('revokes an Agent share', async () => {
    const { scope, agentId } = await scopeWithAgent();
    await shareAgent({ id: agentId, targetNamespace: TARGET }, scope);
    await unshareAgent({ id: agentId, targetNamespace: TARGET }, scope);
    expect((await listAgentShares({ id: agentId }, scope)).shares).toEqual([]);
  });

  it('unshare of an absent grant is a no-op, not an error', async () => {
    const { scope, agentId } = await scopeWithAgent();
    await expect(unshareAgent({ id: agentId, targetNamespace: TARGET }, scope)).resolves.toEqual({ success: true });
  });
});
