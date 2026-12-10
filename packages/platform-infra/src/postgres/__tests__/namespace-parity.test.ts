import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { randomBytes } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  Namespace,
  NamespaceMember,
  NamespaceRepository,
} from '@mediforce/platform-core';
import { InMemoryNamespaceRepository } from '@mediforce/platform-core/testing';
import { PostgresNamespaceRepository } from '../repositories/namespace-repository';
import { PostgresProcessInstanceRepository } from '../repositories/process-instance-repository';
import { PostgresEvaluationRepository } from '../repositories/evaluation-repository';
import * as schema from '../schema/index';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = resolve(__dirname, '..', 'migrations');

const DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const skipPg = !DATABASE_URL;

function nsBase(overrides: Partial<Namespace> = {}): Namespace {
  return {
    handle: 'appsilon',
    type: 'organization',
    displayName: 'Appsilon',
    createdAt: '2026-05-27T12:00:00.000Z',
    ...overrides,
  };
}

function memberBase(overrides: Partial<NamespaceMember> = {}): NamespaceMember {
  return {
    uid: 'user-1',
    role: 'member',
    joinedAt: '2026-05-27T12:00:00.000Z',
    ...overrides,
  };
}

/**
 * Shared contract for NamespaceRepository (ADR-0001 L2 parity).
 * Both the in-memory double and Postgres backend MUST satisfy it.
 */
function contract(name: string, factory: () => Promise<NamespaceRepository>) {
  describe(`${name} — NamespaceRepository contract`, () => {
    let repo: NamespaceRepository;

    beforeEach(async () => {
      repo = await factory();
    });

    it('returns null for getNamespace when absent', async () => {
      expect(await repo.getNamespace('missing')).toBeNull();
    });

    it('createNamespace + getNamespace round-trips minimum fields', async () => {
      await repo.createNamespace(nsBase());
      expect(await repo.getNamespace('appsilon')).toEqual(nsBase());
    });

    it('createNamespace + getNamespace round-trips all optional fields', async () => {
      const full = nsBase({
        handle: 'fullns',
        type: 'personal',
        displayName: 'Full NS',
        avatarUrl: 'https://example.com/a.png',
        icon: 'rocket',
        logo: 'data:image/png;base64,iVBORw0KGgo=',
        brandPrimaryColor: '#0d9488',
        brandAccentColor: '#f59e0b',
        linkedUserId: 'user-99',
        bio: 'A whole namespace.',
      });
      await repo.createNamespace(full);
      expect(await repo.getNamespace('fullns')).toEqual(full);
    });

    it('updateNamespace patches a subset of fields and preserves the rest', async () => {
      const original = nsBase({
        displayName: 'Original',
        bio: 'Keep me',
        icon: 'keep-icon',
      });
      await repo.createNamespace(original);
      await repo.updateNamespace('appsilon', { displayName: 'Updated' });
      const got = await repo.getNamespace('appsilon');
      expect(got).toEqual({ ...original, displayName: 'Updated' });
    });

    it('addMember + getMember round-trips with optional fields', async () => {
      await repo.createNamespace(nsBase());
      const member = memberBase({
        uid: 'user-1',
        role: 'admin',
        displayName: 'Alice',
        avatarUrl: 'https://example.com/alice.png',
      });
      await repo.addMember('appsilon', member);
      expect(await repo.getMember('appsilon', 'user-1')).toEqual(member);
    });

    it('addMember of existing uid overwrites the role', async () => {
      await repo.createNamespace(nsBase());
      await repo.addMember('appsilon', memberBase({ uid: 'user-1', role: 'member' }));
      await repo.addMember('appsilon', memberBase({ uid: 'user-1', role: 'owner' }));
      const got = await repo.getMember('appsilon', 'user-1');
      expect(got?.role).toBe('owner');
    });

    it('removeMember deletes, no-op when missing', async () => {
      await repo.createNamespace(nsBase());
      await repo.addMember('appsilon', memberBase({ uid: 'user-1' }));
      await repo.removeMember('appsilon', 'user-1');
      expect(await repo.getMember('appsilon', 'user-1')).toBeNull();
      await expect(repo.removeMember('appsilon', 'user-1')).resolves.toBeUndefined();
    });

    it('removeMemberWithOrganizations deletes the member row', async () => {
      await repo.createNamespace(nsBase());
      await repo.addMember('appsilon', memberBase({ uid: 'user-1' }));
      await repo.removeMemberWithOrganizations('appsilon', 'user-1');
      expect(await repo.getMember('appsilon', 'user-1')).toBeNull();
      await expect(
        repo.removeMemberWithOrganizations('appsilon', 'user-1'),
      ).resolves.toBeUndefined();
    });

    it('isAutoJoinBlocked is false for someone who was never removed', async () => {
      await repo.createNamespace(nsBase());
      await repo.addMember('appsilon', memberBase({ uid: 'user-1' }));
      expect(await repo.isAutoJoinBlocked('appsilon', 'user-1')).toBe(false);
    });

    it('removeMemberWithOrganizations tombstones the uid against auto-join', async () => {
      await repo.createNamespace(nsBase());
      await repo.addMember('appsilon', memberBase({ uid: 'user-1' }));
      await repo.removeMemberWithOrganizations('appsilon', 'user-1');
      expect(await repo.isAutoJoinBlocked('appsilon', 'user-1')).toBe(true);
    });

    it('the tombstone is per workspace and per uid', async () => {
      await repo.createNamespace(nsBase());
      await repo.createNamespace(nsBase({ handle: 'other' }));
      await repo.addMember('appsilon', memberBase({ uid: 'user-1' }));
      await repo.addMember('other', memberBase({ uid: 'user-1' }));
      await repo.addMember('appsilon', memberBase({ uid: 'user-2' }));
      await repo.removeMemberWithOrganizations('appsilon', 'user-1');

      expect(await repo.isAutoJoinBlocked('appsilon', 'user-1')).toBe(true);
      expect(await repo.isAutoJoinBlocked('other', 'user-1')).toBe(false);
      expect(await repo.isAutoJoinBlocked('appsilon', 'user-2')).toBe(false);
    });

    it('addMember clears the tombstone, so an explicit re-add sticks', async () => {
      await repo.createNamespace(nsBase());
      await repo.addMember('appsilon', memberBase({ uid: 'user-1' }));
      await repo.removeMemberWithOrganizations('appsilon', 'user-1');
      await repo.addMember('appsilon', memberBase({ uid: 'user-1' }));
      expect(await repo.isAutoJoinBlocked('appsilon', 'user-1')).toBe(false);
    });

    it('tombstoning is idempotent across repeated removals', async () => {
      await repo.createNamespace(nsBase());
      await repo.addMember('appsilon', memberBase({ uid: 'user-1' }));
      await repo.removeMemberWithOrganizations('appsilon', 'user-1');
      await repo.removeMemberWithOrganizations('appsilon', 'user-1');
      expect(await repo.isAutoJoinBlocked('appsilon', 'user-1')).toBe(true);
    });

    it('setMemberRole updates an existing member; no-op when absent', async () => {
      await repo.createNamespace(nsBase());
      await repo.addMember('appsilon', memberBase({ uid: 'user-1', role: 'member' }));
      await repo.setMemberRole('appsilon', 'user-1', 'admin');
      expect((await repo.getMember('appsilon', 'user-1'))?.role).toBe('admin');
      await expect(
        repo.setMemberRole('appsilon', 'ghost', 'owner'),
      ).resolves.toBeUndefined();
      expect(await repo.getMember('appsilon', 'ghost')).toBeNull();
    });

    it('setMemberModelSettings sets, keeps and clears member settings; no-op when absent', async () => {
      await repo.createNamespace(nsBase());
      await repo.addMember('appsilon', memberBase({ uid: 'user-1' }));
      await repo.setMemberModelSettings('appsilon', 'user-1', { outputBudget: 'low', defaultModel: 'openai/gpt-5.2', reasoningEffort: 'medium' });
      await repo.setMemberModelSettings('appsilon', 'user-1', { outputBudget: 'high' });
      const member = await repo.getMember('appsilon', 'user-1');
      expect(member?.outputBudget).toBe('high');
      expect(member?.defaultModel).toBe('openai/gpt-5.2');
      expect(member?.reasoningEffort).toBe('medium');
      await repo.setMemberModelSettings('appsilon', 'user-1', { outputBudget: null, defaultModel: null, reasoningEffort: null });
      expect(await repo.getMember('appsilon', 'user-1')).toEqual(memberBase({ uid: 'user-1' }));
      await expect(repo.setMemberModelSettings('appsilon', 'ghost', { outputBudget: 'high' })).resolves.toBeUndefined();
      expect(await repo.getMember('appsilon', 'ghost')).toBeNull();
    });

    it('updateNamespace sets the workspace model settings and clears them with null', async () => {
      await repo.createNamespace(nsBase());
      await repo.updateNamespace('appsilon', { outputBudget: 'max', defaultModel: 'openai/gpt-5.2', reasoningEffort: 'low' });
      expect((await repo.getNamespace('appsilon'))?.outputBudget).toBe('max');
      expect((await repo.getNamespace('appsilon'))?.defaultModel).toBe('openai/gpt-5.2');
      expect((await repo.getNamespace('appsilon'))?.reasoningEffort).toBe('low');
      await repo.updateNamespace('appsilon', { outputBudget: null, defaultModel: null, reasoningEffort: null });
      expect(await repo.getNamespace('appsilon')).toEqual(nsBase());
    });

    it('deleteNamespaceCascade removes the namespace and all members', async () => {
      await repo.createNamespace(nsBase());
      await repo.createNamespace(nsBase({ handle: 'survivor', displayName: 'Survivor' }));
      await repo.addMember('appsilon', memberBase({ uid: 'user-1' }));
      await repo.addMember('appsilon', memberBase({ uid: 'user-2' }));
      await repo.addMember('survivor', memberBase({ uid: 'user-3' }));

      await repo.deleteNamespaceCascade('appsilon');
      expect(await repo.getNamespace('appsilon')).toBeNull();
      expect(await repo.getMembers('appsilon')).toEqual([]);
      // Sibling namespace + its members untouched.
      expect(await repo.getNamespace('survivor')).not.toBeNull();
      expect((await repo.getMembers('survivor')).map((m) => m.uid)).toEqual(['user-3']);
    });

    it('a deleted namespace drops out of every member read but keeps its handle taken', async () => {
      await repo.createNamespace(nsBase());
      await repo.addMember('appsilon', memberBase({ uid: 'user-1', role: 'owner' }));

      await repo.deleteNamespaceCascade('appsilon');

      expect(await repo.getNamespace('appsilon')).toBeNull();
      expect(await repo.getUserNamespaces('user-1')).toEqual([]);
      expect(await repo.getNamespacesByUser('user-1')).toEqual([]);
      expect(await repo.getMembershipsForUser('user-1')).toEqual([]);
      // Never re-claimable: a new owner would inherit the old audit trail.
      expect(await repo.isHandleTaken('appsilon')).toBe(true);
      expect(await repo.isHandleTaken('never-created')).toBe(false);
    });

    it('getMembers returns all members in a namespace and nothing from siblings', async () => {
      await repo.createNamespace(nsBase());
      await repo.createNamespace(nsBase({ handle: 'other-ws', displayName: 'Other' }));
      await repo.addMember('appsilon', memberBase({ uid: 'user-1' }));
      await repo.addMember('appsilon', memberBase({ uid: 'user-2' }));
      await repo.addMember('other-ws', memberBase({ uid: 'user-3' }));

      const members = await repo.getMembers('appsilon');
      expect(members).toHaveLength(2);
      expect(members.map((m) => m.uid).sort()).toEqual(['user-1', 'user-2']);

      const otherMembers = await repo.getMembers('other-ws');
      expect(otherMembers.map((m) => m.uid)).toEqual(['user-3']);
    });

    it('getUserNamespaces returns only organizations the user is a member of (not personal)', async () => {
      await repo.createNamespace(nsBase({
        handle: 'personal-ns',
        type: 'personal',
        linkedUserId: 'user-1',
      }));
      await repo.createNamespace(nsBase({ handle: 'org-a', displayName: 'Org A' }));
      await repo.createNamespace(nsBase({ handle: 'org-b', displayName: 'Org B' }));
      await repo.addMember('org-a', memberBase({ uid: 'user-1' }));
      await repo.addMember('org-b', memberBase({ uid: 'user-2' }));

      const orgs = await repo.getUserNamespaces('user-1');
      expect(orgs.map((n) => n.handle).sort()).toEqual(['org-a']);
    });

    it('getNamespacesByUser returns personal UNION organizations, deduplicated', async () => {
      await repo.createNamespace(nsBase({
        handle: 'personal-ns',
        type: 'personal',
        linkedUserId: 'user-1',
      }));
      await repo.createNamespace(nsBase({ handle: 'org-a', displayName: 'Org A' }));
      await repo.createNamespace(nsBase({
        handle: 'org-b',
        displayName: 'Org B',
        linkedUserId: 'user-1', // intentionally also linked — dedup should kick in
      }));
      await repo.addMember('org-a', memberBase({ uid: 'user-1' }));
      await repo.addMember('org-b', memberBase({ uid: 'user-1' }));

      const all = await repo.getNamespacesByUser('user-1');
      const handles = all.map((n) => n.handle).sort();
      expect(handles).toEqual(['org-a', 'org-b', 'personal-ns']);
    });

    it('rejects createNamespace with invalid payload', async () => {
      await expect(
        repo.createNamespace({
          ...nsBase(),
          type: 'bogus',
        } as unknown as Namespace),
      ).rejects.toThrow();
    });
  });
}

contract('InMemoryNamespaceRepository', async () => new InMemoryNamespaceRepository());

describe.skipIf(skipPg)('PostgresNamespaceRepository (parity)', () => {
  const schemaName = `ns_${randomBytes(8).toString('hex')}`;
  let adminClient: ReturnType<typeof postgres>;
  let testClient: ReturnType<typeof postgres>;

  beforeAll(async () => {
    adminClient = postgres(DATABASE_URL!, { max: 1, onnotice: () => {} });
    await adminClient.unsafe(`CREATE SCHEMA "${schemaName}"`);
    testClient = postgres(DATABASE_URL!, {
      max: 4,
      onnotice: () => {},
      connection: { search_path: schemaName },
    });
    const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf-8');
      await testClient.unsafe(sql);
    }
  });

  afterAll(async () => {
    if (testClient) await testClient.end();
    if (adminClient) {
      await adminClient.unsafe(`DROP SCHEMA "${schemaName}" CASCADE`);
      await adminClient.end();
    }
  });

  contract('PostgresNamespaceRepository', async () => {
    const db = drizzle(testClient, { schema });
    // Order matters: members first (FK → workspaces.handle ON DELETE CASCADE
    // means TRUNCATE workspaces would also wipe members, but explicit is clearer).
    await testClient.unsafe(
      `TRUNCATE TABLE "${schemaName}"."workspace_members", "${schemaName}"."workspaces" CASCADE`,
    );
    return new PostgresNamespaceRepository(db);
  });

  // Postgres-specific: assert the set_updated_at trigger fires on UPDATE of
  // workspaces. The contract above can't verify this (no `updated_at` is
  // exposed through the repo interface). Without this guard, a follow-up PR
  // that drops the trigger from its migration goes unnoticed.
  it('set_updated_at trigger advances updated_at on UPDATE of workspaces', async () => {
    await testClient.unsafe(
      `TRUNCATE TABLE "${schemaName}"."workspace_members", "${schemaName}"."workspaces" CASCADE`,
    );
    const db = drizzle(testClient, { schema });
    const repo = new PostgresNamespaceRepository(db);
    await repo.createNamespace(nsBase({ handle: 'trig' }));
    const [before] = await testClient<{ updated_at: string }[]>`
      SELECT updated_at::text FROM workspaces WHERE handle = 'trig'
    `;
    await new Promise((r) => setTimeout(r, 10));
    await repo.updateNamespace('trig', { displayName: 'Renamed' });
    const [after] = await testClient<{ updated_at: string }[]>`
      SELECT updated_at::text FROM workspaces WHERE handle = 'trig'
    `;
    expect(new Date(after.updated_at).getTime())
      .toBeGreaterThan(new Date(before.updated_at).getTime());
  });

  // Postgres-specific: the two workspace-scoped tables the FK cascade does NOT
  // reach. Handles are re-claimable, so rows left behind on the dead handle
  // would show up inside the next workspace that claims it.
  it('deleteNamespaceCascade clears tool catalog entries and private agents keyed on the handle', async () => {
    await testClient.unsafe(
      `TRUNCATE TABLE "${schemaName}"."workspace_members", "${schemaName}"."workspaces", "${schemaName}"."tool_catalog_entries", "${schemaName}"."agents" CASCADE`,
    );
    const db = drizzle(testClient, { schema });
    const repo = new PostgresNamespaceRepository(db);
    await repo.createNamespace(nsBase({ handle: 'doomed' }));
    await testClient`
      INSERT INTO tool_catalog_entries (workspace, id, command)
      VALUES ('doomed', 'fetch', 'npx')
    `;
    await testClient`
      INSERT INTO agents (id, workspace, namespace, visibility, name, icon_name, description,
                          foundation_model, system_prompt, input_description, output_description)
      VALUES ('private-agent', 'doomed', 'doomed', 'private', 'Private', 'Bot', 'd',
              'model', 'p', 'in', 'out'),
             ('public-agent', 'doomed', 'doomed', 'public', 'Public', 'Bot', 'd',
              'model', 'p', 'in', 'out')
    `;

    await repo.deleteNamespaceCascade('doomed');

    const catalog = await testClient`SELECT id FROM tool_catalog_entries WHERE workspace = 'doomed'`;
    expect(catalog).toHaveLength(0);
    const surviving = await testClient<{ id: string; namespace: string | null }[]>`
      SELECT id, namespace FROM agents
    `;
    // The public agent survives (other workspaces may reference it) but loses
    // the dead handle; the private one goes with its workspace.
    expect(surviving).toEqual([{ id: 'public-agent', namespace: null }]);
  });

  // Postgres-specific (issue #1313): deleting a workspace is a soft delete, so
  // nothing that hangs off it by `ON DELETE CASCADE` goes with it — the audit
  // trail and the run history survive; the workflows and runs are tombstoned so
  // no list shows them, and its schedules stop firing.
  it('deleteNamespaceCascade keeps audit events and runs, and stops the workspace', async () => {
    await testClient.unsafe(
      `TRUNCATE TABLE "${schemaName}"."workspace_members", "${schemaName}"."workspaces" CASCADE`,
    );
    const db = drizzle(testClient, { schema });
    const repo = new PostgresNamespaceRepository(db);
    await repo.createNamespace(nsBase({ handle: 'audited' }));
    await testClient`
      INSERT INTO process_instances (id, workspace, definition_name, definition_version, status, trigger_type)
      VALUES ('run-1', 'audited', 'flow', '1', 'running', 'manual')
    `;
    await testClient`
      INSERT INTO audit_events (workspace, actor_id, actor_type, actor_role, action, entity_type,
                                entity_id, process_instance_id, timestamp, payload)
      VALUES ('audited', 'user-1', 'user', 'operator', 'process.started', 'process_instance',
              'run-1', 'run-1', now(), '{"description":"d","basis":"b","inputSnapshot":{},"outputSnapshot":{}}')
    `;
    await testClient`
      INSERT INTO workflow_definitions (workspace, name, version, steps, transitions, visibility)
      VALUES ('audited', 'flow', 1, '[]', '[]', 'public')
    `;
    await testClient`
      INSERT INTO triggers (namespace, workflow_name, trigger_name, type, enabled, config, created_at, updated_at)
      VALUES ('audited', 'flow', 'nightly', 'cron', true, '{"schedule":"0 0 * * *"}', now(), now())
    `;

    await repo.deleteNamespaceCascade('audited');

    expect(await testClient`SELECT id FROM audit_events WHERE workspace = 'audited'`).toHaveLength(1);
    const runs = await testClient<{ deleted_at: Date | null }[]>`
      SELECT deleted_at FROM process_instances WHERE id = 'run-1'
    `;
    expect(runs).toHaveLength(1);
    expect(runs[0]?.deleted_at).not.toBeNull();
    const definitions = await testClient<{ deleted_at: Date | null; visibility: string }[]>`
      SELECT deleted_at, visibility FROM workflow_definitions WHERE workspace = 'audited'
    `;
    // A public workflow goes private: with every member gone, only a system
    // actor can still read the tombstone.
    expect(definitions.map((row) => ({ deleted: row.deleted_at !== null, visibility: row.visibility })))
      .toEqual([{ deleted: true, visibility: 'private' }]);
    const triggers = await testClient<{ enabled: boolean }[]>`
      SELECT enabled FROM triggers WHERE namespace = 'audited'
    `;
    expect(triggers).toEqual([{ enabled: false }]);
  });

  // Postgres-specific (issue #1313): the hard delete's FK cascade used to take
  // in-flight work with it. A tombstone keeps the rows, so the delete must end
  // that work itself, and the heartbeat sweeps must not pick it up again.
  it('deleteNamespaceCascade ends in-flight runs, Eval Runs and webhooks, and the sweeps skip them', async () => {
    await testClient.unsafe(
      `TRUNCATE TABLE "${schemaName}"."workspace_members", "${schemaName}"."workspaces" CASCADE`,
    );
    const db = drizzle(testClient, { schema });
    const repo = new PostgresNamespaceRepository(db);
    const runs = new PostgresProcessInstanceRepository(db);
    const evaluation = new PostgresEvaluationRepository(db);
    await repo.createNamespace(nsBase({ handle: 'busy' }));
    await repo.createNamespace(nsBase({ handle: 'bystander' }));
    await testClient`
      INSERT INTO process_instances (id, workspace, definition_name, definition_version, status, trigger_type,
                                     pause_reason, created_by)
      VALUES ('run-running', 'busy', 'flow', '1', 'running', 'manual', NULL, 'user-1'),
             ('run-timer', 'busy', 'flow', '1', 'paused', 'cron', 'waiting_for_timer', 'user-1'),
             ('run-done', 'busy', 'flow', '1', 'completed', 'manual', NULL, 'user-1'),
             ('run-other', 'bystander', 'flow', '1', 'running', 'manual', NULL, 'user-1')
    `;
    await testClient`
      INSERT INTO step_executions (id, process_instance_id, step_id, status)
      VALUES ('exec-1', 'run-running', 'draft', 'running')
    `;
    await testClient`
      INSERT INTO agent_runs (workspace, process_instance_id, step_id, plugin_id, autonomy_level, status)
      VALUES ('busy', 'run-running', 'draft', 'claude-code-agent', 'L2', 'running')
    `;
    await testClient`
      INSERT INTO human_tasks (id, workspace, process_instance_id, step_id, assigned_role, status, creation_reason)
      VALUES ('task-1', 'busy', 'run-running', 'review', 'reviewer', 'pending', 'human_executor')
    `;
    const datasetId = '00000000-0000-4000-8000-000000000001';
    const evalRunId = '00000000-0000-4000-8000-000000000002';
    await testClient`
      INSERT INTO eval_dataset_versions (id, workspace, workflow_name, step_id, version, case_ids,
                                         contains_production_data, created_by)
      VALUES (${datasetId}, 'busy', 'flow', 'draft', 1, '[]', false, 'user-1')
    `;
    await testClient`
      INSERT INTO eval_runs (id, workspace, workflow_name, step_id, dataset_version_id, case_ids,
                             trials_per_case, concurrency, evaluators, mcp_policy, estimate,
                             budget_usd, status, created_by)
      VALUES (${evalRunId}, 'busy', 'flow', 'draft', ${datasetId}, '[]', 1, 1, '[]', '{}', '{}',
              10, 'running', 'user-1')
    `;
    await testClient`
      INSERT INTO eval_trials (id, eval_run_id, case_id, trial_index, status)
      VALUES ('00000000-0000-4000-8000-000000000003', ${evalRunId}, ${datasetId}, 0, 'pending'),
             ('00000000-0000-4000-8000-000000000004', ${evalRunId}, ${datasetId}, 1, 'running')
    `;
    // A cancelled Eval Run can still have a trial running: the heartbeat used
    // to drive it to the end, but no sweep reaches a deleted workspace.
    const cancelledEvalRunId = '00000000-0000-4000-8000-000000000005';
    await testClient`
      INSERT INTO eval_runs (id, workspace, workflow_name, step_id, dataset_version_id, case_ids,
                             trials_per_case, concurrency, evaluators, mcp_policy, estimate,
                             budget_usd, status, created_by)
      VALUES (${cancelledEvalRunId}, 'busy', 'flow', 'draft', ${datasetId}, '[]', 1, 1, '[]', '{}', '{}',
              10, 'cancelled', 'user-1')
    `;
    await testClient`
      INSERT INTO eval_trials (id, eval_run_id, case_id, trial_index, status)
      VALUES ('00000000-0000-4000-8000-000000000006', ${cancelledEvalRunId}, ${datasetId}, 2, 'running')
    `;
    const comparisonId = '00000000-0000-4000-8000-000000000007';
    await testClient`
      INSERT INTO eval_comparisons (id, workspace, workflow_name, step_id, dataset_version_id, trials_per_case,
                                    baseline_eval_run_id, baseline_reused, status, budget_usd, created_by)
      VALUES (${comparisonId}, 'busy', 'flow', 'draft', ${datasetId}, 1, ${evalRunId}, false, 'running', 10, 'user-1')
    `;
    await testClient`
      INSERT INTO webhook_subscriptions (id, namespace, url, events, encrypted_signing_secret, created_by)
      VALUES ('sub-1', 'busy', 'https://example.com/hook', '{run.completed}', 'ciphertext', 'user-1')
    `;
    await testClient`
      INSERT INTO webhook_deliveries (id, subscription_id, namespace, run_id, event, next_attempt_at)
      VALUES ('delivery-1', 'sub-1', 'busy', 'run-done', '{}', now())
    `;

    await repo.deleteNamespaceCascade('busy');

    const runRows = await testClient<{ id: string; status: string; error: string | null }[]>`
      SELECT id, status, error FROM process_instances WHERE workspace = 'busy' ORDER BY id
    `;
    expect(runRows).toEqual([
      { id: 'run-done', status: 'completed', error: null },
      { id: 'run-running', status: 'failed', error: 'Workspace deleted' },
      { id: 'run-timer', status: 'failed', error: 'Workspace deleted' },
    ]);
    expect(await testClient`SELECT status, error FROM step_executions WHERE id = 'exec-1'`)
      .toEqual([{ status: 'failed', error: 'Workspace deleted' }]);
    expect(await testClient`SELECT status, fallback_reason FROM agent_runs WHERE process_instance_id = 'run-running'`)
      .toEqual([{ status: 'error', fallback_reason: 'Workspace deleted' }]);
    expect(await testClient`SELECT status FROM human_tasks WHERE id = 'task-1'`)
      .toEqual([{ status: 'cancelled' }]);
    expect(await testClient`SELECT status FROM eval_runs WHERE id = ${evalRunId}`)
      .toEqual([{ status: 'cancelled' }]);
    expect(await testClient`SELECT status, error FROM eval_trials ORDER BY trial_index`).toEqual([
      { status: 'skipped', error: 'Workspace deleted' },
      { status: 'failed', error: 'Workspace deleted' },
      { status: 'failed', error: 'Workspace deleted' },
    ]);
    expect(await testClient`SELECT status FROM eval_comparisons WHERE id = ${comparisonId}`)
      .toEqual([{ status: 'cancelled' }]);
    expect(await testClient`SELECT id FROM webhook_subscriptions WHERE namespace = 'busy'`).toHaveLength(0);
    expect(await testClient`SELECT id FROM webhook_deliveries WHERE namespace = 'busy' AND status = 'pending'`)
      .toHaveLength(0);

    // A driver that was mid-step when the delete landed can still write
    // `running` back; the sweeps must not re-kick it or drive its Eval Run.
    await testClient`UPDATE process_instances SET status = 'running' WHERE id = 'run-running'`;
    await testClient`UPDATE eval_runs SET status = 'running' WHERE id = ${evalRunId}`;
    expect((await runs.getByStatusAll('running')).map((run) => run.id)).toEqual(['run-other']);
    expect(await evaluation.listEvalRunIdsToDrive()).toEqual([]);
  });

  // Postgres-specific: the ADR-0019 role cascade. The in-memory contract cannot
  // see it — process roles live in `user_roles`, which no `NamespaceRepository`
  // method reads. A grant that outlives the membership is unreachable (roles
  // compose with Membership by AND) but not harmless: it silently reactivates
  // if the person is ever re-added.
  it('removeMemberWithOrganizations deletes that user’s roles in the workspace only', async () => {
    await testClient.unsafe(
      `TRUNCATE TABLE "${schemaName}"."user_roles", "${schemaName}"."auth_users", "${schemaName}"."workspace_members", "${schemaName}"."workspaces" CASCADE`,
    );
    const db = drizzle(testClient, { schema });
    const repo = new PostgresNamespaceRepository(db);
    await repo.createNamespace(nsBase({ handle: 'leaver-org' }));
    await repo.createNamespace(nsBase({ handle: 'other-org' }));
    await repo.addMember('leaver-org', memberBase({ uid: 'bob' }));
    await repo.addMember('other-org', memberBase({ uid: 'bob' }));
    await repo.addMember('leaver-org', memberBase({ uid: 'ann' }));
    await testClient`INSERT INTO auth_users (id, email) VALUES ('bob', 'bob@x.com'), ('ann', 'ann@x.com')`;
    await testClient`
      INSERT INTO user_roles (uid, role, namespace, workflow_name) VALUES
        ('bob', 'reviewer', 'leaver-org', NULL),
        ('bob', 'approver', 'leaver-org', 'tealflow'),
        ('bob', 'reviewer', 'other-org', NULL),
        ('ann', 'reviewer', 'leaver-org', NULL)
    `;

    await repo.removeMemberWithOrganizations('leaver-org', 'bob');

    const remaining = await testClient<{ uid: string; role: string; namespace: string }[]>`
      SELECT uid, role, namespace FROM user_roles ORDER BY uid, namespace, role
    `;
    // Bob keeps the workspace he is still in; Ann is untouched.
    expect(remaining).toEqual([
      { uid: 'ann', role: 'reviewer', namespace: 'leaver-org' },
      { uid: 'bob', role: 'reviewer', namespace: 'other-org' },
    ]);
  });
});
