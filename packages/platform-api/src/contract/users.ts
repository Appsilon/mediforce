import { z } from 'zod';
import { NamespaceHandleSchema } from './namespace-handle';
import {
  BrandColorSchema,
  HandleSchema,
  NamespaceMemberSchema,
  NamespaceTypeSchema,
  WorkspaceLogoSchema,
} from '@mediforce/platform-core';
import { RoleGrantSchema } from './namespaces';

export const GetMeInputSchema = z
  .object({
    /**
     * Server-to-server escape hatch: an apiKey caller has no user identity of
     * its own, so it must name the user whose `me` view it wants. User callers
     * always derive the uid from the verified session; if `uid` is set for a
     * user caller it MUST match `caller.uid` or the handler 403s.
     */
    uid: z.string().min(1).optional(),
  })
  .strict();

export const MeNamespaceSchema = z.object({
  handle: HandleSchema,
  type: NamespaceTypeSchema,
  displayName: z.string(),
  role: z.enum(['owner', 'admin', 'member']),
  avatarUrl: z.string().url().optional(),
  icon: z.string().optional(),
  logo: WorkspaceLogoSchema.optional(),
  brandPrimaryColor: BrandColorSchema.optional(),
  brandAccentColor: BrandColorSchema.optional(),
});

export const GetMeOutputSchema = z.object({
  user: z.object({
    uid: z.string(),
    email: z.string().email().nullable(),
    displayName: z.string().nullable(),
    /**
     * `true` when the user must change their password before continuing.
     * Defaults to `false` when no `users/{uid}` profile doc exists yet — see
     * `UserProfileRepository.getProfile`. Cleared via
     * `POST /api/users/me/clear-must-change-password`. Projected `false` when
     * password auth is off or the user has a linked Google/OIDC account; the
     * stored flag is not cleared.
     */
    mustChangePassword: z.boolean(),
    /**
     * `true` when the user already has a password credential. The
     * change-password form uses it to decide whether to ask for the current
     * password — `false` means first-time set (seeded invite, OAuth-only
     * account), which `POST /api/users/set-password` accepts without one.
     */
    hasPassword: z.boolean(),
    /**
     * `true` when the user is a deployment admin (ADR-0036) — the UI shows
     * Admin → Infrastructure only then. Always `false` through a token
     * restricted to one workspace, which reaches nothing deployment-wide.
     */
    deploymentAdmin: z.boolean(),
  }),
  namespaces: z.array(MeNamespaceSchema),
});

export type GetMeInput = z.infer<typeof GetMeInputSchema>;
export type GetMeOutput = z.infer<typeof GetMeOutputSchema>;
export type MeNamespace = z.infer<typeof MeNamespaceSchema>;

const NamespaceQuery = z.object({ namespace: z.string().min(1) });

export const ListNamespaceMembersInputSchema = NamespaceQuery;

export const NamespaceMemberWithAuthSchema = NamespaceMemberSchema.extend({
  /**
   * Resolved display name for the member: the workspace-scoped `displayName`
   * on the member doc when set, otherwise the `auth_users` profile name
   * looked up via `userDirectory.getUserMetadata`, otherwise `null`. UI
   * chains `?? member.uid` to render a stable fallback.
   */
  displayName: z.string().nullable(),
  /**
   * Contact / PII, gated server-side to owner/admin (and apiKey) callers — see
   * `listNamespaceMembers`. A plain member receives `null` for every row, so
   * `null` means either "no email on file" or "caller not privileged"; the UI
   * only shows the column to managers.
   */
  email: z.string().nullable(),
  /**
   * Per-member activity data, gated the same way as `email`. `null` means
   * either "never signed in" or "caller not privileged to see it".
   */
  lastSignInTime: z.string().nullable(),
  /**
   * The member's process-domain role grants in THIS workspace (ADR-0019) —
   * what they do in a process (`reviewer`, `PI`), not the Membership `role`
   * above. Each grant keeps its `workflowName`, so `reviewer` everywhere and
   * `reviewer` narrowed to `tealflow` stay distinguishable: the roster is the
   * read half of `setMemberRoles`, which is a full replace, and an editor that
   * wrote back a flattened list would silently widen every narrowed grant.
   *
   * Deliberately NOT a manager field: knowing who the reviewer is, is what a
   * member needs to route work, so it ships with the roster (name, avatar,
   * membership, join date) rather than with `email` / `lastSignInTime`. Empty
   * when no directory is wired.
   */
  grants: z.array(RoleGrantSchema),
});

export const ListNamespaceMembersOutputSchema = z.object({
  members: z.array(NamespaceMemberWithAuthSchema),
});

export type ListNamespaceMembersInput = z.infer<typeof ListNamespaceMembersInputSchema>;
export type ListNamespaceMembersOutput = z.infer<typeof ListNamespaceMembersOutputSchema>;
export type NamespaceMemberWithAuth = z.infer<typeof NamespaceMemberWithAuthSchema>;

export const InviteUserInputSchema = z.object({
  email: z.string().email(),
  displayName: z.string().min(1).optional(),
  namespaceHandle: NamespaceHandleSchema,
  role: z.enum(['member', 'admin']).optional().default('member'),
  inviterName: z.string().min(1).optional(),
});

export const InviteUserOutputSchema = z.object({
  uid: z.string(),
  email: z.string(),
  emailSent: z.boolean(),
  isExisting: z.boolean(),
});

export type InviteUserInput = z.infer<typeof InviteUserInputSchema>;
export type InviteUserOutput = z.infer<typeof InviteUserOutputSchema>;

export const ResendInviteInputSchema = z.object({
  uid: z.string().min(1),
  namespaceHandle: NamespaceHandleSchema,
});

export const ResendInviteOutputSchema = z.object({
  uid: z.string(),
  email: z.string(),
  emailSent: z.boolean(),
});

export type ResendInviteInput = z.infer<typeof ResendInviteInputSchema>;
export type ResendInviteOutput = z.infer<typeof ResendInviteOutputSchema>;

export const ClearMustChangePasswordInputSchema = z
  .object({
    /**
     * Server-to-server escape hatch: when an apiKey caller invokes this
     * endpoint (e.g. CLI `mediforce users clear-must-change-password`), it
     * must name the target uid since the system actor has no implicit
     * identity. User callers always derive the uid from the verified token;
     * if `uid` is set for a user caller it MUST match `caller.uid` or the
     * handler 403s.
     */
    uid: z.string().min(1).optional(),
  })
  .strict();

export const ClearMustChangePasswordOutputSchema = z.object({
  user: z.object({
    uid: z.string(),
    mustChangePassword: z.literal(false),
  }),
});

export type ClearMustChangePasswordInput = z.infer<typeof ClearMustChangePasswordInputSchema>;
export type ClearMustChangePasswordOutput = z.infer<typeof ClearMustChangePasswordOutputSchema>;

export const SetPasswordInputSchema = z
  .object({
    newPassword: z.string().min(8, 'Password must be at least 8 characters.'),
    /**
     * Re-authentication for a user caller who already has a password: the
     * handler bcrypt-compares this against the stored hash and 403s on a
     * mismatch, so a stolen session cookie cannot be converted into a
     * permanent password credential.
     *
     * Omitted in exactly two cases, both asymmetric on purpose:
     *  - the target has no `password_hash` yet (invite / first-time set /
     *    `mustChangePassword` on a seeded account) — there is nothing to
     *    re-authenticate against;
     *  - the caller is an apiKey (admin / system path) — it has already
     *    proven operator-level trust at the auth boundary and by definition
     *    does not know the user's password.
     */
    currentPassword: z.string().min(1).optional(),
    /**
     * Server-to-server escape hatch, same rule as
     * `ClearMustChangePasswordInputSchema`: an apiKey caller must name the
     * target uid, a user caller must either omit it or pass their own.
     */
    uid: z.string().min(1).optional(),
  })
  .strict();

export const SetPasswordOutputSchema = z.object({
  user: z.object({ uid: z.string() }),
});

export type SetPasswordInput = z.infer<typeof SetPasswordInputSchema>;
export type SetPasswordOutput = z.infer<typeof SetPasswordOutputSchema>;
