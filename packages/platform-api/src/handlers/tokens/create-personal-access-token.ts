import { randomUUID } from 'node:crypto';
import { assertNamespaceAccess } from '../../auth';
import { ForbiddenError, PreconditionFailedError } from '../../errors';
import type { CallerScope } from '../../repositories/index';
import type {
  CreatePersonalAccessTokenInput,
  CreatePersonalAccessTokenOutput,
} from '../../contract/tokens';
import { mintPersonalAccessToken } from '../../services/personal-access-token';
import { actorFromCaller } from '../_helpers';
import { toPersonalAccessTokenView, tokenAuditNamespace } from './_shared';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Mint a personal access token for the signed-in user (ADR-0032).
 *
 *   1. Session only. A token minting tokens would let one leaked credential
 *      outlive its own revocation; the system API key has no user to mint for.
 *   2. A workspace restriction must name a workspace the user belongs to —
 *      the token can never reach further than its user.
 *   3. Store only the hash and return the plaintext exactly once.
 *   4. Audit the token id and prefix, never the plaintext.
 */
export async function createPersonalAccessToken(
  input: CreatePersonalAccessTokenInput,
  scope: CallerScope,
): Promise<CreatePersonalAccessTokenOutput> {
  const { caller } = scope;
  if (caller.kind !== 'user' || caller.tokenId !== undefined) {
    throw new ForbiddenError('Personal access tokens can only be created from a signed-in session.');
  }
  const namespace = input.namespace ?? null;
  if (namespace !== null) assertNamespaceAccess(caller, namespace);

  const auditNamespace = await tokenAuditNamespace(scope, caller.uid, namespace);
  if (auditNamespace === null) {
    throw new PreconditionFailedError('You belong to no workspace, so a token would have nothing to reach.');
  }

  const now = new Date();
  const minted = mintPersonalAccessToken();
  const token = await scope.personalAccessTokens.create({
    id: randomUUID(),
    uid: caller.uid,
    name: input.name,
    tokenPrefix: minted.tokenPrefix,
    sha256Hash: minted.sha256Hash,
    namespace,
    expiresAt: input.expiresInDays === undefined ? null : new Date(now.getTime() + input.expiresInDays * DAY_MS),
  });

  await scope.system.audit.append({
    ...actorFromCaller(scope),
    action: 'personal_access_token.created',
    description: `Personal access token '${token.name}' created`,
    timestamp: now.toISOString(),
    inputSnapshot: { name: input.name, namespace, expiresInDays: input.expiresInDays ?? null },
    outputSnapshot: { id: token.id, tokenPrefix: token.tokenPrefix, expiresAt: token.expiresAt },
    basis: 'Personal access token created via API',
    entityType: 'personalAccessToken',
    entityId: token.id,
    namespace: auditNamespace,
  });

  return { token: toPersonalAccessTokenView(token, now), plaintext: minted.plaintext };
}
