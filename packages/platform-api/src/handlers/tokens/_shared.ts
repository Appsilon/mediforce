import { personalAccessTokenStatus, type PersonalAccessToken } from '@mediforce/platform-core';
import type { PersonalAccessTokenView } from '../../contract/tokens';
import type { CallerScope } from '../../repositories/index';
import { resolvePersonalNamespace } from '../_helpers';

/** Wire shape for a token: the stored row plus the status every surface renders the same way. */
export function toPersonalAccessTokenView(token: PersonalAccessToken, now: Date): PersonalAccessTokenView {
  return { ...token, status: personalAccessTokenStatus(token, now) };
}

/**
 * Which workspace an audit record about `uid`'s token belongs to. Every audit
 * row needs one, and a token is a user's, not a workspace's: the workspace it
 * is restricted to when it has one, otherwise the user's personal workspace.
 */
export async function tokenAuditNamespace(
  scope: CallerScope,
  uid: string,
  restrictedTo: string | null,
): Promise<string | null> {
  return restrictedTo ?? resolvePersonalNamespace(scope, uid);
}
