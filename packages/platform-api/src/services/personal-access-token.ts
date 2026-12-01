import { createHash, randomBytes } from 'node:crypto';
import {
  PERSONAL_ACCESS_TOKEN_PREFIX,
  personalAccessTokenStatus,
  type PersonalAccessToken,
  type PersonalAccessTokenRepository,
} from '@mediforce/platform-core';

/**
 * Personal access token crypto and lookup (ADR-0032). Framework-free, like
 * `join-link.ts` beside it: handlers mint here, and the Next.js auth boundary
 * (`resolveCallerIdentity`, `proxy.ts`) resolves here, so the two cannot
 * disagree about the format or about what counts as a live token.
 */

/** Characters of the plaintext kept as `tokenPrefix`: `mf_pat_` plus four. */
const DISPLAY_PREFIX_LENGTH = PERSONAL_ACCESS_TOKEN_PREFIX.length + 4;

export interface MintedPersonalAccessToken {
  readonly plaintext: string;
  readonly tokenPrefix: string;
  readonly sha256Hash: string;
}

/** A fresh `mf_pat_<32 random bytes, base64url>` and what the store keeps of it. */
export function mintPersonalAccessToken(): MintedPersonalAccessToken {
  const plaintext = `${PERSONAL_ACCESS_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
  return {
    plaintext,
    tokenPrefix: plaintext.slice(0, DISPLAY_PREFIX_LENGTH),
    sha256Hash: hashPersonalAccessToken(plaintext),
  };
}

/**
 * SHA-256, base64url without padding — Better Auth's `apikey.key` encoding, so
 * moving onto `@better-auth/api-key` (#1729) copies the column as it is.
 */
export function hashPersonalAccessToken(plaintext: string): string {
  return createHash('sha256').update(plaintext).digest('base64url');
}

export function isPersonalAccessToken(credential: string): boolean {
  return credential.startsWith(PERSONAL_ACCESS_TOKEN_PREFIX);
}

/**
 * The PAT a request presents, from `Authorization: Bearer` or `X-Api-Key` —
 * the second so the CLI and MCP, which send `MEDIFORCE_API_KEY` as
 * `X-Api-Key`, work unchanged with `MEDIFORCE_API_KEY=mf_pat_…`. `null` when
 * neither header carries one.
 */
export function presentedPersonalAccessToken(headers: Headers): string | null {
  const authorization = headers.get('authorization');
  if (authorization !== null) {
    const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
    if (match !== null && isPersonalAccessToken(match[1]) === true) return match[1];
  }
  const apiKey = headers.get('x-api-key');
  if (apiKey !== null && isPersonalAccessToken(apiKey) === true) return apiKey;
  return null;
}

/** The live token `plaintext` names, or `null` when it is unknown, revoked or expired. */
export async function findLivePersonalAccessToken(
  repository: Pick<PersonalAccessTokenRepository, 'findByHash'>,
  plaintext: string,
  now: Date,
): Promise<PersonalAccessToken | null> {
  const token = await repository.findByHash(hashPersonalAccessToken(plaintext));
  if (token === null) return null;
  return personalAccessTokenStatus(token, now) === 'active' ? token : null;
}
