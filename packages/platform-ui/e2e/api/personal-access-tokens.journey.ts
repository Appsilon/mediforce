import type { APIRequestContext } from '@playwright/test';
import { test, expect } from '../helpers/test-fixtures';
import { createTestUser, signInAndGetSessionCookie } from '../helpers/emulator';
import { openPostgresClient } from '../helpers/auth-session';
import { seedPostgresOrganizationNamespace } from '../helpers/postgres-seed';
import {
  apiKeyHeaders,
  sessionCookieHeaders,
  TEST_USER_ID,
  type UserCaller,
} from '../helpers/multi-namespace';

/**
 * API-level journey for personal access tokens (ADR-0032, issue #1730).
 *
 * A PAT is its user: it must hit the same step role gate a session does, and
 * the task must record the person, not a system actor. A workspace-restricted
 * token must not reach the user's other workspaces. The token-management
 * endpoints stay with the signed-in session, and `PLATFORM_API_KEY` keeps
 * bypassing roles exactly as before.
 *
 * Own workspaces (`pat-org`, `pat-org-2`) keep role grants out of the shared
 * `test` workspace. Serial: the fixture registers workflows and grants roles,
 * and concurrent workers would race on both.
 */
const ORG_HANDLE = 'pat-org';
const OTHER_ORG_HANDLE = 'pat-org-2';
const GATED_WD = 'pat-gated';
const OPEN_WD = 'pat-open';
const REVIEWER_ROLE = 'pat-reviewer';

interface Persona {
  readonly email: string;
  readonly password: string;
  readonly roles: readonly string[];
}

const PERSONAS = {
  noRole: { email: 'pat-none@mediforce.dev', password: 'patnone123456789', roles: [] },
  reviewer: { email: 'pat-reviewer@mediforce.dev', password: 'patreviewer123456', roles: [REVIEWER_ROLE] },
} as const satisfies Record<string, Persona>;

type Callers = Record<keyof typeof PERSONAS, UserCaller>;

let fixture: Promise<Callers> | null = null;

function ensureFixture(request: APIRequestContext): Promise<Callers> {
  fixture ??= buildFixture(request);
  return fixture;
}

function workflowWith(name: string, allowedRoles?: string[]): Record<string, unknown> {
  return {
    name,
    title: name,
    steps: [
      {
        id: 'act',
        name: 'Act',
        type: 'review',
        executor: 'human',
        verdicts: { approve: { target: 'done' } },
        ...(allowedRoles === undefined ? {} : { allowedRoles }),
      },
      { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
    ],
    transitions: [{ from: 'act', to: 'done' }],
  };
}

async function registerWorkflow(
  request: APIRequestContext,
  namespace: string,
  definition: Record<string, unknown>,
): Promise<void> {
  const name = definition.name as string;
  const existing = await request.get(`/api/workflow-definitions/${name}?namespace=${namespace}`, {
    headers: apiKeyHeaders(),
  });
  if (existing.status() === 200) return;
  const res = await request.post(`/api/workflow-definitions?namespace=${namespace}`, {
    headers: apiKeyHeaders(),
    data: definition,
  });
  expect(res.status(), await res.text()).toBe(201);
}

async function buildFixture(request: APIRequestContext): Promise<Callers> {
  await seedPostgresOrganizationNamespace(ORG_HANDLE, TEST_USER_ID, 'PAT Org');
  await seedPostgresOrganizationNamespace(OTHER_ORG_HANDLE, TEST_USER_ID, 'PAT Org Two');
  await registerWorkflow(request, ORG_HANDLE, workflowWith(GATED_WD, [REVIEWER_ROLE]));
  await registerWorkflow(request, OTHER_ORG_HANDLE, workflowWith(OPEN_WD));

  const callers = {} as Callers;
  for (const [key, persona] of Object.entries(PERSONAS)) {
    const uid = await createTestUser(persona.email, persona.password, key);
    for (const handle of [ORG_HANDLE, OTHER_ORG_HANDLE]) {
      const invited = await request.post('/api/users/invite', {
        headers: apiKeyHeaders(),
        data: { email: persona.email, namespaceHandle: handle, role: 'member' },
      });
      expect(invited.status(), await invited.text()).toBe(201);
    }
    const granted = await request.put(`/api/namespaces/${ORG_HANDLE}/members/${uid}/roles`, {
      headers: apiKeyHeaders(),
      data: { grants: persona.roles.map((role) => ({ role, workflowName: null })) },
    });
    expect(granted.status(), await granted.text()).toBe(200);
    callers[key as keyof typeof PERSONAS] = {
      uid,
      sessionCookie: await signInAndGetSessionCookie(persona.email, persona.password),
    };
  }
  return callers;
}

interface MintedToken {
  readonly id: string;
  readonly plaintext: string;
}

async function mintToken(
  request: APIRequestContext,
  caller: UserCaller,
  data: Record<string, unknown> = {},
): Promise<MintedToken> {
  const res = await request.post('/api/tokens', {
    headers: sessionCookieHeaders(caller),
    data: { name: `journey ${Date.now()}`, ...data },
  });
  expect(res.status(), await res.text()).toBe(201);
  const body = (await res.json()) as { token: { id: string }; plaintext: string };
  expect(body.plaintext).toMatch(/^mf_pat_/);
  return { id: body.token.id, plaintext: body.plaintext };
}

function bearer(token: MintedToken): Record<string, string> {
  return { Authorization: `Bearer ${token.plaintext}` };
}

async function startTask(
  request: APIRequestContext,
  namespace: string,
  workflowName: string,
  headers: Record<string, string> = apiKeyHeaders(),
): Promise<{ runId: string; taskId: string }> {
  const triggered = await request.post('/api/processes', {
    headers,
    data: { namespace, definitionName: workflowName, triggeredBy: 'pat-journey', triggerName: 'Start' },
  });
  expect(triggered.status(), await triggered.text()).toBe(201);
  const { run } = (await triggered.json()) as { run: { id: string } };

  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const res = await request.get(`/api/tasks?instanceId=${run.id}`, { headers: apiKeyHeaders() });
    if (res.status() === 200) {
      const { tasks } = (await res.json()) as { tasks: Array<{ id: string; stepId: string }> };
      const task = tasks.find((candidate) => candidate.stepId === 'act');
      if (task !== undefined) return { runId: run.id, taskId: task.id };
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Timed out waiting for the 'act' task of run ${run.id}`);
}

function completeWith(request: APIRequestContext, taskId: string, headers: Record<string, string>) {
  return request.post(`/api/tasks/${taskId}/complete`, {
    headers,
    data: { kind: 'verdict', verdict: 'approve' },
  });
}

test.describe.configure({ mode: 'serial' });

test.describe('Personal access tokens — API E2E', () => {
  test('a token without the step role is refused; with it, the task completes as its user', async ({ request }) => {
    const callers = await ensureFixture(request);
    const noRoleToken = await mintToken(request, callers.noRole);
    const reviewerToken = await mintToken(request, callers.reviewer);
    const { runId, taskId } = await startTask(request, ORG_HANDLE, GATED_WD, bearer(reviewerToken));

    const refused = await completeWith(request, taskId, bearer(noRoleToken));
    expect(refused.status(), await refused.text()).toBe(403);

    const completed = await completeWith(request, taskId, bearer(reviewerToken));
    expect(completed.status(), await completed.text()).toBe(200);
    const { task } = (await completed.json()) as { task: { status: string; assignedUserId: string | null } };
    expect(task.status).toBe('completed');
    expect(task.assignedUserId).toBe(callers.reviewer.uid);

    const audit = await request.get(`/api/processes/${runId}/audit`, { headers: apiKeyHeaders() });
    expect(audit.status(), await audit.text()).toBe(200);
    const { events } = (await audit.json()) as {
      events: Array<{ action: string; actorId: string; actorType: string; tokenId?: string }>;
    };
    // The handler's own record and the ones the engine writes for the same
    // token-driven start and completion all name the token (#1736).
    const asToken = { actorId: callers.reviewer.uid, actorType: 'pat', tokenId: reviewerToken.id };
    for (const action of ['instance.created', 'instance.started', 'task.completed', 'step.completed', 'instance.completed']) {
      expect(events.find((event) => event.action === action), action).toMatchObject(asToken);
    }
  });

  test('the token works in X-Api-Key too, so the CLI needs no change', async ({ request }) => {
    const callers = await ensureFixture(request);
    const token = await mintToken(request, callers.reviewer);

    const res = await request.get('/api/tokens', { headers: { 'X-Api-Key': token.plaintext } });

    expect(res.status(), await res.text()).toBe(200);
    const { tokens } = (await res.json()) as { tokens: Array<{ id: string; uid: string }> };
    expect(tokens.map((listed) => listed.id)).toContain(token.id);
    expect(tokens.every((listed) => listed.uid === callers.reviewer.uid)).toBe(true);
    expect(JSON.stringify(tokens)).not.toContain(token.plaintext);
  });

  test('a revoked token gets 401', async ({ request }) => {
    const callers = await ensureFixture(request);
    const token = await mintToken(request, callers.reviewer);

    const revoked = await request.delete(`/api/tokens/${token.id}`, { headers: sessionCookieHeaders(callers.reviewer) });
    expect(revoked.status(), await revoked.text()).toBe(200);

    const res = await request.get('/api/tokens', { headers: bearer(token) });
    expect(res.status()).toBe(401);
  });

  test('an expired token gets 401', async ({ request }) => {
    const callers = await ensureFixture(request);
    const token = await mintToken(request, callers.reviewer, { expiresInDays: 1 });

    // Nothing in the API back-dates an expiry, so the row is aged in place —
    // the same SQL a day passing would leave behind.
    await expireToken(token.id);

    const res = await request.get('/api/tokens', { headers: bearer(token) });
    expect(res.status()).toBe(401);
  });

  test('a workspace-restricted token cannot list another workspace’s runs', async ({ request }) => {
    const callers = await ensureFixture(request);
    const { runId } = await startTask(request, OTHER_ORG_HANDLE, OPEN_WD);
    const everywhere = await mintToken(request, callers.reviewer);
    const restricted = await mintToken(request, callers.reviewer, { namespace: ORG_HANDLE });

    const wide = await request.get(`/api/runs?namespace=${OTHER_ORG_HANDLE}`, { headers: bearer(everywhere) });
    expect(wide.status(), await wide.text()).toBe(200);
    const wideRuns = ((await wide.json()) as { runs: Array<{ id: string }> }).runs;
    expect(wideRuns.map((run) => run.id)).toContain(runId);

    const narrow = await request.get(`/api/runs?namespace=${OTHER_ORG_HANDLE}`, { headers: bearer(restricted) });
    // Run listing filters to the caller's workspaces rather than refusing, so
    // the restriction shows as the run being absent.
    expect(narrow.status(), await narrow.text()).toBe(200);
    const narrowRuns = ((await narrow.json()) as { runs: Array<{ id: string }> }).runs;
    expect(narrowRuns.map((run) => run.id)).not.toContain(runId);
  });

  test('a token cannot mint or revoke tokens', async ({ request }) => {
    const callers = await ensureFixture(request);
    const token = await mintToken(request, callers.reviewer);

    const minted = await request.post('/api/tokens', { headers: bearer(token), data: { name: 'child' } });
    expect(minted.status(), await minted.text()).toBe(403);

    const revoked = await request.delete(`/api/tokens/${token.id}`, { headers: bearer(token) });
    expect(revoked.status(), await revoked.text()).toBe(403);
  });

  test('PLATFORM_API_KEY still bypasses the step role', async ({ request }) => {
    await ensureFixture(request);
    const { taskId } = await startTask(request, ORG_HANDLE, GATED_WD);

    const completed = await completeWith(request, taskId, apiKeyHeaders());

    expect(completed.status(), await completed.text()).toBe(200);
  });
});

async function expireToken(tokenId: string): Promise<void> {
  const { client } = openPostgresClient();
  try {
    await client`UPDATE personal_access_tokens SET expires_at = now() - interval '1 minute' WHERE id = ${tokenId}`;
  } finally {
    await client.end();
  }
}
