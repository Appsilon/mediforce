import { z } from 'zod';
import {
  PersonalAccessTokenSchema,
  PersonalAccessTokenStatusSchema,
} from '@mediforce/platform-core';

/**
 * Personal access tokens (ADR-0032): credentials that let a machine act as the
 * user who minted them.
 *
 * The view never carries the hash, and the plaintext appears in exactly one
 * response — `create`'s. A lost token is re-minted, never recovered.
 */

export const PersonalAccessTokenViewSchema = PersonalAccessTokenSchema.extend({
  status: PersonalAccessTokenStatusSchema,
});

export type PersonalAccessTokenView = z.infer<typeof PersonalAccessTokenViewSchema>;

/** The longest expiry the settings form and the API accept; no expiry stays an option. */
export const MAX_PERSONAL_ACCESS_TOKEN_EXPIRY_DAYS = 365;

export const CreatePersonalAccessTokenInputSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    /** Restrict the token to this one workspace. Omitted, it reaches every workspace the user belongs to. */
    namespace: z
      .string()
      .min(1)
      .regex(/^[a-z0-9-]+$/, 'namespace must be lowercase alphanumeric with hyphens only')
      .optional(),
    /** Omitted, the token does not expire. */
    expiresInDays: z.number().int().min(1).max(MAX_PERSONAL_ACCESS_TOKEN_EXPIRY_DAYS).optional(),
  })
  .strict();

export const CreatePersonalAccessTokenOutputSchema = z.object({
  token: PersonalAccessTokenViewSchema,
  /** `mf_pat_…`, returned exactly once. Only its hash is stored. */
  plaintext: z.string(),
});

export type CreatePersonalAccessTokenInput = z.infer<typeof CreatePersonalAccessTokenInputSchema>;
export type CreatePersonalAccessTokenOutput = z.infer<typeof CreatePersonalAccessTokenOutputSchema>;

/**
 * A user caller (session or token) always lists their own tokens and may not
 * name anyone else. A system caller has no identity of its own, so it names
 * the user whose tokens it means.
 */
export const ListPersonalAccessTokensInputSchema = z
  .object({ uid: z.string().min(1).optional() })
  .strict();

export const ListPersonalAccessTokensOutputSchema = z.object({
  tokens: z.array(PersonalAccessTokenViewSchema),
});

export type ListPersonalAccessTokensInput = z.infer<typeof ListPersonalAccessTokensInputSchema>;
export type ListPersonalAccessTokensOutput = z.infer<typeof ListPersonalAccessTokensOutputSchema>;

export const RevokePersonalAccessTokenInputSchema = z.object({ id: z.string().min(1) }).strict();

export const RevokePersonalAccessTokenOutputSchema = z.object({
  token: PersonalAccessTokenViewSchema,
});

export type RevokePersonalAccessTokenInput = z.infer<typeof RevokePersonalAccessTokenInputSchema>;
export type RevokePersonalAccessTokenOutput = z.infer<typeof RevokePersonalAccessTokenOutputSchema>;
