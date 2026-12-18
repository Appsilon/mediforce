import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import {
  NamespaceSchema,
  NamespaceMemberSchema,
  parseRow,
  type Namespace,
  type NamespaceMember,
  type NamespaceMembership,
  type NamespaceRepository,
  type NamespaceUpdates,
  type MemberModelSettingsUpdate,
} from '@mediforce/platform-core';
import type { Database } from '../client';
import {
  workspaces,
  workspaceMembers,
  workspaceAutojoinBlocks,
  workspaceJoinLinks,
} from '../schema/workspace';
import { agents } from '../schema/agent-definition';
import { toolCatalogEntries } from '../schema/tool-catalog';
import { userRoles } from '../schema/user-role';
import { skills } from '../schema/skill';
import { resourceShares } from '../schema/resource-share';
import { namespaceSecrets } from '../schema/namespace-secret';
import { workflowSecrets } from '../schema/workflow-secret';
import { oauthProviders } from '../schema/oauth-provider';
import { agentOAuthTokens } from '../schema/agent-oauth-token';
import { personalAccessTokens } from '../schema/personal-access-token';
import { triggers } from '../schema/trigger';
import { workflowDefinitions } from '../schema/workflow-definition';
import { processInstances, stepExecutions } from '../schema/process-instance';
import { humanTasks } from '../schema/human-task';
import { agentRuns } from '../schema/agent-run';
import { evalComparisons, evalRuns, evalTrials } from '../schema/evaluation';
import { webhookSubscriptions } from '../schema/webhook';
import { assistantConversations } from '../schema/assistant-conversation';

/** A workspace is live until `deleted_at` is stamped (issue #1313). */
const isLive = isNull(workspaces.deletedAt);

/** Why work still in flight when its workspace was deleted ended. */
const WORKSPACE_DELETED = 'Workspace deleted';

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/**
 * Postgres-backed NamespaceRepository (ADR-0001).
 *
 * Original Firestore layout: `namespaces/{handle}` + nested
 * `members/{uid}` subcollection. Postgres maps that to two tables:
 * `workspaces` (handle PK) and `workspace_members` (composite PK
 * workspace + uid, with a standalone `uid` index that replaces the
 * Firestore collectionGroup query used for `getUserNamespaces`).
 *
 * Validation matches the Firestore + in-memory backends exactly: parse
 * on every read AND every write (ADR-0001 Implementation pattern 2).
 */
export class PostgresNamespaceRepository implements NamespaceRepository {
  constructor(private readonly db: Database) {}

  async getNamespace(handle: string): Promise<Namespace | null> {
    const rows = await this.db
      .select()
      .from(workspaces)
      .where(and(eq(workspaces.handle, handle), isLive))
      .limit(1);
    const row = rows[0];
    return row ? toNamespace(row) : null;
  }

  async isHandleTaken(handle: string): Promise<boolean> {
    const rows = await this.db
      .select({ handle: workspaces.handle })
      .from(workspaces)
      .where(eq(workspaces.handle, handle))
      .limit(1);
    return rows.length > 0;
  }

  async createNamespace(namespace: Namespace): Promise<void> {
    const parsed = NamespaceSchema.parse(namespace);
    await this.db.insert(workspaces).values({
      handle: parsed.handle,
      type: parsed.type,
      displayName: parsed.displayName,
      avatarUrl: parsed.avatarUrl ?? null,
      icon: parsed.icon ?? null,
      logo: parsed.logo ?? null,
      brandPrimaryColor: parsed.brandPrimaryColor ?? null,
      brandAccentColor: parsed.brandAccentColor ?? null,
      linkedUserId: parsed.linkedUserId ?? null,
      bio: parsed.bio ?? null,
      outputBudget: parsed.outputBudget ?? null,
      reasoningEffort: parsed.reasoningEffort ?? null,
      defaultModel: parsed.defaultModel ?? null,
      createdAt: new Date(parsed.createdAt),
    });
  }

  async createNamespaceWithOwner(input: {
    namespace: Namespace;
    ownerMember: NamespaceMember;
  }): Promise<void> {
    const parsedNs = NamespaceSchema.parse(input.namespace);
    const parsedMember = NamespaceMemberSchema.parse(input.ownerMember);
    // Drizzle's transaction helper rolls back if the callback throws, giving
    // us the same all-or-nothing semantic as the Firestore WriteBatch path.
    await this.db.transaction(async (tx) => {
      await tx.insert(workspaces).values({
        handle: parsedNs.handle,
        type: parsedNs.type,
        displayName: parsedNs.displayName,
        avatarUrl: parsedNs.avatarUrl ?? null,
        icon: parsedNs.icon ?? null,
        logo: parsedNs.logo ?? null,
        brandPrimaryColor: parsedNs.brandPrimaryColor ?? null,
        brandAccentColor: parsedNs.brandAccentColor ?? null,
        linkedUserId: parsedNs.linkedUserId ?? null,
        bio: parsedNs.bio ?? null,
        outputBudget: parsedNs.outputBudget ?? null,
        reasoningEffort: parsedNs.reasoningEffort ?? null,
        defaultModel: parsedNs.defaultModel ?? null,
        createdAt: new Date(parsedNs.createdAt),
      });
      await tx.insert(workspaceMembers).values({
        workspace: parsedNs.handle,
        uid: parsedMember.uid,
        role: parsedMember.role,
        displayName: parsedMember.displayName ?? null,
        avatarUrl: parsedMember.avatarUrl ?? null,
        outputBudget: parsedMember.outputBudget ?? null,
        reasoningEffort: parsedMember.reasoningEffort ?? null,
        defaultModel: parsedMember.defaultModel ?? null,
        joinedAt: new Date(parsedMember.joinedAt),
      });
    });
  }

  async updateNamespace(handle: string, updates: NamespaceUpdates & Partial<Omit<Namespace, 'outputBudget' | 'reasoningEffort' | 'defaultModel'>>): Promise<void> {
    const set: Record<string, unknown> = {};
    if (updates.type !== undefined) set.type = updates.type;
    if (updates.displayName !== undefined) set.displayName = updates.displayName;
    if (updates.avatarUrl !== undefined) set.avatarUrl = updates.avatarUrl;
    if (updates.icon !== undefined) set.icon = updates.icon;
    if (updates.logo !== undefined) set.logo = updates.logo;
    if (updates.brandPrimaryColor !== undefined) set.brandPrimaryColor = updates.brandPrimaryColor;
    if (updates.brandAccentColor !== undefined) set.brandAccentColor = updates.brandAccentColor;
    if (updates.linkedUserId !== undefined) set.linkedUserId = updates.linkedUserId;
    if (updates.bio !== undefined) set.bio = updates.bio;
    if (updates.outputBudget !== undefined) set.outputBudget = updates.outputBudget;
    if (updates.reasoningEffort !== undefined) set.reasoningEffort = updates.reasoningEffort;
    if (updates.defaultModel !== undefined) set.defaultModel = updates.defaultModel;
    if (updates.createdAt !== undefined) set.createdAt = new Date(updates.createdAt);
    if (Object.keys(set).length === 0) return;
    await this.db.update(workspaces).set(set).where(eq(workspaces.handle, handle));
  }

  async getNamespacesByUser(uid: string): Promise<Namespace[]> {
    const personalRows = await this.db
      .select()
      .from(workspaces)
      .where(and(eq(workspaces.linkedUserId, uid), isLive));
    const personal = personalRows.map((r) => toNamespace(r));

    const organizations = await this.getUserNamespaces(uid);

    const seen = new Set(personal.map((n) => n.handle));
    const merged = [...personal];
    for (const ns of organizations) {
      if (!seen.has(ns.handle)) {
        seen.add(ns.handle);
        merged.push(ns);
      }
    }
    return merged;
  }

  async addMember(handle: string, member: NamespaceMember): Promise<void> {
    const parsed = NamespaceMemberSchema.parse(member);
    const values = {
      workspace: handle,
      uid: parsed.uid,
      role: parsed.role,
      displayName: parsed.displayName ?? null,
      avatarUrl: parsed.avatarUrl ?? null,
      joinedAt: new Date(parsed.joinedAt),
    };
    // Adding someone back is the deliberate reversal of having removed them,
    // so it clears the auto-join tombstone in the same transaction — otherwise
    // a re-invited colleague would carry a block row that silently bites the
    // next time they leave.
    await this.db.transaction(async (tx) => {
      await tx
        .insert(workspaceMembers)
        .values(values)
        .onConflictDoUpdate({
          target: [workspaceMembers.workspace, workspaceMembers.uid],
          set: {
            role: values.role,
            displayName: values.displayName,
            avatarUrl: values.avatarUrl,
            joinedAt: values.joinedAt,
          },
        });
      await tx
        .delete(workspaceAutojoinBlocks)
        .where(
          and(
            eq(workspaceAutojoinBlocks.workspace, handle),
            eq(workspaceAutojoinBlocks.uid, parsed.uid),
          ),
        );
    });
  }

  async removeMember(handle: string, uid: string): Promise<void> {
    await this.db
      .delete(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.workspace, handle),
          eq(workspaceMembers.uid, uid),
        ),
      );
  }

  async removeMemberWithOrganizations(handle: string, uid: string): Promise<void> {
    // Postgres membership lives entirely in `workspace_members`; there is no
    // `users/{uid}.organizations` denormalisation to keep in sync (that was a
    // Firestore-only mirror). Deleting the join-table row IS the org removal.
    //
    // The user's process-domain roles in this workspace go with it, in the
    // same transaction (ADR-0019). `user_roles.namespace` cascades on
    // workspace *deletion*, which is a different event — without this, Bob
    // leaves, his `reviewer` grant survives unreachable, and re-adding him six
    // months later silently restores a role nobody granted.
    await this.db.transaction(async (tx) => {
      await tx
        .delete(workspaceMembers)
        .where(
          and(
            eq(workspaceMembers.workspace, handle),
            eq(workspaceMembers.uid, uid),
          ),
        );
      await tx
        .delete(userRoles)
        .where(and(eq(userRoles.namespace, handle), eq(userRoles.uid, uid)));
      // Remember the removal so domain-based auto-join cannot re-add them on
      // their next page load (migration 0043). Same transaction as the delete:
      // a crash between the two would leave them removed but un-tombstoned,
      // which is exactly the silent re-join this prevents. Written regardless
      // of whether the workspace auto-joins anyone — inert if it does not.
      await tx
        .insert(workspaceAutojoinBlocks)
        .values({ workspace: handle, uid })
        .onConflictDoNothing();
    });
  }

  async isAutoJoinBlocked(handle: string, uid: string): Promise<boolean> {
    const rows = await this.db
      .select({ uid: workspaceAutojoinBlocks.uid })
      .from(workspaceAutojoinBlocks)
      .where(
        and(
          eq(workspaceAutojoinBlocks.workspace, handle),
          eq(workspaceAutojoinBlocks.uid, uid),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  async setMemberModelSettings(
    handle: string,
    uid: string,
    settings: MemberModelSettingsUpdate,
  ): Promise<void> {
    const set: { outputBudget?: string | null; reasoningEffort?: string | null; defaultModel?: string | null } = {};
    if (settings.outputBudget !== undefined) set.outputBudget = settings.outputBudget;
    if (settings.reasoningEffort !== undefined) set.reasoningEffort = settings.reasoningEffort;
    if (settings.defaultModel !== undefined) set.defaultModel = settings.defaultModel;
    if (Object.keys(set).length === 0) return;
    await this.db
      .update(workspaceMembers)
      .set(set)
      .where(
        and(
          eq(workspaceMembers.workspace, handle),
          eq(workspaceMembers.uid, uid),
        ),
      );
  }

  async setMemberRole(
    handle: string,
    uid: string,
    role: NamespaceMember['role'],
  ): Promise<void> {
    await this.db
      .update(workspaceMembers)
      .set({ role })
      .where(
        and(
          eq(workspaceMembers.workspace, handle),
          eq(workspaceMembers.uid, uid),
        ),
      );
  }

  /**
   * Soft-delete the workspace (issue #1313): stamp `deleted_at` instead of
   * dropping the row. Every `ON DELETE CASCADE` child therefore survives — the
   * audit trail, runs, step executions and agent logs stay readable to a system
   * actor — and the handle stays taken, so nobody who claims it next inherits
   * that history.
   *
   * What would keep *acting* or *being seen* after the delete goes now, in the
   * same transaction:
   *
   * - Access: members, their process roles and join links.
   * - Schedules: triggers are disabled; workflows, runs and human tasks are
   *   tombstoned so no list shows them (the per-workflow delete's semantics).
   * - Cross-workspace visibility: Skills and resource shares (both directions).
   *   `tool_catalog_entries` has no FK; private agents go, public ones lose the
   *   namespace and stay globally visible, which is what their SET NULL is for.
   *   Workflows go private, already-deleted ones too, so a public one is no
   *   longer readable by any user; only a system actor reads the tombstone.
   * - Stored credentials: workspace and workflow secrets, OAuth providers and
   *   agent OAuth tokens. Personal access tokens restricted to the workspace
   *   are revoked, not deleted, so audit rows naming their id stay resolvable.
   * - Saved assistant conversations are deleted.
   * - In-flight work (the hard delete's cascade used to take it): unfinished
   *   runs fail with `Workspace deleted` (their running step executions and
   *   agent runs too, open human tasks are cancelled), open Eval Runs and
   *   Comparisons are cancelled and their unfinished trials end. Webhook
   *   subscriptions are deleted, and their queued deliveries with them (FK
   *   cascade). The heartbeat sweeps also skip deleted workspaces, for a driver
   *   that writes `running` back after this commits.
   *
   * Left on purpose: `image_catalog`, `cowork_sessions`, `handoffs`,
   * `workflow_access` and `workflow_assistant_instructions` rows. Nothing reads
   * them without a live workspace or a live workflow, and they are history.
   */
  async deleteNamespaceCascade(handle: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const now = new Date();
      await tx.delete(toolCatalogEntries).where(eq(toolCatalogEntries.workspace, handle));
      await tx
        .delete(agents)
        .where(and(eq(agents.namespace, handle), eq(agents.visibility, 'private')));
      await tx
        .update(agents)
        .set({ namespace: null })
        .where(eq(agents.namespace, handle));
      await tx.delete(skills).where(eq(skills.workspace, handle));
      await tx
        .delete(resourceShares)
        .where(or(eq(resourceShares.ownerWorkspace, handle), eq(resourceShares.targetWorkspace, handle)));
      await tx.delete(namespaceSecrets).where(eq(namespaceSecrets.workspace, handle));
      await tx.delete(workflowSecrets).where(eq(workflowSecrets.workspace, handle));
      await tx.delete(agentOAuthTokens).where(eq(agentOAuthTokens.workspace, handle));
      await tx.delete(oauthProviders).where(eq(oauthProviders.workspace, handle));
      await tx.delete(assistantConversations).where(eq(assistantConversations.workspace, handle));
      await tx
        .update(personalAccessTokens)
        .set({ revokedAt: now })
        .where(and(eq(personalAccessTokens.namespace, handle), isNull(personalAccessTokens.revokedAt)));
      await tx.update(triggers).set({ enabled: false, updatedAt: now }).where(eq(triggers.namespace, handle));
      await tx
        .update(workflowDefinitions)
        .set({ visibility: 'private' })
        .where(eq(workflowDefinitions.workspace, handle));
      await tx
        .update(workflowDefinitions)
        .set({ deletedAt: now })
        .where(and(eq(workflowDefinitions.workspace, handle), isNull(workflowDefinitions.deletedAt)));
      await this.endInFlightWork(tx, handle, now);
      await tx
        .update(processInstances)
        .set({ deletedAt: now })
        .where(and(eq(processInstances.workspace, handle), isNull(processInstances.deletedAt)));
      await tx
        .update(humanTasks)
        .set({ deletedAt: now })
        .where(and(eq(humanTasks.workspace, handle), isNull(humanTasks.deletedAt)));
      await tx.delete(workspaceJoinLinks).where(eq(workspaceJoinLinks.workspace, handle));
      await tx.delete(userRoles).where(eq(userRoles.namespace, handle));
      await tx
        .delete(workspaceMembers)
        .where(eq(workspaceMembers.workspace, handle));
      await tx.update(workspaces).set({ deletedAt: now }).where(eq(workspaces.handle, handle));
    });
  }

  private async endInFlightWork(tx: Transaction, handle: string, now: Date): Promise<void> {
    const unfinishedRuns = await tx
      .update(processInstances)
      .set({ status: 'failed', error: WORKSPACE_DELETED, updatedAt: now })
      .where(and(eq(processInstances.workspace, handle), inArray(processInstances.status, ['created', 'running', 'paused'])))
      .returning({ id: processInstances.id });
    const runIds = unfinishedRuns.map((run) => run.id);
    if (runIds.length > 0) {
      await tx
        .update(stepExecutions)
        .set({ status: 'failed', error: WORKSPACE_DELETED, completedAt: now })
        .where(and(inArray(stepExecutions.processInstanceId, runIds), eq(stepExecutions.status, 'running')));
      await tx
        .update(agentRuns)
        .set({ status: 'error', fallbackReason: WORKSPACE_DELETED, completedAt: now })
        .where(and(inArray(agentRuns.processInstanceId, runIds), eq(agentRuns.status, 'running')));
    }
    await tx
      .update(humanTasks)
      .set({ status: 'cancelled' })
      .where(and(eq(humanTasks.workspace, handle), inArray(humanTasks.status, ['pending', 'claimed'])));

    await tx
      .update(evalRuns)
      .set({ status: 'cancelled', completedAt: now })
      .where(and(eq(evalRuns.workspace, handle), inArray(evalRuns.status, ['prepared', 'running'])));
    // Every Eval Run of the workspace, not only the ones just cancelled: an
    // already cancelled or budget_exceeded run can still have a trial running,
    // and the heartbeat no longer drives a deleted workspace's runs.
    const workspaceEvalRunIds = tx
      .select({ id: evalRuns.id })
      .from(evalRuns)
      .where(eq(evalRuns.workspace, handle));
    await tx
      .update(evalTrials)
      .set({ status: 'skipped', error: WORKSPACE_DELETED, completedAt: now })
      .where(and(inArray(evalTrials.evalRunId, workspaceEvalRunIds), eq(evalTrials.status, 'pending')));
    await tx
      .update(evalTrials)
      .set({ status: 'failed', error: WORKSPACE_DELETED, completedAt: now })
      .where(and(inArray(evalTrials.evalRunId, workspaceEvalRunIds), inArray(evalTrials.status, ['running', 'scoring'])));
    await tx
      .update(evalComparisons)
      .set({ status: 'cancelled', completedAt: now })
      .where(and(eq(evalComparisons.workspace, handle), inArray(evalComparisons.status, ['prepared', 'running'])));

    await tx.delete(webhookSubscriptions).where(eq(webhookSubscriptions.namespace, handle));
  }

  async getMember(handle: string, uid: string): Promise<NamespaceMember | null> {
    const rows = await this.db
      .select()
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.workspace, handle),
          eq(workspaceMembers.uid, uid),
        ),
      )
      .limit(1);
    const row = rows[0];
    return row ? toMember(row) : null;
  }

  async getMembers(handle: string): Promise<NamespaceMember[]> {
    const rows = await this.db
      .select()
      .from(workspaceMembers)
      .where(eq(workspaceMembers.workspace, handle));
    return rows.map((r) => toMember(r));
  }

  async getUserNamespaces(uid: string): Promise<Namespace[]> {
    const memberRows = await this.db
      .select({ workspace: workspaceMembers.workspace })
      .from(workspaceMembers)
      .where(eq(workspaceMembers.uid, uid));
    const handles = memberRows.map((r) => r.workspace);
    if (handles.length === 0) return [];
    const rows = await this.db
      .select()
      .from(workspaces)
      .where(and(inArray(workspaces.handle, handles), isLive));
    return rows.map((r) => toNamespace(r));
  }

  async getMembershipsForUser(uid: string): Promise<readonly NamespaceMembership[]> {
    // Explicit org memberships from workspace_members.
    const orgRows = await this.db
      .select({ handle: workspaceMembers.workspace, role: workspaceMembers.role })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaces.handle, workspaceMembers.workspace))
      .where(and(eq(workspaceMembers.uid, uid), isLive));
    // Implicit personal-workspace owner via workspaces.linkedUserId.
    const personalRows = await this.db
      .select({ handle: workspaces.handle })
      .from(workspaces)
      .where(and(eq(workspaces.linkedUserId, uid), isLive));

    const out: NamespaceMembership[] = personalRows.map((r) => ({
      handle: r.handle,
      role: 'owner' as const,
    }));
    const seen = new Set(out.map((m) => m.handle));
    for (const row of orgRows) {
      if (!seen.has(row.handle)) {
        seen.add(row.handle);
        out.push({ handle: row.handle, role: row.role as 'owner' | 'admin' | 'member' });
      }
    }
    return out;
  }
}

function toNamespace(row: typeof workspaces.$inferSelect): Namespace {
  return parseRow(NamespaceSchema, {
    handle: row.handle,
    type: row.type,
    displayName: row.displayName,
    createdAt: row.createdAt.toISOString(),
    avatarUrl: row.avatarUrl ?? undefined,
    icon: row.icon ?? undefined,
    logo: row.logo ?? undefined,
    brandPrimaryColor: row.brandPrimaryColor ?? undefined,
    brandAccentColor: row.brandAccentColor ?? undefined,
    linkedUserId: row.linkedUserId ?? undefined,
    bio: row.bio ?? undefined,
    outputBudget: row.outputBudget ?? undefined,
    reasoningEffort: row.reasoningEffort ?? undefined,
    defaultModel: row.defaultModel ?? undefined,
  });
}

function toMember(row: typeof workspaceMembers.$inferSelect): NamespaceMember {
  return parseRow(NamespaceMemberSchema, {
    uid: row.uid,
    role: row.role,
    joinedAt: row.joinedAt.toISOString(),
    displayName: row.displayName ?? undefined,
    avatarUrl: row.avatarUrl ?? undefined,
    outputBudget: row.outputBudget ?? undefined,
    reasoningEffort: row.reasoningEffort ?? undefined,
    defaultModel: row.defaultModel ?? undefined,
  });
}
