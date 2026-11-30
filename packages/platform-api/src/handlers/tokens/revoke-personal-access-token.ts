import { ForbiddenError, NotFoundError } from '../../errors';
import type { CallerScope } from '../../repositories/index';
import type {
  RevokePersonalAccessTokenInput,
  RevokePersonalAccessTokenOutput,
} from '../../contract/tokens';
import { actorFromCaller } from '../_helpers';
import { toPersonalAccessTokenView, tokenAuditNamespace } from './_shared';

/**
 * Revoke a personal access token. The next request that presents it gets 401.
 *
 * - A session revokes its own user's tokens. Someone else's token 404s rather
 *   than 403s, so token ids cannot be probed.
 * - A token may not revoke tokens, its own included: managing credentials
 *   stays with the person signed in.
 * - The system API key revokes any token by id — the operator's answer to a
 *   leaked token whose owner is not around.
 *
 * Already revoked 404s too: the store's revoke matches live rows only.
 */
export async function revokePersonalAccessToken(
  input: RevokePersonalAccessTokenInput,
  scope: CallerScope,
): Promise<RevokePersonalAccessTokenOutput> {
  const { caller } = scope;
  if (caller.kind === 'user' && caller.tokenId !== undefined) {
    throw new ForbiddenError('A personal access token cannot revoke tokens. Revoke it from a signed-in session.');
  }

  const notFound = new NotFoundError(`No live personal access token '${input.id}'`);
  const existing = await scope.personalAccessTokens.getById(input.id);
  if (existing === null) throw notFound;
  if (caller.kind === 'user' && existing.uid !== caller.uid) throw notFound;

  const now = new Date();
  const revoked = await scope.personalAccessTokens.revoke(input.id, now);
  if (revoked === null) throw notFound;

  // Resolved after the revoke on purpose: a missing audit workspace must not
  // keep a leaked token alive.
  const auditNamespace = await tokenAuditNamespace(scope, revoked.uid, revoked.namespace);
  if (auditNamespace !== null) {
    await scope.system.audit.append({
      ...actorFromCaller(scope),
      action: 'personal_access_token.revoked',
      description: `Personal access token '${revoked.name}' revoked`,
      timestamp: now.toISOString(),
      inputSnapshot: { id: input.id },
      outputSnapshot: { id: revoked.id, uid: revoked.uid, tokenPrefix: revoked.tokenPrefix, revokedAt: revoked.revokedAt },
      basis: 'Personal access token revoked via API',
      entityType: 'personalAccessToken',
      entityId: revoked.id,
      namespace: auditNamespace,
    });
  }

  return { token: toPersonalAccessTokenView(revoked, now) };
}
