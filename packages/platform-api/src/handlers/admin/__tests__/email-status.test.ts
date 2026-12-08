import { describe, expect, it } from 'vitest';
import { getEmailStatus } from '../email-status';
import { ForbiddenError } from '../../../errors';
import { createTestScope, deploymentAdminCaller, userCaller } from '../../../repositories/__tests__/create-test-scope';

describe('getEmailStatus handler', () => {
  it('returns null provider when emailProviderInfo is not configured', async () => {
    const scope = createTestScope();
    const result = await getEmailStatus({}, scope);

    expect(result).toEqual({ provider: null, configured: false, from: null });
  });

  it('returns provider info when configured', async () => {
    const scope = createTestScope({
      emailProviderInfo: { provider: 'smtp', configured: true, from: 'test@example.com' },
    });
    const result = await getEmailStatus({}, scope);

    expect(result).toEqual({ provider: 'smtp', configured: true, from: 'test@example.com' });
  });

  it('rejects a workspace owner who is not a deployment admin, and says who is (#1389)', async () => {
    const scope = createTestScope({
      caller: userCaller('u1', ['ns1'], new Map([['ns1', 'owner']])),
    });
    await expect(getEmailStatus({}, scope)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getEmailStatus({}, scope)).rejects.toThrow(
      'Email status needs a deployment admin: none yet',
    );
  });

  it('answers a deployment admin', async () => {
    const scope = createTestScope({
      caller: deploymentAdminCaller('u1', ['ns1']),
      emailProviderInfo: { provider: 'smtp', configured: true, from: 'test@example.com' },
    });
    await expect(getEmailStatus({}, scope)).resolves.toEqual({
      provider: 'smtp',
      configured: true,
      from: 'test@example.com',
    });
  });
});
