import { z } from 'zod';

/**
 * Personal access tokens (ADR-0032): a credential that lets a machine act as
 * the user who minted it. A PAT resolves to the same caller as that user's
 * browser session, so every gate a session passes through applies to it
 * unchanged; the only narrowing is the optional single-workspace restriction.
 *
 * The plaintext (`mf_pat_<32 random bytes, base64url>`) is shown once, at
 * creation. Only its SHA-256 is stored, and the hash never leaves the store,
 * so this schema does not carry it.
 */

/** Every token starts with this, so a credential is recognisable as a PAT before any lookup. */
export const PERSONAL_ACCESS_TOKEN_PREFIX = 'mf_pat_';

/**
 * How long `lastUsedAt` may lag. Recording every request would turn each
 * machine call into a write; once an hour still answers "is this token still
 * in use?", which is the question the column exists for.
 */
export const PERSONAL_ACCESS_TOKEN_LAST_USED_DEBOUNCE_MS = 60 * 60 * 1000;

export const PersonalAccessTokenSchema = z.object({
  id: z.string().min(1),
  /** The user the token acts as. */
  uid: z.string().min(1),
  name: z.string().min(1),
  /** The first characters of the plaintext (`mf_pat_` plus four), enough to recognise a token in a list. */
  tokenPrefix: z.string().min(1),
  /** The one workspace the token may reach, or `null` for every workspace the user is a member of. */
  namespace: z.string().min(1).nullable(),
  /** ISO-8601, or `null` for a token that does not expire. */
  expiresAt: z.string().datetime().nullable(),
  /** ISO-8601, recorded at most once per `PERSONAL_ACCESS_TOKEN_LAST_USED_DEBOUNCE_MS`. */
  lastUsedAt: z.string().datetime().nullable(),
  /** ISO-8601, or `null` while the token is live. */
  revokedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});

export type PersonalAccessToken = z.infer<typeof PersonalAccessTokenSchema>;

export const PersonalAccessTokenStatusSchema = z.enum(['active', 'revoked', 'expired']);

export type PersonalAccessTokenStatus = z.infer<typeof PersonalAccessTokenStatusSchema>;

/**
 * Whether a token authenticates right now. A revocation outranks the clock, so
 * a token revoked after it expired reads as revoked: that is the deliberate act.
 * Shared by the auth boundary, the settings list and the CLI table so they
 * cannot disagree about what "expired" means.
 */
export function personalAccessTokenStatus(
  token: Pick<PersonalAccessToken, 'revokedAt' | 'expiresAt'>,
  now: Date,
): PersonalAccessTokenStatus {
  if (token.revokedAt !== null) return 'revoked';
  if (token.expiresAt !== null && Date.parse(token.expiresAt) <= now.getTime()) return 'expired';
  return 'active';
}

/** Whether `lastUsedAt` is stale enough to be written again. */
export function shouldRecordPersonalAccessTokenUse(
  token: Pick<PersonalAccessToken, 'lastUsedAt'>,
  now: Date,
): boolean {
  if (token.lastUsedAt === null) return true;
  return now.getTime() - Date.parse(token.lastUsedAt) >= PERSONAL_ACCESS_TOKEN_LAST_USED_DEBOUNCE_MS;
}
