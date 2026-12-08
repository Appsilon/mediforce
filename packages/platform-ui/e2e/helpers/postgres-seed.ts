import postgres from 'postgres';
import { WORKFLOW_MANAGER_ROLE } from '@mediforce/platform-core';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TEST_ORG_HANDLE } from './constants';
import { buildSeedData, AGENT_LOG_FILENAME, AGENT_LOG_FIXTURE_CONTENT, AGENT_LOG_SECOND_FILENAME, AGENT_LOG_SECOND_FIXTURE_CONTENT, SEEDED_DEFINITION_CREATED_AT } from './seed-data';

// Matches LOGS_DIR in packages/platform-ui/src/app/api/step-logs/route.ts —
// the AgentLogViewer pipeline reads step logs from this local tmp directory.
const STEP_LOGS_DIR = join(tmpdir(), 'mediforce-step-logs');

/**
 * Postgres seed for the full E2E fixture (ADR-0001 §5.2 #9), invoked
 * from `auth-setup.ts` before Playwright workers start.
 *
 * Reuses `buildSeedData` so the E2E fixture and the in-memory fixture stay
 * byte-identical.
 *
 * Insert order respects FK constraints: workspaces → workflow_definitions →
 * process_instances → (step_executions + audit_events + agent_runs +
 * human_tasks + cowork_sessions + cowork_turns). agent / model_registry /
 * tool_catalog / oauth_providers depend only on workspaces.
 *
 * Idempotent: every insert uses ON CONFLICT DO NOTHING so re-running the
 * setup (e.g. after a flaky retry) does not blow up.
 */
export async function seedPostgresNamespace(
  testUserId: string,
  options: { mockOAuthBaseUrl?: string } = {},
): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL must be set to seed Postgres for E2E.');
  }

  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const data = buildSeedData(testUserId, { mockOAuthBaseUrl: options.mockOAuthBaseUrl });

    // ── 0. Wipe prior fixture rows ──────────────────────────────────────────
    // Delete only the workspace handles that e2e tests own. Every child table
    // (workspace_members, workflow_definitions, workflow_meta, triggers,
    // process_instances, step_executions, human_tasks, agent_runs, audit_events,
    // cowork_sessions, cowork_turns, agents, tool_catalog_entries, oauth_providers)
    // carries
    // "FOREIGN KEY (workspace) REFERENCES workspaces(handle) ON DELETE CASCADE",
    // so one DELETE cascades the full fixture tree without touching workspaces
    // that belong to the developer (e.g. their personal namespace + registered
    // workflows). It is also the only way to free a handle: the API's delete is
    // a soft delete that keeps it taken (#1313), so a journey re-creating a
    // fixed handle relies on this wipe. model_registry_entries has no workspace FK; step 11 clears it
    // and re-inserts the fixtures (see there).
    //
    // Handles covered:
    //   fixture    – test, tenant-a, tenant-b
    //   journeys   – other, acme-labs, invited-personal, bio-clear-labs,
    //                bio-clear-owner, journey-user, bootstrap-journey,
    //                branding-personal, img-seed, role-gate-org, role-gate-org-2,
    //                files-gate-org,
    //                member-roles-labs, img-seed-org, personal-manager (the workspace
    //                default-workflow-access.journey has GET /api/users/me
    //                bootstrap for it, so each run asserts the write rather
    //                than the row a previous run left)
    //   patterns   – journey-org-* (create-workspace.journey, timestamp suffix),
    //                branding-org-* (namespace-branding.journey, per-test org),
    //                import-org-* (workflow-import.journey, per-test org),
    //                journey-examples-* (import-example-workflows.journey, timestamp suffix),
    //                tool-catalog-empty-* (mcp-crud.journey, timestamp suffix),
    //                ns-lifecycle-* (namespace-lifecycle.journey; its deleted
    //                  workspaces keep their handle, so each run stamps new ones),
    //                invitee-password-off* (invite-password-gate.journey — the
    //                  personal workspace `ensurePersonalNamespace` bootstraps
    //                  for the invitee outlives the `deleteAuthUser` teardown,
    //                  and its handle suffixing gives up after 16 collisions,
    //                  so leaving them behind fails the journey on the 17th
    //                  local run while CI's fresh database stays green)
    //
    // Agents use ON DELETE SET NULL for workspace removal, and built-in agents
    // have no workspace FK at all, so reset the seeded IDs explicitly before
    // the ON CONFLICT insert path below restores their fixture mcp_servers.
    const fixtureAgentIds = Object.keys(data.agentDefinitions);
    await sql`
      DELETE FROM agents
      WHERE id IN ${sql(fixtureAgentIds)}
    `;

    const fixtureHandles = [
      TEST_ORG_HANDLE,
      'tenant-a',
      'tenant-b',
      'other',
      'acme-labs',
      'invited-personal',
      'bio-clear-labs',
      'bio-clear-owner',
      'journey-user',
      'bootstrap-journey',
      'branding-personal',
      'img-seed',
      'role-gate-org',
      'role-gate-org-2',
      'files-gate-org',
      'member-roles-labs',
      'personal-manager',
      'model-settings-org',
      'img-seed-org',
    ];
    await sql`
      DELETE FROM workspaces
      WHERE handle IN ${sql(fixtureHandles)}
         OR handle LIKE 'journey-org-%'
         OR handle LIKE 'branding-org-%'
         OR handle LIKE 'import-org-%'
         OR handle LIKE 'journey-examples-%'
         OR handle LIKE 'tool-catalog-empty-%'
         OR handle LIKE 'invitee-password-off%'
         OR handle LIKE 'ns-lifecycle-%'
    `;

    // ── 1. workspaces ───────────────────────────────────────────────────────
    // Seed the `test` workspace from the fixture, plus the dynamic tenants
    // (tenant-a / tenant-b) that `workflow-namespacing.journey` creates WDs
    // in — Postgres needs the parent rows to exist before any WD FK insert.
    const namespace = data.namespaces[TEST_ORG_HANDLE];
    if (!namespace) {
      throw new Error(`buildSeedData has no fixture for handle "${TEST_ORG_HANDLE}"`);
    }
    await sql`
      INSERT INTO workspaces (handle, type, display_name, linked_user_id, created_at)
      VALUES (
        ${namespace.handle as string},
        ${namespace.type as string},
        ${namespace.displayName as string},
        ${(namespace.linkedUserId as string | undefined) ?? null},
        ${namespace.createdAt as string}
      )
      ON CONFLICT (handle) DO NOTHING
    `;
    for (const handle of ['tenant-a', 'tenant-b']) {
      await sql`
        INSERT INTO workspaces (handle, type, display_name, created_at)
        VALUES (${handle}, 'organization', ${handle}, now())
        ON CONFLICT (handle) DO NOTHING
      `;
    }

    // ── 2. workspace_members ────────────────────────────────────────────────
    for (const member of Object.values(data.namespaceMembers)) {
      await sql`
        INSERT INTO workspace_members (workspace, uid, role, joined_at)
        VALUES (
          ${TEST_ORG_HANDLE},
          ${member.uid as string},
          ${member.role as string},
          ${member.joinedAt as string}
        )
        ON CONFLICT (workspace, uid) DO UPDATE SET
          role = EXCLUDED.role,
          joined_at = EXCLUDED.joined_at
      `;
      // An owner holds the workspace-wide `workflow-manager` grant in every
      // real workspace (ADR-0020, migration 0046) — the same reasoning as
      // `seedPostgresOrganizationNamespace`. Without it the owner is refused
      // every gated step here, e.g. finalizing the `analyst` cowork session.
      if (member.role === 'owner') {
        await sql`
          INSERT INTO user_roles (uid, role, namespace, workflow_name)
          SELECT ${member.uid as string}, ${WORKFLOW_MANAGER_ROLE}, ${TEST_ORG_HANDLE}, NULL
          WHERE EXISTS (SELECT 1 FROM auth_users WHERE id = ${member.uid as string})
          ON CONFLICT DO NOTHING
        `;
      }
    }

    // ── 3. workflow_definitions + workflow_meta ─────────────────────────────
    // Fixture key `<ns>:<name>:<version>` carries the same primary identity
    // as the row; the `id` column is a synthetic uuid we let Postgres mint.
    for (const wd of Object.values(data.workflowDefinitions)) {
      await sql`
        INSERT INTO workflow_definitions (
          workspace, name, version, title, description, visibility,
          steps, transitions, trigger_input, input_for_next_run, roles, env,
          notifications, git_workspace, metadata, created_at
        ) VALUES (
          ${wd.namespace as string},
          ${wd.name as string},
          ${wd.version as number},
          ${(wd.title as string | undefined) ?? null},
          ${(wd.description as string | undefined) ?? null},
          ${(wd.visibility as string | undefined) ?? 'private'},
          ${sql.json(wd.steps as unknown)},
          ${sql.json(wd.transitions as unknown)},
          ${wd.triggerInput ? sql.json(wd.triggerInput as unknown) : null},
          ${wd.inputForNextRun ? sql.json(wd.inputForNextRun as unknown) : null},
          ${wd.roles ? sql.json(wd.roles as unknown) : null},
          ${wd.env ? sql.json(wd.env as unknown) : null},
          ${wd.notifications ? sql.json(wd.notifications as unknown) : null},
          ${wd.workspace ? sql.json(wd.workspace as unknown) : null},
          ${wd.metadata ? sql.json(wd.metadata as unknown) : null},
          ${(wd.createdAt as string | undefined) ?? SEEDED_DEFINITION_CREATED_AT}
        )
        ON CONFLICT (workspace, name, version) DO NOTHING
      `;
    }

    // ── 3b. manual trigger singletons ───────────────────────────────────────
    // Production seeds one enabled `manual` trigger row per workflow on register
    // (seedManualTrigger, ADR-0011 / Issue #930). Hand-start is gated on that
    // row, so a workflow seeded straight into Postgres without it has a
    // permanently disabled Start Run button. Mirror the invariant: one enabled
    // `manual` row per unique `(namespace, name)`. Cron/webhook triggers are
    // independent table resources (Issue #932) — seed them explicitly per test
    // when a schedule/endpoint is under exercise.
    const seededManualWorkflows = new Set<string>();
    for (const wd of Object.values(data.workflowDefinitions)) {
      const namespace = wd.namespace as string;
      const name = wd.name as string;
      const key = `${namespace}\u0000${name}`;
      if (seededManualWorkflows.has(key)) continue;
      seededManualWorkflows.add(key);
      const seededAt = (wd.createdAt as string | undefined) ?? SEEDED_DEFINITION_CREATED_AT;
      await sql`
        INSERT INTO triggers (
          namespace, workflow_name, trigger_name, type, enabled, config,
          last_triggered_at, created_at, updated_at
        ) VALUES (
          ${namespace}, ${name}, 'manual', 'manual', true, ${sql.json({})},
          ${null}, ${seededAt}, ${seededAt}
        )
        ON CONFLICT (namespace, workflow_name, trigger_name) DO NOTHING
      `;
    }

    // ── 4. process_instances ────────────────────────────────────────────────
    for (const proc of Object.values(data.processInstances)) {
      await sql`
        INSERT INTO process_instances (
          id, workspace, definition_name, definition_version, status,
          current_step_id, variables, trigger_type, trigger_payload,
          pause_reason, error, assigned_roles, total_cost_usd, created_by, created_at, updated_at,
          deleted_at, dry_run, parent_instance_id, parent_definition_name
        ) VALUES (
          ${proc.id as string},
          ${proc.namespace as string},
          ${proc.definitionName as string},
          ${String(proc.definitionVersion)},
          ${proc.status as string},
          ${(proc.currentStepId as string | null) ?? null},
          ${sql.json((proc.variables as unknown) ?? {})},
          ${proc.triggerType as string},
          ${proc.triggerPayload ? sql.json(proc.triggerPayload as unknown) : null},
          ${(proc.pauseReason as string | null) ?? null},
          ${(proc.error as string | null) ?? null},
          ${(proc.assignedRoles as string[] | undefined) ?? null},
          ${(proc.totalCostUsd as number | undefined) ?? null},
          ${(proc.createdBy as string | null) ?? null},
          ${proc.createdAt as string},
          ${proc.updatedAt as string},
          ${(proc.deletedAt as string | null) ?? null},
          ${(proc.dryRun as boolean | undefined) ?? false},
          ${(proc.parentInstanceId as string | undefined) ?? null},
          ${(proc.parentDefinitionName as string | undefined) ?? null}
        )
        ON CONFLICT (id) DO NOTHING
      `;
    }

    // ── 5. step_executions ──────────────────────────────────────────────────
    const allStepExecutions: Record<string, Record<string, unknown>> = {
      ...data.stepExecutions,
      ...data.humanWaitingStepExecutions,
      ...data.reviewTargetStepExecutions,
      ...data.completedProcessStepExecutions,
      ...data.completedSupplyChainStepExecutions,
      ...data.stepFailureStepExecutions,
      ...data.retryTestStepExecutions,
      ...data.retryAuditStepExecutions,
      ...data.agentEscalatedCancelStepExecutions,
      ...data.workflowRunStepExecutions,
      ...data.diagramRunStepExecutions,
    };
    for (const exec of Object.values(allStepExecutions)) {
      await sql`
        INSERT INTO step_executions (
          id, process_instance_id, step_id, status, iteration_number,
          input, output, verdict, gate_result, error, executed_by,
          started_at, completed_at
        ) VALUES (
          ${exec.id as string},
          ${exec.instanceId as string},
          ${exec.stepId as string},
          ${exec.status as string},
          ${(exec.iterationNumber as number | undefined) ?? 1},
          ${exec.input ? sql.json(exec.input as unknown) : null},
          ${exec.output ? sql.json(exec.output as unknown) : null},
          ${(exec.verdict as string | null) ?? null},
          ${exec.gateResult ? sql.json(exec.gateResult as unknown) : null},
          ${(exec.error as string | null) ?? null},
          ${(exec.executedBy as string | null) ?? null},
          ${(exec.startedAt as string | null) ?? null},
          ${(exec.completedAt as string | null) ?? null}
        )
        ON CONFLICT (id) DO NOTHING
      `;
    }

    // ── 6. human_tasks ──────────────────────────────────────────────────────
    // Workspace derived from parent process instance (table has FK to
    // workspaces but column is set explicitly, mirroring repo behaviour).
    for (const task of Object.values(data.humanTasks)) {
      const parent = data.processInstances[task.processInstanceId as string];
      const workspace = (parent?.namespace as string | undefined) ?? TEST_ORG_HANDLE;
      await sql`
        INSERT INTO human_tasks (
          id, workspace, process_instance_id, step_id, assigned_role,
          assigned_user_id, status, deadline, completion_data, completed_at,
          ui, params, verdicts, creation_reason, created_at, updated_at
        ) VALUES (
          ${task.id as string},
          ${workspace},
          ${task.processInstanceId as string},
          ${task.stepId as string},
          ${task.assignedRole as string},
          ${(task.assignedUserId as string | null) ?? null},
          ${task.status as string},
          ${(task.deadline as string | null) ?? null},
          ${task.completionData ? sql.json(task.completionData as unknown) : null},
          ${(task.completedAt as string | null) ?? null},
          ${task.ui ? sql.json(task.ui as unknown) : null},
          ${task.params ? sql.json(task.params as unknown) : null},
          ${task.verdicts ? sql.json(task.verdicts as unknown) : null},
          ${(task.creationReason as string | undefined) ?? 'human_executor'},
          ${task.createdAt as string},
          ${task.updatedAt as string}
        )
        ON CONFLICT (id) DO NOTHING
      `;
    }

    // ── 7. agent_runs ───────────────────────────────────────────────────────
    for (const run of Object.values(data.agentRuns)) {
      const parent = data.processInstances[run.processInstanceId as string];
      const workspace = (parent?.namespace as string | undefined) ?? TEST_ORG_HANDLE;
      const envelope = run.envelope as Record<string, unknown> | null;
      await sql`
        INSERT INTO agent_runs (
          id, workspace, process_instance_id, step_id, plugin_id, autonomy_level,
          status, fallback_reason, confidence, model, duration_ms,
          envelope_payload, executor_type, reviewer_type, started_at, completed_at
        ) VALUES (
          ${run.id as string},
          ${workspace},
          ${run.processInstanceId as string},
          ${run.stepId as string},
          ${run.pluginId as string},
          ${run.autonomyLevel as string},
          ${run.status as string},
          ${(run.fallbackReason as string | null) ?? null},
          ${envelope && typeof envelope.confidence === 'number' ? envelope.confidence : null},
          ${envelope && typeof envelope.model === 'string' ? envelope.model : null},
          ${envelope && typeof envelope.duration_ms === 'number' ? envelope.duration_ms : null},
          ${envelope ? sql.json(envelope as unknown) : null},
          ${(run.executorType as string | null) ?? null},
          ${(run.reviewerType as string | null) ?? null},
          ${run.startedAt as string},
          ${(run.completedAt as string | null) ?? null}
        )
      `;
    }

    for (const row of Object.values(data.agentTrajectoryEntries)) {
      await sql`
        INSERT INTO agent_trajectory_entries (agent_run_id, seq, entry)
        VALUES (${row.agentRunId as string}, ${row.seq as number}, ${sql.json(row.entry as unknown)})
      `;
    }

    // ── 8. audit_events ─────────────────────────────────────────────────────
    for (const ev of Object.values(data.auditEvents)) {
      const parent = data.processInstances[ev.processInstanceId as string];
      const workspace = (parent?.namespace as string | undefined) ?? TEST_ORG_HANDLE;
      const payload = {
        description: ev.description,
        basis: ev.basis,
        inputSnapshot: ev.inputSnapshot,
        outputSnapshot: ev.outputSnapshot,
      };
      await sql`
        INSERT INTO audit_events (
          workspace, actor_id, actor_type, actor_role, action,
          entity_type, entity_id, process_instance_id, step_id,
          process_definition_version, timestamp, payload
        ) VALUES (
          ${workspace},
          ${ev.actorId as string},
          ${ev.actorType as string},
          ${ev.actorRole as string},
          ${ev.action as string},
          ${ev.entityType as string},
          ${ev.entityId as string},
          ${(ev.processInstanceId as string | null) ?? null},
          ${(ev.stepId as string | null) ?? null},
          ${(ev.processDefinitionVersion as string | null) ?? null},
          ${ev.timestamp as string},
          ${sql.json(payload as unknown)}
        )
      `;
    }

    // ── 9. cowork_sessions + cowork_turns ───────────────────────────────────
    for (const session of Object.values(data.coworkSessions)) {
      const parent = data.processInstances[session.processInstanceId as string];
      const workspace = (parent?.namespace as string | undefined) ?? TEST_ORG_HANDLE;
      await sql`
        INSERT INTO cowork_sessions (
          id, workspace, process_instance_id, step_id, assigned_role,
          assigned_user_id, status, agent, model, system_prompt,
          output_schema, voice_config, artifact, finalized_at,
          created_at, updated_at
        ) VALUES (
          ${session.id as string},
          ${workspace},
          ${session.processInstanceId as string},
          ${session.stepId as string},
          ${session.assignedRole as string},
          ${(session.assignedUserId as string | null) ?? null},
          ${session.status as string},
          ${session.agent as string},
          ${(session.model as string | null) ?? null},
          ${(session.systemPrompt as string | null) ?? null},
          ${session.outputSchema ? sql.json(session.outputSchema as unknown) : null},
          ${session.voiceConfig ? sql.json(session.voiceConfig as unknown) : null},
          ${session.artifact ? sql.json(session.artifact as unknown) : null},
          ${(session.finalizedAt as string | null) ?? null},
          ${session.createdAt as string},
          ${session.updatedAt as string}
        )
        ON CONFLICT (id) DO NOTHING
      `;
      const turns = (session.turns as Array<Record<string, unknown>> | undefined) ?? [];
      for (let i = 0; i < turns.length; i += 1) {
        const turn = turns[i];
        await sql`
          INSERT INTO cowork_turns (
            id, session_id, idx, role, content, artifact_delta, timestamp
          ) VALUES (
            ${turn.id as string},
            ${session.id as string},
            ${i},
            ${turn.role as string},
            ${turn.content as string},
            ${turn.artifactDelta ? sql.json(turn.artifactDelta as unknown) : null},
            ${turn.timestamp as string}
          )
          ON CONFLICT (id) DO NOTHING
        `;
      }
    }

    // ── 10. agents ──────────────────────────────────────────────────────────
    for (const [id, agent] of Object.entries(data.agentDefinitions)) {
      await sql`
        INSERT INTO agents (
          id, workspace, kind, runtime_id, name, icon_name, description,
          foundation_model, system_prompt, input_description,
          output_description, mcp_servers, namespace,
          visibility, created_at, updated_at
        ) VALUES (
          ${id},
          ${(agent.namespace as string | undefined) ?? null},
          ${(agent.kind as string | undefined) ?? 'plugin'},
          ${(agent.runtimeId as string | undefined) ?? null},
          ${agent.name as string},
          ${agent.iconName as string},
          ${agent.description as string},
          ${agent.foundationModel as string},
          ${(agent.systemPrompt as string | undefined) ?? ''},
          ${agent.inputDescription as string},
          ${agent.outputDescription as string},
          ${agent.mcpServers ? sql.json(agent.mcpServers as unknown) : null},
          ${(agent.namespace as string | undefined) ?? null},
          ${(agent.visibility as string | undefined) ?? 'private'},
          ${(agent.createdAt as string | undefined) ?? new Date().toISOString()},
          ${(agent.updatedAt as string | undefined) ?? new Date().toISOString()}
        )
        ON CONFLICT (id) DO NOTHING
      `;
    }

    // ── 11. model_registry_entries ──────────────────────────────────────────
    // A live OpenRouter catalogue left by a dev run outranks the seeded models
    // (request_count) and pushes them off page one of the registry table and
    // out of the model pickers. E2E servers run with ENABLE_MODEL_SYNC=false, so
    // the registry is only ever the fixtures; the dev catalogue is a re-syncable
    // cache, safe to drop.
    await sql`DELETE FROM model_registry_entries`;
    for (const model of Object.values(data.modelRegistry)) {
      const pricing = model.pricing as Record<string, unknown> | undefined;
      await sql`
        INSERT INTO model_registry_entries (
          id, canonical_slug, name, provider, context_length,
          max_completion_tokens, pricing, modality, input_modalities,
          output_modalities, supports_tools, supports_vision, source,
          request_count, last_synced_at, created_at, updated_at, retired_at
        ) VALUES (
          ${model.id as string},
          ${(model.canonicalSlug as string | null) ?? null},
          ${model.name as string},
          ${model.provider as string},
          ${model.contextLength as number},
          ${(model.maxCompletionTokens as number | null) ?? null},
          ${pricing ? sql.json(pricing as unknown) : sql.json({})},
          ${model.modality as string},
          ${sql.json((model.inputModalities as unknown) ?? [])},
          ${sql.json((model.outputModalities as unknown) ?? [])},
          ${model.supportsTools as boolean},
          ${model.supportsVision as boolean},
          ${model.source as string},
          ${(model.requestCount as number | null) ?? null},
          ${model.lastSyncedAt as string},
          ${model.createdAt as string},
          ${model.updatedAt as string},
          ${(model.retiredAt as string | undefined) ?? null}
        )
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          provider = EXCLUDED.provider,
          context_length = EXCLUDED.context_length,
          max_completion_tokens = EXCLUDED.max_completion_tokens,
          pricing = EXCLUDED.pricing,
          modality = EXCLUDED.modality,
          input_modalities = EXCLUDED.input_modalities,
          output_modalities = EXCLUDED.output_modalities,
          supports_tools = EXCLUDED.supports_tools,
          supports_vision = EXCLUDED.supports_vision,
          request_count = EXCLUDED.request_count,
          last_synced_at = EXCLUDED.last_synced_at,
          updated_at = EXCLUDED.updated_at,
          retired_at = EXCLUDED.retired_at
      `;
    }

    // ── 12. tool_catalog_entries (scoped to TEST_ORG_HANDLE) ────────────────
    for (const [id, entry] of Object.entries(data.toolCatalog)) {
      await sql`
        INSERT INTO tool_catalog_entries (
          workspace, id, type, command, args, env, url, auth, description
        ) VALUES (
          ${TEST_ORG_HANDLE},
          ${id},
          ${entry.type as string},
          ${(entry.command as string | undefined) ?? null},
          ${entry.args ? sql.json(entry.args as unknown) : null},
          ${entry.env ? sql.json(entry.env as unknown) : null},
          ${(entry.url as string | undefined) ?? null},
          ${entry.auth ? sql.json(entry.auth as unknown) : null},
          ${(entry.description as string | undefined) ?? null}
        )
        ON CONFLICT (workspace, id) DO NOTHING
      `;
    }

    // ── 13. oauth_providers (scoped to TEST_ORG_HANDLE) ─────────────────────
    for (const [id, provider] of Object.entries(data.oauthProviders)) {
      await sql`
        INSERT INTO oauth_providers (
          workspace, id, name, client_id, client_secret,
          authorize_url, token_url, revoke_url, user_info_url,
          scopes, created_at, updated_at
        ) VALUES (
          ${TEST_ORG_HANDLE},
          ${id},
          ${provider.name as string},
          ${provider.clientId as string},
          ${(provider.clientSecret as string | null) ?? null},
          ${provider.authorizeUrl as string},
          ${provider.tokenUrl as string},
          ${(provider.revokeUrl as string | null) ?? null},
          ${(provider.userInfoUrl as string | null) ?? null},
          ${sql.json((provider.scopes as unknown) ?? [])},
          ${(provider.createdAt as string | undefined) ?? new Date().toISOString()},
          ${(provider.updatedAt as string | undefined) ?? new Date().toISOString()}
        )
        ON CONFLICT (workspace, id) DO NOTHING
      `;
    }

    // ── 14. agent_events (+ the log file they point at) ─────────────────────
    // Real AgentLogViewer pipeline, not a mocked UI: the event announces a
    // log file path exactly like a live run does, and /api/step-logs reads
    // the file from disk at request time — so it has to actually exist here.
    for (const [id, event] of Object.entries(data.agentEvents)) {
      await sql`
        INSERT INTO agent_events (
          id, process_instance_id, step_id, type, payload, sequence, timestamp
        ) VALUES (
          ${id},
          ${event.processInstanceId as string},
          ${event.stepId as string},
          ${event.type as string},
          ${sql.json(event.payload as unknown)},
          ${event.sequence as number},
          ${event.timestamp as string}
        )
        ON CONFLICT (id) DO NOTHING
      `;
    }
    await mkdir(STEP_LOGS_DIR, { recursive: true });
    await writeFile(join(STEP_LOGS_DIR, AGENT_LOG_FILENAME), AGENT_LOG_FIXTURE_CONTENT, 'utf-8');
    await writeFile(join(STEP_LOGS_DIR, AGENT_LOG_SECOND_FILENAME), AGENT_LOG_SECOND_FIXTURE_CONTENT, 'utf-8');
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Seed a `user_profiles` row (ADR-0001 final cutover, #534). Replaces the
 * former Firestore `users/{uid}.mustChangePassword` write — the only
 * application-owned profile field anything reads live. Used by the
 * forced-password-change journey to flag an invited user as pending a
 * permanent password before first sign-in.
 *
 * Idempotent: re-running the setup (Playwright retries) upserts the flag.
 */
export async function seedPostgresUserProfile(
  uid: string,
  mustChangePassword: boolean,
): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL must be set to seed Postgres for E2E.');
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`
      INSERT INTO user_profiles (uid, must_change_password)
      VALUES (${uid}, ${mustChangePassword})
      ON CONFLICT (uid) DO UPDATE SET
        must_change_password = EXCLUDED.must_change_password,
        updated_at = now()
    `;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Link a federated (OAuth/OIDC) identity to `uid` — the `auth_accounts` row
 * `@auth/drizzle-adapter` writes on a Google or customer-SSO sign-in. Lets a
 * journey model a linked user without driving a real provider (#1048).
 *
 * Idempotent via the (provider, provider_account_id) primary key.
 */
export async function seedPostgresFederatedAccount(uid: string, provider: string): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL must be set to seed Postgres for E2E.');
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`
      INSERT INTO auth_accounts (user_id, type, provider, provider_account_id)
      VALUES (${uid}, ${provider === 'google' ? 'oauth' : 'oidc'}, ${provider}, ${`e2e-${provider}-${uid}`})
      ON CONFLICT (provider, provider_account_id) DO NOTHING
    `;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Flag `uid` deployment admin (ADR-0036). The dev seed makes its demo user one,
 * so Admin → Infrastructure is there on a fresh `dev:mock` the way it was
 * before the flag existed. Upserts, leaving `must_change_password` alone.
 */
export async function seedPostgresDeploymentAdmin(uid: string): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL must be set to seed Postgres for E2E.');
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`
      INSERT INTO user_profiles (uid, deployment_admin)
      VALUES (${uid}, true)
      ON CONFLICT (uid) DO UPDATE SET
        deployment_admin = true,
        updated_at = now()
    `;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Seed a personal `workspaces` row + its owner `workspace_members` row, and
 * the owner's workspace-wide `workflow-manager` grant.
 * Replaces the former Firestore `namespaces/{handle}` +
 * `namespaces/{handle}/members/{uid}` writes for journeys that pre-seed an
 * extra workspace (e.g. the invited user's personal namespace) so the
 * post-sign-in redirect resolves to a known handle instead of relying on the
 * lazy bootstrap in GET /api/users/me.
 *
 * The grant is what that bootstrap writes (ADR-0020), so a fixture without it
 * is a workspace shape production cannot produce — same reasoning as
 * `seedPostgresOrganizationNamespace` below.
 *
 * Idempotent via ON CONFLICT DO NOTHING.
 */
export async function seedPostgresPersonalNamespace(
  handle: string,
  uid: string,
  displayName: string,
): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL must be set to seed Postgres for E2E.');
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`
      INSERT INTO workspaces (handle, type, display_name, linked_user_id, created_at)
      VALUES (${handle}, 'personal', ${displayName}, ${uid}, now())
      ON CONFLICT (handle) DO NOTHING
    `;
    await sql`
      INSERT INTO workspace_members (workspace, uid, role, joined_at)
      VALUES (${handle}, ${uid}, 'owner', now())
      ON CONFLICT (workspace, uid) DO NOTHING
    `;
    // Skipped when the uid has no `auth_users` row, for the reason
    // `seedPostgresOrganizationNamespace` guards the same way.
    await sql`
      INSERT INTO user_roles (uid, role, namespace, workflow_name)
      SELECT ${uid}, ${WORKFLOW_MANAGER_ROLE}, ${handle}, NULL
      WHERE EXISTS (SELECT 1 FROM auth_users WHERE id = ${uid})
      ON CONFLICT DO NOTHING
    `;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Seed an organization `workspaces` row plus an owner `workspace_members` row,
 * and the owner's workspace-wide `workflow-manager` grant.
 * Replaces the former Firestore `namespaces/{handle}` (type organization) +
 * `namespaces/{handle}/members/{uid}` writes — the legacy `users/{uid}`
 * doc's `organizations` array is not carried over (org membership now derives
 * solely from `workspace_members`, per the user-profile schema note).
 *
 * The grant is not an extra: `createNamespace` writes it for every workspace a
 * person creates (ADR-0020), so a fixture without it is a workspace shape
 * production cannot produce — an owner locked out of every gated workflow they
 * own. Migration 0046 back-fills it for rows that predate ADR-0020, which is
 * why omitting it here was invisible on a developer database and only failed
 * against CI's fresh one.
 *
 * Pass `bio` to pre-populate the optional workspace bio (the bio-clear journey
 * needs a non-empty starting value to clear).
 *
 * Idempotent via ON CONFLICT DO NOTHING.
 */
export async function seedPostgresOrganizationNamespace(
  handle: string,
  ownerUid: string,
  displayName: string,
  options: { bio?: string } = {},
): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL must be set to seed Postgres for E2E.');
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`
      INSERT INTO workspaces (handle, type, display_name, bio, created_at)
      VALUES (${handle}, 'organization', ${displayName}, ${options.bio ?? null}, now())
      ON CONFLICT (handle) DO NOTHING
    `;
    await sql`
      INSERT INTO workspace_members (workspace, uid, role, joined_at)
      VALUES (${handle}, ${ownerUid}, 'owner', now())
      ON CONFLICT (workspace, uid) DO NOTHING
    `;
    // Skipped when the uid has no `auth_users` row: several journeys seed a
    // workspace for a synthetic owner they never sign in as, and `user_roles`
    // has an FK to `auth_users`. Migration 0046 guards the same way.
    await sql`
      INSERT INTO user_roles (uid, role, namespace, workflow_name)
      SELECT ${ownerUid}, ${WORKFLOW_MANAGER_ROLE}, ${handle}, NULL
      WHERE EXISTS (SELECT 1 FROM auth_users WHERE id = ${ownerUid})
      ON CONFLICT DO NOTHING
    `;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Add a non-owner `workspace_members` row to an already-seeded workspace.
 *
 * `seedPostgresOrganizationNamespace` seeds the owner only, which is enough for
 * every journey that acts on the workspace itself. A journey about the members
 * table needs a second person to act *on* — the owner's own row is the one the
 * UI holds back from self-demotion, so it cannot stand in.
 *
 * Idempotent: re-running upserts the membership rather than colliding on the
 * `(workspace, uid)` primary key.
 */
export async function seedPostgresWorkspaceMember(
  handle: string,
  uid: string,
  role: 'admin' | 'member',
  displayName: string,
): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL must be set to seed Postgres for E2E.');
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`
      INSERT INTO workspace_members (workspace, uid, role, display_name, joined_at)
      VALUES (${handle}, ${uid}, ${role}, ${displayName}, now())
      ON CONFLICT (workspace, uid) DO UPDATE SET
        role = EXCLUDED.role,
        display_name = EXCLUDED.display_name
    `;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Read the persisted `workspaces` row for a handle, or `null` if absent.
 * Returns the raw column values so a journey can assert field-level shape
 * (e.g. that a cleared bio is stored as an empty string, not NULL) — the
 * Postgres equivalent of the former `getDocumentFields('namespaces', handle)`.
 */
export async function readPostgresWorkspace(
  handle: string,
): Promise<{ handle: string; displayName: string; bio: string | null } | null> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL must be set to read Postgres for E2E.');
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const rows = await sql<{ handle: string; display_name: string; bio: string | null }[]>`
      SELECT handle, display_name, bio FROM workspaces WHERE handle = ${handle}
    `;
    const row = rows[0];
    if (!row) return null;
    return { handle: row.handle, displayName: row.display_name, bio: row.bio };
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Move a cron trigger's fire cursor into the past so the next heartbeat sees the
 * tick as due.
 *
 * `isDue` scans 15-minute boundaries in `(lastTriggeredAt, now]`, and a freshly
 * attached row has no cursor yet — it falls back to the definition's
 * `createdAt`, which is seconds old inside a test, so no boundary falls in the
 * window and every tick reads "Not due" until the next quarter hour. Nothing on
 * the API surface writes the cursor (only a successful fire does), so a journey
 * that needs a *firing* heartbeat has to set it here or be green four minutes an
 * hour.
 *
 * Throws when the update matches no row: a mistyped key would otherwise leave
 * the trigger "Not due" and turn the assertion it supports into a silent pass.
 */
export async function backdatePostgresTriggerCursor(
  namespace: string,
  workflowName: string,
  triggerName: string,
  lastTriggeredAt: Date,
): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL must be set to backdate a trigger cursor for E2E.');
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const updated = await sql`
      UPDATE triggers
      SET last_triggered_at = ${lastTriggeredAt.toISOString()}
      WHERE namespace = ${namespace}
        AND workflow_name = ${workflowName}
        AND trigger_name = ${triggerName}
      RETURNING trigger_name
    `;
    if (updated.length !== 1) {
      throw new Error(
        `Expected to backdate 1 trigger, updated ${String(updated.length)} ` +
          `(${namespace}/${workflowName}/${triggerName})`,
      );
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Put a run straight into a status at a given `updatedAt`. Nothing on the API
 * surface finishes or fails a run on demand, nor backdates one, and the
 * heartbeat's worktree sweep decides on exactly those two fields. The
 * `set_updated_at` trigger stamps `now()` over any `updated_at` an UPDATE
 * writes, so triggers are off for this one transaction (`SET LOCAL`, which
 * needs the superuser role the E2E database runs as).
 *
 * Throws when the update matches no row, so a mistyped id cannot turn the
 * assertion it supports into a silent pass.
 */
export async function setPostgresRunStatus(
  runId: string,
  status: 'completed' | 'failed',
  updatedAt: Date,
): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL must be set to set a run status for E2E.');
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const updated = await sql.begin(async (transaction) => {
      await transaction`SET LOCAL session_replication_role = replica`;
      return transaction`
        UPDATE process_instances
        SET status = ${status}, pause_reason = NULL, updated_at = ${updatedAt.toISOString()}
        WHERE id = ${runId}
        RETURNING id
      `;
    });
    if (updated.length !== 1) {
      throw new Error(`Expected to update 1 run, updated ${String(updated.length)} (${runId})`);
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Delete a single `agent_oauth_tokens` row (workspace, agent_id, server_name).
 * Replaces the former Firestore `deleteDocument` of the per-agent OAuth token
 * doc. Missing rows are a no-op, so the OAuth journey can call it to stay
 * idempotent across Playwright retries.
 */
export async function deletePostgresAgentOAuthToken(
  workspace: string,
  agentId: string,
  serverName: string,
): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL must be set to delete from Postgres for E2E.');
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`
      DELETE FROM agent_oauth_tokens
      WHERE workspace = ${workspace}
        AND agent_id = ${agentId}
        AND server_name = ${serverName}
    `;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Return a user to "never been in this workspace": drop their membership AND
 * the auto-join tombstone a removal leaves behind (migration 0043).
 *
 * Direct SQL because the API cannot express this state — every removal
 * endpoint writes a tombstone by design, and the invite that clears one also
 * re-adds the member. Only a fresh colleague is in this state, and a journey
 * re-running against the shared database has to fabricate it.
 */
export async function clearPostgresWorkspaceMembership(
  handle: string,
  uid: string,
): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL must be set to seed Postgres for E2E.');
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`DELETE FROM workspace_members WHERE workspace = ${handle} AND uid = ${uid}`;
    await sql`DELETE FROM workspace_autojoin_blocks WHERE workspace = ${handle} AND uid = ${uid}`;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Drop every join link of one workspace, so a journey that asserts the empty
 * state starts from it. Minting is the thing under test, and a link minted by
 * the previous run is indistinguishable at the UI from one this run created.
 *
 * Scoped to a single handle — never a table-wide wipe, which would take the
 * shared fixture's links with it.
 */
export async function clearPostgresJoinLinks(handle: string): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL must be set to seed Postgres for E2E.');
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`DELETE FROM workspace_join_links WHERE workspace = ${handle}`;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Remove one address's membership of one workspace, resolving the uid through
 * `auth_users` so a caller that only knows the email does not have to.
 *
 * For fixtures whose member arrives by joining rather than by being seeded —
 * the uid is minted during the run, so there is nothing to remember afterwards.
 * Call it BEFORE `deleteAuthUser`, which is what the uid is resolved from.
 */
export async function clearPostgresWorkspaceMemberByEmail(
  handle: string,
  email: string,
): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL must be set to seed Postgres for E2E.');
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`
      DELETE FROM workspace_members
      WHERE workspace = ${handle}
        AND uid IN (SELECT id FROM auth_users WHERE email = ${email})
    `;
  } finally {
    await sql.end({ timeout: 5 });
  }
}
