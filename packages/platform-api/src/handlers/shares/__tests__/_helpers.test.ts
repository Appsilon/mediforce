import { describe, it, expect } from 'vitest';
import { createTestScope } from '../../../testing/index';
import { ValidationError } from '../../../errors';
import { assertShareableTarget } from '../_helpers';
import { namespaceRepo, OWNER, TARGET } from './fixtures';

describe('assertShareableTarget', () => {
  it('refuses sharing a resource with its own owning Namespace', async () => {
    const scope = createTestScope({ namespaceRepo: namespaceRepo() });
    await expect(assertShareableTarget(scope, OWNER, OWNER)).rejects.toThrow(ValidationError);
  });

  it('refuses a target Namespace that does not exist', async () => {
    const scope = createTestScope({ namespaceRepo: namespaceRepo() });
    await expect(assertShareableTarget(scope, OWNER, 'ghost-ws')).rejects.toThrow(ValidationError);
  });

  it('accepts a distinct, existing target Namespace', async () => {
    const scope = createTestScope({ namespaceRepo: namespaceRepo() });
    await expect(assertShareableTarget(scope, OWNER, TARGET)).resolves.toBeUndefined();
  });
});
