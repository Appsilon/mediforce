import type { CallerScope } from '../../repositories/index';
import type {
  ListPersonalAccessTokensInput,
  ListPersonalAccessTokensOutput,
} from '../../contract/tokens';
import { resolveTargetUid } from '../_helpers';
import { toPersonalAccessTokenView } from './_shared';

/**
 * A user's personal access tokens, newest first — revoked and expired
 * included, so "is the token we gave the integration still live?" has an
 * answer. A user caller sees only their own, whether they came with a session
 * or with one of those tokens; the system key names the user. Hashes never
 * leave the store.
 */
export async function listPersonalAccessTokens(
  input: ListPersonalAccessTokensInput,
  scope: CallerScope,
): Promise<ListPersonalAccessTokensOutput> {
  const uid = resolveTargetUid(input, scope, 'personal access tokens', 'list personal access tokens');
  const now = new Date();
  const tokens = await scope.personalAccessTokens.listForUser(uid);
  return { tokens: tokens.map((token) => toPersonalAccessTokenView(token, now)) };
}
