import { z } from 'zod';
import { OutputBudgetSchema } from './output-budget';
import { ReasoningEffortSchema } from './reasoning-effort';
import { DefaultModelIdSchema } from './model-registry';

export const NamespaceTypeSchema = z.enum(['personal', 'organization']);

/**
 * A workspace brand color: a 6-digit hex string (`#rrggbb`), or `""` to signal
 * "cleared, fall back to the platform default" — the same two-state convention
 * `bio` uses. The UI converts the hex to an HSL triple at render time to
 * override the `--primary` / `--accent` design tokens.
 */
export const BrandColorSchema = z
  .string()
  .regex(/^(#[0-9a-fA-F]{6})?$/, 'must be a hex color like #0d9488');

/**
 * A workspace logo, stored inline as a base64 `data:` image URL (or `""` to
 * clear). Kept on the workspace record rather than the blob store so it travels
 * with the already-authenticated `namespaces.get` / `users.me` payloads and
 * renders via a plain `<img src>` — no separate authenticated fetch.
 *
 * The cap is a backstop, not the thing that keeps payloads small: the settings
 * upload downscales rasters to `LOGO_MAX_EDGE_PX` before encoding, so stored
 * logos land in the single-digit KB range and a user in ten branded workspaces
 * stays well under a megabyte on `users.me`. Uploads that would exceed this
 * even after downscaling are rejected.
 */
export const WORKSPACE_LOGO_MAX_CHARS = 512 * 1024;
export const WorkspaceLogoSchema = z
  .string()
  .max(WORKSPACE_LOGO_MAX_CHARS, 'logo image is too large')
  .refine(
    (value) => value === '' || /^data:image\/(png|jpeg|jpg|svg\+xml|webp|gif);base64,/.test(value),
    'logo must be a base64 image data URL',
  );

export const NamespaceSchema = z.object({
  handle: z.string().min(1),
  type: NamespaceTypeSchema,
  displayName: z.string().min(1),
  avatarUrl: z.string().url().optional(),
  icon: z.string().optional(),
  logo: WorkspaceLogoSchema.optional(),
  brandPrimaryColor: BrandColorSchema.optional(),
  brandAccentColor: BrandColorSchema.optional(),
  linkedUserId: z.string().optional(),
  bio: z.string().optional(),
  outputBudget: OutputBudgetSchema.optional(),
  reasoningEffort: ReasoningEffortSchema.optional(),
  defaultModel: DefaultModelIdSchema.optional(),
  createdAt: z.string().datetime(),
});

export const NamespaceMemberSchema = z.object({
  uid: z.string().min(1),
  role: z.enum(['owner', 'admin', 'member']),
  displayName: z.string().optional(),
  avatarUrl: z.string().url().optional(),
  outputBudget: OutputBudgetSchema.optional(),
  reasoningEffort: ReasoningEffortSchema.optional(),
  defaultModel: DefaultModelIdSchema.optional(),
  joinedAt: z.string().datetime(),
});

export const NamespaceMembershipSchema = z.object({
  handle: z.string().min(1),
  role: z.enum(['owner', 'admin', 'member']),
});

export type NamespaceType = z.infer<typeof NamespaceTypeSchema>;
export type Namespace = z.infer<typeof NamespaceSchema>;
export type NamespaceMember = z.infer<typeof NamespaceMemberSchema>;
export type NamespaceMembership = z.infer<typeof NamespaceMembershipSchema>;

/** A member's own model settings in a workspace. `undefined` leaves a field; `null` clears it. */
export interface MemberModelSettingsUpdate {
  readonly outputBudget?: NamespaceMember['outputBudget'] | null;
  readonly reasoningEffort?: NamespaceMember['reasoningEffort'] | null;
  readonly defaultModel?: string | null;
}

export function withMemberModelSettings<Member extends Pick<NamespaceMember, 'outputBudget' | 'reasoningEffort' | 'defaultModel'>>(
  member: Member,
  settings: MemberModelSettingsUpdate,
): Member {
  const next: Member = { ...member };
  if (settings.outputBudget === null) delete next.outputBudget;
  else if (settings.outputBudget !== undefined) next.outputBudget = settings.outputBudget;
  if (settings.reasoningEffort === null) delete next.reasoningEffort;
  else if (settings.reasoningEffort !== undefined) next.reasoningEffort = settings.reasoningEffort;
  if (settings.defaultModel === null) delete next.defaultModel;
  else if (settings.defaultModel !== undefined) next.defaultModel = settings.defaultModel;
  return next;
}

type ModelSettingsFields = Pick<NamespaceMember, 'outputBudget' | 'reasoningEffort' | 'defaultModel'>;

/** What a member's calls in a workspace get: each of their own settings, else the workspace's. */
export function effectiveModelSettings(
  workspace: ModelSettingsFields | null | undefined,
  member: ModelSettingsFields | null | undefined,
): {
  outputBudget: NonNullable<NamespaceMember['outputBudget']>;
  defaultModel: string | undefined;
  reasoningEffort: NonNullable<NamespaceMember['reasoningEffort']>;
} {
  return {
    outputBudget: member?.outputBudget ?? workspace?.outputBudget ?? 'default',
    reasoningEffort: member?.reasoningEffort ?? workspace?.reasoningEffort ?? 'default',
    defaultModel: member?.defaultModel ?? workspace?.defaultModel,
  };
}
