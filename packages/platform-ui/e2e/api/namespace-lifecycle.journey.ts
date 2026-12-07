import { test, expect } from '../helpers/test-fixtures';
import {
  seedPostgresOrganizationNamespace,
  seedPostgresPersonalNamespace,
} from '../helpers/postgres-seed';
import { sessionCookieHeaders, setupMultiNamespaceCallers } from '../helpers/multi-namespace';

/**
 * API-level journey for the workspace danger zone (issue #1044).
 *
 * "Delete workspace" on a personal workspace used to cascade the contents away
 * and let `GET /api/users/me` hand back a fresh empty one — a reset wearing a
 * delete label. Deleting a personal workspace is now refused outright, and
 * `POST /api/namespaces/:handle/reset` is the named action for wiping its
 * workflows while the workspace survives.
 *
 * Deleting an organization workspace is a soft delete (issue #1313): it
 * disappears for its members, but its audit trail and run history stay
 * readable to a system actor and its handle can never be claimed again.
 */
const API_KEY = process.env.PLATFORM_API_KEY ?? 'test-api-key';
const authHeaders = { 'X-Api-Key': API_KEY, 'Content-Type': 'application/json' };

/**
 * Owner of the fixtures below — deliberately NOT the shared `auth-setup` user.
 * Two of these workspaces are meant to survive their test (a personal one
 * cannot be deleted, and reset keeps the workspace), so hanging them off the
 * test user would grow their workspace picker by two "My workspace" cards per
 * run and break the L4 workspace-selection journey. The api-key caller
 * bypasses membership, so these tests need no real signed-in owner.
 *
 * Handles are fixed rather than timestamped for the same reason: the seeds are
 * `ON CONFLICT DO NOTHING`, so a re-run reuses the rows instead of leaving a
 * new pair behind in the shared database.
 */
const FIXTURE_UID = 'ns-lifecycle-user';
const PERSONAL_KEEP_HANDLE = 'ns-lifecycle-keep';
const PERSONAL_RESET_HANDLE = 'ns-lifecycle-reset';
const PERSONAL_ARCHIVED_HANDLE = 'ns-lifecycle-archived';
/**
 * Deleted organization workspaces keep their handle for good (issue #1313), so
 * a fixed handle could be deleted only once per run: these are stamped. The
 * setup seed wipes `ns-lifecycle-*`, so they do not accumulate.
 */
function deletableOrgHandle(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function workflowDefinition(name: string) {
  return {
    name,
    description: 'API journey test for the workspace danger zone',
    steps: [
      { id: 'noop', name: 'No-op Human Step', type: 'creation', executor: 'human' },
      { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
    ],
    transitions: [{ from: 'noop', to: 'done' }],
  };
}

test.describe('Workspace delete vs reset — API E2E', () => {
  test('a personal workspace refuses deletion and survives', async ({ request }) => {
    const handle = PERSONAL_KEEP_HANDLE;
    await seedPostgresPersonalNamespace(handle, FIXTURE_UID, 'Personal Keep');

    const deleteRes = await request.delete(`/api/namespaces/${handle}`, { headers: authHeaders });
    expect(deleteRes.status(), await deleteRes.text()).toBe(409);
    expect(await deleteRes.text()).toContain('personal workspace');

    const getRes = await request.get(`/api/namespaces/${handle}`, { headers: authHeaders });
    expect(getRes.status(), await getRes.text()).toBe(200);
    expect((await getRes.json()).namespace.handle).toBe(handle);
  });

  test('reset deletes the workflows and keeps the workspace and its members', async ({ request }) => {
    const handle = PERSONAL_RESET_HANDLE;
    await seedPostgresPersonalNamespace(handle, FIXTURE_UID, 'Personal Reset');
    const name = `reset-flow-${Date.now()}`;

    const register = await request.post(
      `/api/workflow-definitions?namespace=${handle}`,
      { headers: authHeaders, data: workflowDefinition(name) },
    );
    expect(register.status(), await register.text()).toBe(201);

    const resetRes = await request.post(`/api/namespaces/${handle}/reset`, { headers: authHeaders });
    expect(resetRes.status(), await resetRes.text()).toBe(200);
    expect(await resetRes.json()).toMatchObject({ handle, deletedWorkflows: 1, deletedRuns: 0 });

    const list = await request.get(
      `/api/workflow-definitions?namespace=${handle}`,
      { headers: authHeaders },
    );
    const listBody = (await list.json()) as { definitions: Array<{ name: string }> };
    expect(listBody.definitions.filter((definition) => definition.name === name)).toHaveLength(0);

    // The workspace itself — and the membership that grants access to it —
    // outlive the reset. That is the whole difference from a delete.
    const getRes = await request.get(`/api/namespaces/${handle}`, { headers: authHeaders });
    expect(getRes.status(), await getRes.text()).toBe(200);
    const body = await getRes.json();
    expect(body.namespace.handle).toBe(handle);
    expect(body.members.map((member: { uid: string }) => member.uid)).toContain(FIXTURE_UID);
  });

  test('an archived workflow is counted by includeArchived and removed by reset', async ({ request }) => {
    const handle = PERSONAL_ARCHIVED_HANDLE;
    await seedPostgresPersonalNamespace(handle, FIXTURE_UID, 'Personal Archived');
    const active = `active-flow-${Date.now()}`;
    const archived = `archived-flow-${Date.now()}`;

    for (const name of [active, archived]) {
      const register = await request.post(
        `/api/workflow-definitions?namespace=${handle}`,
        { headers: authHeaders, data: workflowDefinition(name) },
      );
      expect(register.status(), await register.text()).toBe(201);
    }
    const archiveRes = await request.post(
      `/api/workflow-definitions/${archived}/archive?namespace=${handle}`,
      { headers: authHeaders, data: { archived: true } },
    );
    expect(archiveRes.status(), await archiveRes.text()).toBe(200);

    // The catalog's default view hides the archived workflow, so the count the
    // danger dialog makes the operator type has to opt in — otherwise it
    // under-states the blast radius reset is about to deliver.
    const defaultList = await request.get(
      `/api/workflow-definitions?namespace=${handle}`,
      { headers: authHeaders },
    );
    const defaultNames = ((await defaultList.json()) as { definitions: Array<{ name: string }> })
      .definitions.map((definition) => definition.name);
    expect(defaultNames).toContain(active);
    expect(defaultNames).not.toContain(archived);

    const fullList = await request.get(
      `/api/workflow-definitions?namespace=${handle}&includeArchived=true`,
      { headers: authHeaders },
    );
    const fullNames = ((await fullList.json()) as { definitions: Array<{ name: string }> })
      .definitions.map((definition) => definition.name);
    expect(fullNames).toContain(active);
    expect(fullNames).toContain(archived);

    const resetRes = await request.post(`/api/namespaces/${handle}/reset`, { headers: authHeaders });
    expect(resetRes.status(), await resetRes.text()).toBe(200);
    expect((await resetRes.json()).deletedWorkflows).toBe(fullNames.length);

    const afterReset = await request.get(
      `/api/workflow-definitions?namespace=${handle}&includeArchived=true`,
      { headers: authHeaders },
    );
    const remaining = ((await afterReset.json()) as { definitions: Array<{ name: string }> })
      .definitions.map((definition) => definition.name);
    expect(remaining).not.toContain(active);
    expect(remaining).not.toContain(archived);
  });

  test('an organization workspace disappears, along with its workflows', async ({ request }) => {
    const handle = deletableOrgHandle('ns-lifecycle-org');
    await seedPostgresOrganizationNamespace(handle, FIXTURE_UID, 'Org Delete');
    const name = `deleted-flow-${Date.now()}`;

    const register = await request.post(
      `/api/workflow-definitions?namespace=${handle}`,
      { headers: authHeaders, data: workflowDefinition(name) },
    );
    expect(register.status(), await register.text()).toBe(201);

    const deleteRes = await request.delete(`/api/namespaces/${handle}`, { headers: authHeaders });
    expect(deleteRes.status(), await deleteRes.text()).toBe(200);
    expect(await deleteRes.json()).toEqual({ handle });

    const getRes = await request.get(`/api/namespaces/${handle}`, { headers: authHeaders });
    expect(getRes.status(), await getRes.text()).toBe(404);

    const list = await request.get('/api/workflow-definitions', { headers: authHeaders });
    const listBody = (await list.json()) as { definitions: Array<{ name: string }> };
    expect(listBody.definitions.filter((definition) => definition.name === name)).toHaveLength(0);
  });

  test('a deleted organization workspace keeps its audit trail and its handle', async ({ request }) => {
    const handle = deletableOrgHandle('ns-lifecycle-audit');
    const { member } = await setupMultiNamespaceCallers();
    await seedPostgresOrganizationNamespace(handle, member.uid, 'Audit Kept');
    const name = `audited-flow-${Date.now()}`;

    const register = await request.post(
      `/api/workflow-definitions?namespace=${handle}`,
      { headers: authHeaders, data: workflowDefinition(name) },
    );
    expect(register.status(), await register.text()).toBe(201);
    const start = await request.post('/api/processes', {
      headers: authHeaders,
      data: { namespace: handle, definitionName: name, triggeredBy: 'e2e-test', triggerName: 'manual' },
    });
    expect(start.status(), await start.text()).toBe(201);
    const runId = ((await start.json()) as { run: { id: string } }).run.id;

    // Deleted by its user owner, not the api key: a user's deletion must land
    // in the workspace's own trail too, not only in their personal one.
    const deleteRes = await request.delete(`/api/namespaces/${handle}`, { headers: sessionCookieHeaders(member) });
    expect(deleteRes.status(), await deleteRes.text()).toBe(200);

    // Gone for its members: no lookup, no picker entry, no audit through a session.
    const memberGet = await request.get(`/api/namespaces/${handle}`, { headers: sessionCookieHeaders(member) });
    expect(memberGet.status(), await memberGet.text()).toBe(404);
    const me = await request.get('/api/users/me', { headers: sessionCookieHeaders(member) });
    expect(me.status(), await me.text()).toBe(200);
    const myHandles = ((await me.json()) as { namespaces: Array<{ handle: string }> }).namespaces
      .map((namespace) => namespace.handle);
    expect(myHandles).not.toContain(handle);
    const memberAudit = await request.get(`/api/audit-events?namespace=${handle}`, {
      headers: sessionCookieHeaders(member),
    });
    expect(((await memberAudit.json()) as { events: unknown[] }).events).toEqual([]);

    // Still readable by a system actor: the workspace trail, including the
    // deletion itself, and the run's own trail.
    const workspaceAudit = await request.get(`/api/audit-events?namespace=${handle}&limit=100`, {
      headers: authHeaders,
    });
    expect(workspaceAudit.status(), await workspaceAudit.text()).toBe(200);
    const actions = ((await workspaceAudit.json()) as { events: Array<{ action: string }> }).events
      .map((event) => event.action);
    expect(actions).toContain('namespace.deleted');
    const runAudit = await request.get(`/api/processes/${runId}/audit`, { headers: authHeaders });
    expect(runAudit.status(), await runAudit.text()).toBe(200);
    expect(((await runAudit.json()) as { events: unknown[] }).events.length).toBeGreaterThan(0);

    // The run was still waiting at its human step: the delete ended it, so no
    // heartbeat sweep can pick it up again (ADR-0035).
    const runRes = await request.get(`/api/processes/${runId}`, { headers: authHeaders });
    expect(runRes.status(), await runRes.text()).toBe(200);
    expect(await runRes.json()).toMatchObject({ status: 'failed', error: 'Workspace deleted' });

    // The handle stays taken, so nobody inherits the old trail by reclaiming it.
    const recreate = await request.post('/api/namespaces', {
      headers: { ...sessionCookieHeaders(member), 'Content-Type': 'application/json' },
      data: { handle, displayName: 'Reclaimed' },
    });
    expect(recreate.status(), await recreate.text()).toBe(409);
  });

  test('a deleted workspace\'s public workflow is readable only by a system actor', async ({ request }) => {
    const handle = deletableOrgHandle('ns-lifecycle-public');
    const { outsider } = await setupMultiNamespaceCallers();
    await seedPostgresOrganizationNamespace(handle, FIXTURE_UID, 'Public Workflow');
    const name = `public-flow-${Date.now()}`;

    const register = await request.post(
      `/api/workflow-definitions?namespace=${handle}`,
      { headers: authHeaders, data: { ...workflowDefinition(name), visibility: 'public' } },
    );
    expect(register.status(), await register.text()).toBe(201);
    const definitionPath = `/api/workflow-definitions/${name}?namespace=${handle}&version=1`;
    const versionsPath = `/api/workflow-definitions/${name}/versions?namespace=${handle}`;
    const outsiderBefore = await request.get(definitionPath, { headers: sessionCookieHeaders(outsider) });
    expect(outsiderBefore.status(), await outsiderBefore.text()).toBe(200);

    const deleteRes = await request.delete(`/api/namespaces/${handle}`, { headers: authHeaders });
    expect(deleteRes.status(), await deleteRes.text()).toBe(200);

    const outsiderGet = await request.get(definitionPath, { headers: sessionCookieHeaders(outsider) });
    expect(outsiderGet.status(), await outsiderGet.text()).toBe(404);
    const outsiderVersions = await request.get(versionsPath, { headers: sessionCookieHeaders(outsider) });
    expect(outsiderVersions.status(), await outsiderVersions.text()).toBe(404);
    const systemGet = await request.get(definitionPath, { headers: authHeaders });
    expect(systemGet.status(), await systemGet.text()).toBe(200);
  });

  test('a deleted workflow keeps its runs\' audit trail', async ({ request }) => {
    const handle = deletableOrgHandle('ns-lifecycle-wf');
    await seedPostgresOrganizationNamespace(handle, FIXTURE_UID, 'Workflow Delete');
    const name = `deleted-run-flow-${Date.now()}`;

    const register = await request.post(
      `/api/workflow-definitions?namespace=${handle}`,
      { headers: authHeaders, data: workflowDefinition(name) },
    );
    expect(register.status(), await register.text()).toBe(201);
    const start = await request.post('/api/processes', {
      headers: authHeaders,
      data: { namespace: handle, definitionName: name, triggeredBy: 'e2e-test', triggerName: 'manual' },
    });
    expect(start.status(), await start.text()).toBe(201);
    const runId = ((await start.json()) as { run: { id: string } }).run.id;

    const deleteRes = await request.delete(
      `/api/workflow-definitions/${name}?namespace=${handle}`,
      { headers: authHeaders, data: { expectedRunCount: 1 } },
    );
    expect(deleteRes.status(), await deleteRes.text()).toBe(200);

    const runAudit = await request.get(`/api/processes/${runId}/audit`, { headers: authHeaders });
    expect(runAudit.status(), await runAudit.text()).toBe(200);
    expect(((await runAudit.json()) as { events: unknown[] }).events.length).toBeGreaterThan(0);
  });
});
