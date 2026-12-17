import { isUsableDefaultModel, type NamespaceUpdates } from '@mediforce/platform-core';
import {
  assertCallerIsNamespaceAdmin,
  assertCallerIsNamespaceOwner,
} from '../../auth';
import { emitAudit } from '../../audit-helpers';
import { ForbiddenError, NotFoundError, PreconditionFailedError, ValidationError } from '../../errors';
import type { CallerScope } from '../../repositories/index';
import { resolvePersonalNamespace } from '../_helpers';
import { hasHolders, heldSkillConflict } from '../skills/_helpers';
import { deleteWorkflow } from '../workflows/delete-workflow';
import type {
  DeleteNamespaceInput,
  DeleteNamespaceOutput,
  LeaveNamespaceInput,
  LeaveNamespaceOutput,
  RemoveNamespaceMemberInput,
  RemoveNamespaceMemberOutput,
  ResetNamespaceInput,
  ResetNamespaceOutput,
  UpdateNamespaceInput,
  UpdateNamespaceMemberRoleInput,
  UpdateNamespaceMemberRoleOutput,
  UpdateNamespaceOutput,
  SetMyModelSettingsInput,
  SetMyModelSettingsOutput,
} from '../../contract/namespaces';

const BRANDING_FIELDS = ['icon', 'logo', 'brandPrimaryColor', 'brandAccentColor'] as const;

/**
 * Edit workspace `displayName`, `bio`, `icon`, `logo`, brand colors, and the
 * model settings: `outputBudget` and `reasoningEffort` (`'default'` clears
 * each) and `defaultModel` (`null` clears it), all allowed on a personal
 * workspace too.
 * Owner/admin only. Two-state semantics: undefined leaves the field untouched,
 * any string overwrites it (empty string is the cleared state for `bio`, `logo`,
 * and the brand colors — cleared branding falls back to the icon + default
 * palette). Branding is organization-only: a personal namespace renders the
 * linked user's avatar, so icon/logo/colors have nowhere to show.
 */
export async function updateNamespace(
  input: UpdateNamespaceInput,
  scope: CallerScope,
): Promise<UpdateNamespaceOutput> {
  assertCallerIsNamespaceAdmin(scope.caller, input.handle);

  const existing = await scope.workspaces.getNamespace(input.handle);
  if (existing === null) throw new NotFoundError(`Namespace "${input.handle}" not found`);

  if (existing.type === 'personal') {
    const attempted = BRANDING_FIELDS.filter((field) => input[field] !== undefined);
    if (attempted.length > 0) {
      throw new PreconditionFailedError(
        `Branding (${attempted.join(', ')}) can only be set on an organization workspace.`,
        { handle: input.handle, type: existing.type, fields: attempted },
      );
    }
  }

  if (input.defaultModel !== undefined && input.defaultModel !== null) {
    await assertUsableDefaultModel(scope, input.defaultModel);
  }

  const updates: NamespaceUpdates = {
    ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
    ...(input.icon !== undefined ? { icon: input.icon } : {}),
    ...(input.logo !== undefined ? { logo: input.logo } : {}),
    ...(input.brandPrimaryColor !== undefined ? { brandPrimaryColor: input.brandPrimaryColor } : {}),
    ...(input.brandAccentColor !== undefined ? { brandAccentColor: input.brandAccentColor } : {}),
    ...(input.bio !== undefined ? { bio: input.bio } : {}),
    ...(input.outputBudget !== undefined
      ? { outputBudget: input.outputBudget === 'default' ? null : input.outputBudget }
      : {}),
    ...(input.reasoningEffort !== undefined
      ? { reasoningEffort: input.reasoningEffort === 'default' ? null : input.reasoningEffort }
      : {}),
    ...(input.defaultModel !== undefined ? { defaultModel: input.defaultModel } : {}),
  };

  await scope.workspaces.updateNamespace(input.handle, updates);

  const namespace = await scope.workspaces.getNamespace(input.handle);
  if (namespace === null) throw new NotFoundError(`Namespace "${input.handle}" not found`);

  // The logo is a multi-KB base64 data URL; record only whether it was set or
  // cleared so the audit snapshot stays small.
  const { logo, ...auditableUpdates } = updates;
  const logoSnapshot = logo === undefined ? {} : { logo: logo === '' ? 'cleared' : 'updated' };

  await emitAudit(scope.system.audit, scope.caller, {
    action: 'namespace.updated',
    description: `Namespace '${input.handle}' updated`,
    inputSnapshot: { handle: input.handle, ...auditableUpdates, ...logoSnapshot },
    outputSnapshot: { handle: namespace.handle, displayName: namespace.displayName },
    basis: 'Owner/admin edited workspace via API',
    entityType: 'namespace',
    entityId: input.handle,
    namespace: input.handle,
  });

  return { namespace };
}

/**
 * Owner-only soft delete via `NamespaceRepository.deleteNamespaceCascade`: the
 * workspace disappears for its members and its in-flight work stops, while its
 * audit trail and run history stay readable to a system actor, and its handle
 * is never re-issued (ADR-0035).
 *
 * Personal namespaces are rejected: `getMe` lazily re-bootstraps one for every
 * user without a personal namespace, so the cascade would destroy the contents
 * and hand back a fresh empty workspace on the next request — a reset wearing
 * a delete label (issue #1044). `resetNamespace` is the honest action.
 */
export async function deleteNamespace(
  input: DeleteNamespaceInput,
  scope: CallerScope,
): Promise<DeleteNamespaceOutput> {
  assertCallerIsNamespaceOwner(scope.caller, input.handle);

  const existing = await scope.workspaces.getNamespace(input.handle);
  if (existing === null) throw new NotFoundError(`Namespace "${input.handle}" not found`);

  if (existing.type === 'personal') {
    throw new PreconditionFailedError(
      'A personal workspace cannot be deleted — every user needs one, so it would be recreated empty on the next sign-in. Reset it instead to remove its workflows.',
      { handle: input.handle, type: existing.type },
    );
  }

  // The cascade drops the workspace's Skills, and an Agent's skill refs are
  // unconstrained JSON, so it would leave dangling references — the same
  // refusal as deleting a held Skill (ADR-0025 decision 7). Private agents of
  // this workspace die in the cascade, so only the survivors count.
  const holders = await scope.agentDefinitions.holdersOfSkill(input.handle);
  const surviving = {
    visible: holders.visible.filter((agent) => agent.visibility === 'public' || agent.namespace !== input.handle),
    hiddenCount: holders.hiddenCount,
  };
  if (hasHolders(surviving)) {
    throw heldSkillConflict(`Namespace '${input.handle}' cannot be deleted while agents hold its skills`, surviving);
  }

  // The deletion is filed in the deleted workspace's own trail, which the soft
  // delete keeps and a system actor can still read. A user owner can no longer
  // read that trail, so a copy also goes to their personal namespace. apiKey
  // callers (CLI) have no personal namespace: the workspace's trail only.
  const auditNamespaces = [input.handle];
  if (scope.caller.kind === 'user') {
    const personal = await resolvePersonalNamespace(scope, scope.caller.uid);
    if (personal !== null && personal !== input.handle) auditNamespaces.push(personal);
  }

  for (const auditNamespace of auditNamespaces) {
    const isOwnerCopy = auditNamespace !== input.handle;
    await emitAudit(scope.system.audit, scope.caller, {
      action: 'namespace.deleted',
      description: `Namespace '${input.handle}' deleted`,
      inputSnapshot: { handle: input.handle },
      outputSnapshot: { handle: input.handle },
      basis: isOwnerCopy
        ? 'Owner deleted workspace via API (copy for the owner)'
        : 'Owner deleted workspace via API',
      entityType: 'namespace',
      entityId: input.handle,
      namespace: auditNamespace,
    });
  }

  await scope.workspaces.deleteNamespaceCascade(input.handle);

  return { handle: input.handle };
}

/**
 * Owner-only content wipe: every workflow in the workspace is deleted with the
 * same cascade the per-workflow delete uses (triggers, runs, human tasks), the
 * workspace itself and its members survive. This is what "Delete workspace"
 * used to do to a personal workspace by accident (issue #1044) — here it is
 * named for what it does, and the per-workflow audit trail is preserved.
 *
 * Not transactional: it reuses `deleteWorkflow` per workflow, including its
 * `expectedRunCount` race guard, so a run started mid-reset surfaces the same
 * 409 and leaves the earlier workflows deleted. Re-running finishes the job —
 * a reset is idempotent by construction.
 */
export async function resetNamespace(
  input: ResetNamespaceInput,
  scope: CallerScope,
): Promise<ResetNamespaceOutput> {
  assertCallerIsNamespaceOwner(scope.caller, input.handle);

  const existing = await scope.workspaces.getNamespace(input.handle);
  if (existing === null) throw new NotFoundError(`Namespace "${input.handle}" not found`);

  const groups = await scope.workflowDefinitions.listGroups(true);
  const inNamespace = groups.filter((group) => group.namespace === input.handle);

  let deletedRuns = 0;
  for (const group of inNamespace) {
    const runCount = await scope.workflowDefinitions.countInstancesByName(
      input.handle,
      group.name,
    );
    const result = await deleteWorkflow(
      { name: group.name, namespace: input.handle, expectedRunCount: runCount },
      scope,
    );
    deletedRuns += result.deletedRuns;
  }

  await emitAudit(scope.system.audit, scope.caller, {
    action: 'namespace.reset',
    description: `Namespace '${input.handle}' reset — ${inNamespace.length} workflow(s) and ${deletedRuns} run(s) deleted`,
    inputSnapshot: { handle: input.handle },
    outputSnapshot: { handle: input.handle, deletedWorkflows: inNamespace.length, deletedRuns },
    basis: 'Owner reset workspace via API',
    entityType: 'namespace',
    entityId: input.handle,
    namespace: input.handle,
  });

  return { handle: input.handle, deletedWorkflows: inNamespace.length, deletedRuns };
}

/**
 * Caller removes self from a workspace. Owner is blocked — no
 * ownership-transfer flow yet; delete the workspace instead. The owner
 * guard also catches personal namespaces (linked user is always owner).
 */
export async function leaveNamespace(
  input: LeaveNamespaceInput,
  scope: CallerScope,
): Promise<LeaveNamespaceOutput> {
  if (scope.caller.kind !== 'user') {
    throw new ForbiddenError(
      'POST /api/namespaces/:handle/leave requires an authenticated user (no "self" for apiKey callers)',
    );
  }
  const uid = scope.caller.uid;

  const namespace = await scope.workspaces.getNamespace(input.handle);
  if (namespace === null) throw new NotFoundError(`Namespace "${input.handle}" not found`);

  // `caller.namespaces` first: a token restricted to another workspace must not
  // reach this one through the uid's own membership (ADR-0032 §2).
  const member = scope.caller.namespaces.has(input.handle)
    ? await scope.workspaces.getMember(input.handle, uid)
    : null;
  if (member === null) {
    // Anti-enum 404: do not leak "namespace exists, you are not a member".
    throw new NotFoundError(`Namespace "${input.handle}" not found`);
  }

  if (member.role === 'owner') {
    throw new PreconditionFailedError(
      'Workspace owner cannot leave their own workspace. Delete the workspace instead, or have ownership transferred first.',
      { handle: input.handle, role: 'owner' },
    );
  }

  await scope.workspaces.removeMemberWithOrganizations(input.handle, uid);

  await emitAudit(scope.system.audit, scope.caller, {
    action: 'namespace.member_left',
    description: `User '${uid}' left namespace '${input.handle}'`,
    inputSnapshot: { handle: input.handle, uid },
    outputSnapshot: { handle: input.handle, uid, removedRole: member.role },
    basis: 'User left workspace via API',
    entityType: 'namespace',
    entityId: input.handle,
    namespace: input.handle,
  });

  return { handle: input.handle };
}

/**
 * Owner/admin removes a member. Removing the workspace owner is blocked —
 * delete the workspace or transfer ownership first.
 */
export async function removeNamespaceMember(
  input: RemoveNamespaceMemberInput,
  scope: CallerScope,
): Promise<RemoveNamespaceMemberOutput> {
  assertCallerIsNamespaceAdmin(scope.caller, input.handle);

  const namespace = await scope.workspaces.getNamespace(input.handle);
  if (namespace === null) throw new NotFoundError(`Namespace "${input.handle}" not found`);

  const member = await scope.workspaces.getMember(input.handle, input.uid);
  if (member === null) {
    throw new NotFoundError(`Member '${input.uid}' not in namespace '${input.handle}'`);
  }
  if (member.role === 'owner') {
    throw new PreconditionFailedError(
      'Cannot remove the workspace owner. Delete the workspace or transfer ownership first.',
      { handle: input.handle, uid: input.uid, role: 'owner' },
    );
  }

  await scope.workspaces.removeMemberWithOrganizations(input.handle, input.uid);

  await emitAudit(scope.system.audit, scope.caller, {
    action: 'namespace.member_removed',
    description: `Removed user '${input.uid}' from namespace '${input.handle}'`,
    inputSnapshot: { handle: input.handle, uid: input.uid },
    outputSnapshot: { handle: input.handle, uid: input.uid, removedRole: member.role },
    basis: 'Owner/admin removed member via API',
    entityType: 'namespace',
    entityId: input.handle,
    namespace: input.handle,
  });

  return { handle: input.handle, uid: input.uid };
}

/**
 * Owner flips a member between `admin` and `member`. Changing the owner's
 * own role is rejected — no transfer-ownership flow yet.
 */
export async function updateNamespaceMemberRole(
  input: UpdateNamespaceMemberRoleInput,
  scope: CallerScope,
): Promise<UpdateNamespaceMemberRoleOutput> {
  assertCallerIsNamespaceOwner(scope.caller, input.handle);

  const namespace = await scope.workspaces.getNamespace(input.handle);
  if (namespace === null) throw new NotFoundError(`Namespace "${input.handle}" not found`);

  const member = await scope.workspaces.getMember(input.handle, input.uid);
  if (member === null) {
    throw new NotFoundError(`Member '${input.uid}' not in namespace '${input.handle}'`);
  }
  if (member.role === 'owner') {
    throw new PreconditionFailedError(
      'Cannot change the workspace owner’s role through this endpoint.',
      { handle: input.handle, uid: input.uid, role: 'owner' },
    );
  }

  await scope.workspaces.setMemberRole(input.handle, input.uid, input.role);

  const updated = await scope.workspaces.getMember(input.handle, input.uid);
  if (updated === null) {
    throw new NotFoundError(`Member '${input.uid}' not in namespace '${input.handle}'`);
  }

  await emitAudit(scope.system.audit, scope.caller, {
    action: 'namespace.member_role_changed',
    description: `Member '${input.uid}' role: '${member.role}' → '${input.role}' in '${input.handle}'`,
    inputSnapshot: { handle: input.handle, uid: input.uid, role: input.role },
    outputSnapshot: { handle: input.handle, uid: input.uid, previousRole: member.role, role: updated.role },
    basis: 'Owner changed member role via API',
    entityType: 'namespace',
    entityId: input.handle,
    namespace: input.handle,
  });

  return { member: updated };
}

/**
 * A default model must be one the registry lists, has not retired, and can call
 * tools: cowork chat and both assistants always send tools.
 */
async function assertUsableDefaultModel(scope: CallerScope, modelId: string): Promise<void> {
  const entry = await scope.models.getById(modelId);
  if (isUsableDefaultModel(entry) === false) {
    throw new ValidationError(
      `Model "${modelId}" is not a live, tool-capable model in the registry; the assistants and cowork chat need tools`,
      { defaultModel: modelId },
    );
  }
}

/**
 * The caller's own model settings in a workspace they belong to, organization
 * or shared personal one alike.
 */
export async function setMyModelSettings(
  input: SetMyModelSettingsInput,
  scope: CallerScope,
): Promise<SetMyModelSettingsOutput> {
  if (scope.caller.kind !== 'user') {
    throw new ForbiddenError(
      'PUT /api/namespaces/:handle/model-settings requires an authenticated user (no "self" for apiKey callers)',
    );
  }
  const uid = scope.caller.uid;

  const namespace = await scope.workspaces.getNamespace(input.handle);
  if (namespace === null) throw new NotFoundError(`Namespace "${input.handle}" not found`);

  // `caller.namespaces` first: a token restricted to another workspace must not
  // reach this one through the uid's own membership (ADR-0032 §2).
  const member = scope.caller.namespaces.has(input.handle)
    ? await scope.workspaces.getMember(input.handle, uid)
    : null;
  if (member === null) {
    // Anti-enum 404: do not leak "namespace exists, you are not a member".
    throw new NotFoundError(`Namespace "${input.handle}" not found`);
  }

  if (input.defaultModel !== undefined && input.defaultModel !== null) {
    await assertUsableDefaultModel(scope, input.defaultModel);
  }

  const settings = {
    ...(input.outputBudget !== undefined ? { outputBudget: input.outputBudget } : {}),
    ...(input.reasoningEffort !== undefined ? { reasoningEffort: input.reasoningEffort } : {}),
    ...(input.defaultModel !== undefined ? { defaultModel: input.defaultModel } : {}),
  };
  await scope.workspaces.setMemberModelSettings(input.handle, uid, settings);

  const updated = await scope.workspaces.getMember(input.handle, uid);
  if (updated === null) throw new NotFoundError(`Namespace "${input.handle}" not found`);

  await emitAudit(scope.system.audit, scope.caller, {
    action: 'namespace.member_model_settings_changed',
    description: `Member '${uid}' model settings changed in '${input.handle}'`,
    inputSnapshot: { handle: input.handle, ...settings },
    outputSnapshot: {
      handle: input.handle,
      uid,
      previous: {
        outputBudget: member.outputBudget ?? null,
        reasoningEffort: member.reasoningEffort ?? null,
        defaultModel: member.defaultModel ?? null,
      },
      outputBudget: updated.outputBudget ?? null,
      reasoningEffort: updated.reasoningEffort ?? null,
      defaultModel: updated.defaultModel ?? null,
    },
    basis: 'Member set their own model settings via API',
    entityType: 'namespace',
    entityId: input.handle,
    namespace: input.handle,
  });

  return { member: updated };
}
