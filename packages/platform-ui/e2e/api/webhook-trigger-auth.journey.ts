import type { APIRequestContext } from '@playwright/test';
import { test, expect } from '../helpers/test-fixtures';
import { createTestUser, signInAndGetSessionCookie } from '../helpers/emulator';
import {
  seedPostgresOrganizationNamespace,
  seedPostgresPersonalNamespace,
} from '../helpers/postgres-seed';
import {
  apiKeyHeaders,
  sessionCookieHeaders,
  TEST_USER_ID,
  type UserCaller,
} from '../helpers/multi-namespace';

/**
 * API-level journey for who may fire a webhook trigger.
 *
 * The webhook URL is a run start like any other: a user caller — personal
 * access token (ADR-0032) or session — must be a member of the workspace in
 * the URL and hold the workflow's `run` role (ADR-0019), and the run records
 * that user as its initiator. `PLATFORM_API_KEY` stays the role-bypassing
 * system actor and keeps `triggeredBy: 'webhook'`.
 *
 * Own workspace so no role holder lands in the shared `test` roster. Serial:
 * the fixture registers workflows, attaches triggers and grants roles, and
 * concurrent workers would race on all three.
 */
const ORG_HANDLE = 'webhook-auth-org';
/** Gated on `run` — the workflow every role refusal acts on. */
const GATED_WD = 'webhook-auth-gated';
/** No access rows — any member may fire it. */
const OPEN_WD = 'webhook-auth-open';
const RUN_ROLE = 'webhook-runner';
const WEBHOOK_PATH = '/fire';

interface Persona {
  readonly email: string;
  readonly password: string;
  /** `null` = never invited; given a workspace of their own so they can mint a token. */
  readonly roles: readonly string[] | null;
}

const PERSONAS = {
  runner: { email: 'webhook-runner@mediforce.dev', password: 'webhookrunner123456', roles: [RUN_ROLE] },
  noRole: { email: 'webhook-none@mediforce.dev', password: 'webhooknone123456', roles: [] },
  outsider: { email: 'webhook-outsider@mediforce.dev', password: 'webhookoutsider123456', roles: null },
} as const satisfies Record<string, Persona>;

type Callers = Record<keyof typeof PERSONAS, UserCaller>;

let fixture: Promise<Callers> | null = null;

function ensureFixture(request: APIRequestContext): Promise<Callers> {
  fixture ??= buildFixture(request);
  return fixture;
}

function workflowNamed(name: string): Record<string, unknown> {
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
      },
      { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
    ],
    transitions: [{ from: 'act', to: 'done' }],
  };
}

async function registerWithWebhook(request: APIRequestContext, name: string): Promise<void> {
  const existing = await request.get(`/api/workflow-definitions/${name}?namespace=${ORG_HANDLE}`, {
    headers: apiKeyHeaders(),
  });
  if (existing.status() !== 200) {
    const registered = await request.post(`/api/workflow-definitions?namespace=${ORG_HANDLE}`, {
      headers: apiKeyHeaders(),
      data: workflowNamed(name),
    });
    expect(registered.status(), await registered.text()).toBe(201);
  }
  const attached = await request.post(`/api/workflow-definitions/${name}/triggers`, {
    headers: apiKeyHeaders(),
    data: { namespace: ORG_HANDLE, triggerName: 'webhook', type: 'webhook', method: 'POST', path: WEBHOOK_PATH },
  });
  // 409 = a previous run of this journey already attached it.
  expect([200, 201, 409], await attached.text()).toContain(attached.status());
}

async function buildFixture(request: APIRequestContext): Promise<Callers> {
  await seedPostgresOrganizationNamespace(ORG_HANDLE, TEST_USER_ID, 'Webhook Auth Org');
  await registerWithWebhook(request, GATED_WD);
  await registerWithWebhook(request, OPEN_WD);
  const access = await request.put(`/api/workflow-definitions/${GATED_WD}/access?namespace=${ORG_HANDLE}`, {
    headers: apiKeyHeaders(),
    data: { access: { run: [RUN_ROLE], edit: [] } },
  });
  expect(access.status(), await access.text()).toBe(200);

  const callers = {} as Callers;
  for (const [key, persona] of Object.entries(PERSONAS) as Array<[keyof typeof PERSONAS, Persona]>) {
    const uid = await createTestUser(persona.email, persona.password, key);
    if (persona.roles !== null) {
      const invited = await request.post('/api/users/invite', {
        headers: apiKeyHeaders(),
        data: { email: persona.email, namespaceHandle: ORG_HANDLE, role: 'member' },
      });
      expect(invited.status(), await invited.text()).toBe(201);
      const granted = await request.put(`/api/namespaces/${ORG_HANDLE}/members/${uid}/roles`, {
        headers: apiKeyHeaders(),
        data: { grants: persona.roles.map((role) => ({ role, workflowName: null })) },
      });
      expect(granted.status(), await granted.text()).toBe(200);
    } else {
      await seedPostgresPersonalNamespace(`${ORG_HANDLE}-${key}`, uid, 'Webhook Outsider');
    }
    callers[key] = { uid, sessionCookie: await signInAndGetSessionCookie(persona.email, persona.password) };
  }
  return callers;
}

async function mintToken(
  request: APIRequestContext,
  caller: UserCaller,
  restrictTo?: string,
): Promise<{ headers: Record<string, string>; tokenId: string }> {
  const res = await request.post('/api/tokens', {
    headers: sessionCookieHeaders(caller),
    data: { name: `webhook journey ${Date.now()}`, ...(restrictTo === undefined ? {} : { namespace: restrictTo }) },
  });
  expect(res.status(), await res.text()).toBe(201);
  const { token, plaintext } = (await res.json()) as { token: { id: string }; plaintext: string };
  return {
    headers: { Authorization: `Bearer ${plaintext}`, 'Content-Type': 'application/json' },
    tokenId: token.id,
  };
}

function webhookUrl(workflowName: string): string {
  return `/api/triggers/webhook/${ORG_HANDLE}/${workflowName}${WEBHOOK_PATH}`;
}

async function fire(request: APIRequestContext, workflowName: string, headers: Record<string, string>) {
  return request.post(webhookUrl(workflowName), { headers });
}

async function initiatorOf(request: APIRequestContext, runId: string): Promise<string> {
  const res = await request.get(`/api/processes/${runId}`, { headers: apiKeyHeaders() });
  expect(res.status(), await res.text()).toBe(200);
  const run = (await res.json()) as { createdBy: string };
  return run.createdBy;
}

test.describe.configure({ mode: 'serial' });

test.describe('Webhook trigger auth — API E2E', () => {
  test('a token whose user is not a workspace member gets 403', async ({ request }) => {
    const callers = await ensureFixture(request);
    const { headers } = await mintToken(request, callers.outsider);

    const res = await fire(request, OPEN_WD, headers);

    expect(res.status(), await res.text()).toBe(403);
  });

  test('a non-member session gets 403 too', async ({ request }) => {
    const callers = await ensureFixture(request);

    const res = await fire(request, OPEN_WD, sessionCookieHeaders(callers.outsider));

    expect(res.status(), await res.text()).toBe(403);
  });

  test('a non-member cannot tell a missing workflow from a refused one', async ({ request }) => {
    const callers = await ensureFixture(request);
    const { headers } = await mintToken(request, callers.outsider);

    const res = await fire(request, 'webhook-auth-does-not-exist', headers);

    expect(res.status(), await res.text()).toBe(403);
  });

  test('a member without the run role gets 403', async ({ request }) => {
    const callers = await ensureFixture(request);
    const { headers } = await mintToken(request, callers.noRole);

    const res = await fire(request, GATED_WD, headers);

    expect(res.status(), await res.text()).toBe(403);
    expect(await res.text()).toContain(RUN_ROLE);
  });

  test('a member holding the run role gets 202 and the run is theirs', async ({ request }) => {
    const callers = await ensureFixture(request);
    const { headers, tokenId } = await mintToken(request, callers.runner);

    const res = await fire(request, GATED_WD, headers);

    expect(res.status(), await res.text()).toBe(202);
    const { runId } = (await res.json()) as { runId: string };
    expect(await initiatorOf(request, runId)).toBe(callers.runner.uid);
    // The engine's own records of the firing name the token too (#1736).
    const audit = await request.get(`/api/processes/${runId}/audit`, { headers: apiKeyHeaders() });
    expect(audit.status(), await audit.text()).toBe(200);
    const { events } = (await audit.json()) as {
      events: Array<{ action: string; actorId: string; actorType: string; tokenId?: string }>;
    };
    const asToken = { actorId: callers.runner.uid, actorType: 'pat', tokenId };
    for (const action of ['instance.created', 'instance.started']) {
      expect(events.find((event) => event.action === action), action).toMatchObject(asToken);
    }
  });

  test('a token restricted to another workspace gets 403 even though its user holds the run role', async ({ request }) => {
    const callers = await ensureFixture(request);
    const elsewhere = `${ORG_HANDLE}-runner-home`;
    await seedPostgresPersonalNamespace(elsewhere, callers.runner.uid, 'Webhook Runner Home');
    const { headers } = await mintToken(request, callers.runner, elsewhere);

    const res = await fire(request, GATED_WD, headers);

    expect(res.status(), await res.text()).toBe(403);
  });

  test('a member session fires an open workflow as that user', async ({ request }) => {
    const callers = await ensureFixture(request);

    const res = await fire(request, OPEN_WD, sessionCookieHeaders(callers.noRole));

    expect(res.status(), await res.text()).toBe(202);
    const { runId } = (await res.json()) as { runId: string };
    expect(await initiatorOf(request, runId)).toBe(callers.noRole.uid);
  });

  test('PLATFORM_API_KEY still bypasses the run gate and records the webhook', async ({ request }) => {
    await ensureFixture(request);

    const res = await fire(request, GATED_WD, apiKeyHeaders());

    expect(res.status(), await res.text()).toBe(202);
    const { runId } = (await res.json()) as { runId: string };
    expect(await initiatorOf(request, runId)).toBe('webhook');
  });
});
