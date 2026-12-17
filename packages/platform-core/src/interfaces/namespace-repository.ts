import type { MemberModelSettingsUpdate, Namespace, NamespaceMember, NamespaceMembership, OutputBudget, ReasoningEffort } from '../schemas/index';

/**
 * Patch shape for `updateNamespace`. `undefined` means "leave unchanged";
 * any provided string overwrites the field (empty string is the cleared
 * state for `bio`).
 */
export interface NamespaceUpdates {
  readonly displayName?: string;
  readonly icon?: string;
  readonly logo?: string;
  readonly brandPrimaryColor?: string;
  readonly brandAccentColor?: string;
  readonly bio?: string;
  readonly avatarUrl?: string;
  /** `null` clears it back to the default. */
  readonly outputBudget?: OutputBudget | null;
  /** `null` clears it back to the model's own effort. */
  readonly reasoningEffort?: ReasoningEffort | null;
  /** `null` clears it back to the platform default. */
  readonly defaultModel?: string | null;
}

export interface NamespaceRepository {
  /** The live workspace, or `null` when it never existed or was deleted. */
  getNamespace(handle: string): Promise<Namespace | null>;
  /**
   * Whether `handle` was ever issued, deleted workspaces included. A deleted
   * workspace keeps its audit trail, so its handle is never re-issued — every
   * create path checks this, not `getNamespace`.
   */
  isHandleTaken(handle: string): Promise<boolean>;
  createNamespace(namespace: Namespace): Promise<void>;
  /**
   * Atomic create: writes the namespace doc, its `ownerMember` member doc,
   * and the denormalised `users/{uid}.organizations` entry in one
   * transaction (Firestore: `WriteBatch`; Postgres: SQL transaction). All-or-
   * nothing — if any leg fails the others must not land. Used by
   * `POST /api/namespaces` so a half-created workspace cannot leak into the
   * UI between the namespace doc and its owner member.
   */
  createNamespaceWithOwner(input: {
    namespace: Namespace;
    ownerMember: NamespaceMember;
  }): Promise<void>;
  /**
   * Patch namespace fields. Undefined values are ignored — only
   * explicitly-provided keys are touched. Empty string for `bio` is the
   * cleared state (stored as `""`, not deleted).
   */
  updateNamespace(handle: string, updates: NamespaceUpdates): Promise<void>;
  getNamespacesByUser(uid: string): Promise<Namespace[]>;
  addMember(handle: string, member: NamespaceMember): Promise<void>;
  /**
   * @deprecated No production caller as of PR4.5 — use
   * `removeMemberWithOrganizations` for the DELETE member / POST leave handlers
   * (it also keeps `users/{uid}.organizations` in sync). Full delete in PR-final.
   */
  removeMember(handle: string, uid: string): Promise<void>;
  /**
   * Atomic remove: deletes the member subcollection doc AND arrayRemoves the
   * handle from `users/{uid}.organizations` in one transaction. Mirrors
   * `createNamespaceWithOwner`'s atomic shape. Used by the DELETE member +
   * POST leave handlers so a half-removed member cannot strand in
   * `users/{uid}.organizations` after the member doc is gone.
   */
  removeMemberWithOrganizations(handle: string, uid: string): Promise<void>;
  /**
   * Update a member's role in-place. No-op if no member doc exists for `uid`.
   * Used by PATCH /api/namespaces/:handle/members/:uid.
   */
  setMemberRole(handle: string, uid: string, role: NamespaceMember['role']): Promise<void>;
  /** The member's own model settings in `handle`. No-op without a member row. */
  setMemberModelSettings(handle: string, uid: string, settings: MemberModelSettingsUpdate): Promise<void>;
  /**
   * Whether `uid` was previously removed from `handle`, which bars them from
   * being re-added by domain-based auto-join (`AUTO_JOIN_WORKSPACES`).
   *
   * The tombstone is written by `removeMemberWithOrganizations` and cleared by
   * `addMember` / the invite path, each in the same transaction as the
   * membership write — so `leave` means leave, an admin's removal sticks, and
   * an explicit re-invite still works. Nothing else consults it: this is not a
   * membership check.
   */
  isAutoJoinBlocked(handle: string, uid: string): Promise<boolean>;
  /**
   * Tombstone (ADR-0035): removes every membership, ends the workspace's
   * in-flight runs and Eval Runs and tombstones the workspace, so it drops out
   * of every read above while its audit trail and run history stay, and
   * `isHandleTaken` keeps answering `true`. Used by
   * DELETE /api/namespaces/:handle (owner-only).
   */
  deleteNamespaceCascade(handle: string): Promise<void>;
  getMember(handle: string, uid: string): Promise<NamespaceMember | null>;
  getMembers(handle: string): Promise<NamespaceMember[]>;
  getUserNamespaces(uid: string): Promise<Namespace[]>;

  /**
   * Return every namespace the user is a member of, with their role.
   *
   * Covers both:
   *   - org namespaces (member subcollection: explicit `role`).
   *   - personal namespace (`linkedUserId == uid`: implicit `owner`).
   *
   * Used by the route layer to build `CallerIdentity.namespaceRoles` so
   * handler-side gates (`assertCallerIsNamespaceAdmin`) can authorize without
   * an extra Firestore hit per request.
   */
  getMembershipsForUser(uid: string): Promise<readonly NamespaceMembership[]>;
}
