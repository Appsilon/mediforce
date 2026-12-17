import { randomUUID } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import { PostgresNamespaceSecretsRepository, createPostgresClient } from '@mediforce/platform-infra';
import { test, expect } from '../helpers/test-fixtures';
import { createTestUser, signInAndGetSessionCookie } from '../helpers/emulator';
import { seedPostgresOrganizationNamespace } from '../helpers/postgres-seed';
import { apiKeyHeaders, sessionCookieHeaders, TEST_USER_ID, type UserCaller } from '../helpers/multi-namespace';
import { openRouterRequests, scriptOpenRouter } from '../helpers/mock-openrouter-server';

/**
 * API E2E for the Reasoning effort model setting (#1875): the effort a workspace
 * sets, or a member sets for themselves, reaches the OpenRouter request of the
 * Workflow Assistant's build and plan calls as `reasoning.effort`; `default`
 * sends no `reasoning` field.
 *
 * The model is the scripted mock OpenRouter. The workspace is this journey's
 * own, with a dummy `OPENROUTER_API_KEY`, so its settings never leak into
 * another journey's assistant calls.
 */
const WORKSPACE = 'reasoning-effort-e2e';
const MEMBER_EMAIL = 'reasoning-effort-member@mediforce.dev';
const MEMBER_PASSWORD = 'reasoningeffort123456';
const namespaceUrl = `/api/namespaces/${WORKSPACE}`;

const canvas = {
  steps: [
    { id: 'start', name: 'Start', type: 'creation', executor: 'human' },
    { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
  ],
  transitions: [{ from: 'start', to: 'done' }],
};

let member: UserCaller;

async function seedWorkspace(): Promise<void> {
  await seedPostgresOrganizationNamespace(WORKSPACE, TEST_USER_ID, 'Reasoning Effort E2E');
  const { client, db } = createPostgresClient();
  try {
    await new PostgresNamespaceSecretsRepository(db).upsertSecret(WORKSPACE, 'OPENROUTER_API_KEY', 'sk-mock-openrouter');
  } finally {
    await client.end({ timeout: 5 });
  }
}

async function setWorkspaceEffort(request: APIRequestContext, reasoningEffort: string): Promise<void> {
  const res = await request.patch(namespaceUrl, { headers: apiKeyHeaders(), data: { reasoningEffort } });
  expect(res.ok(), await res.text()).toBe(true);
}

/** Sends one build and one plan call opening with `question`; returns the `reasoning` field of each OpenRouter request. */
async function reasoningSent(request: APIRequestContext, headers: Record<string, string>, question: string): Promise<{ build: unknown[]; plan: unknown[] }> {
  const buildQuestion = `${question} build`;
  const planQuestion = `${question} plan`;
  await scriptOpenRouter(buildQuestion, [{ content: 'Nothing to change.' }]);
  await scriptOpenRouter(planQuestion, [{ content: '{"plan":[],"questions":[],"phases":[]}' }]);

  const build = await request.post(`/api/workflow-assistant?namespace=${WORKSPACE}`, {
    headers,
    data: { messages: [{ role: 'user', content: buildQuestion }], workflowDefinition: canvas },
  });
  expect(build.status(), await build.text()).toBe(200);
  const plan = await request.post(`/api/workflow-assistant/plan?namespace=${WORKSPACE}`, {
    headers,
    data: { messages: [{ role: 'user', content: planQuestion }], workflowDefinition: canvas },
  });
  expect(plan.status(), await plan.text()).toBe(200);

  const buildRequests = await openRouterRequests(buildQuestion);
  const planRequests = await openRouterRequests(planQuestion);
  expect(buildRequests.length).toBeGreaterThan(0);
  expect(planRequests.length).toBeGreaterThan(0);
  return { build: buildRequests.map((sent) => sent.reasoning), plan: planRequests.map((sent) => sent.reasoning) };
}

test.describe('Workflow Assistant reasoning effort — API E2E', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({ request }) => {
    await seedWorkspace();
    await createTestUser(MEMBER_EMAIL, MEMBER_PASSWORD, 'Reasoning Effort Member');
    const invite = await request.post('/api/users/invite', {
      headers: apiKeyHeaders(),
      data: { email: MEMBER_EMAIL, namespaceHandle: WORKSPACE, role: 'member' },
    });
    expect(invite.status(), await invite.text()).toBe(201);
    member = {
      uid: (await invite.json()).uid,
      sessionCookie: await signInAndGetSessionCookie(MEMBER_EMAIL, MEMBER_PASSWORD),
    };
  });

  test('the default effort sends no reasoning field', async ({ request }) => {
    await setWorkspaceEffort(request, 'default');
    const sent = await reasoningSent(request, apiKeyHeaders(), `Default effort ${randomUUID()}`);
    expect(sent.build).toEqual(sent.build.map(() => undefined));
    expect(sent.plan).toEqual([undefined]);
  });

  test('the workspace effort reaches the build and plan requests', async ({ request }) => {
    await setWorkspaceEffort(request, 'low');
    const sent = await reasoningSent(request, apiKeyHeaders(), `Workspace effort ${randomUUID()}`);
    expect(sent.build).toEqual(sent.build.map(() => ({ effort: 'low' })));
    expect(sent.plan).toEqual([{ effort: 'low' }]);
  });

  test('a member\'s own effort wins over the workspace\'s', async ({ request }) => {
    await setWorkspaceEffort(request, 'low');
    const override = await request.put(`${namespaceUrl}/model-settings`, {
      headers: sessionCookieHeaders(member),
      data: { reasoningEffort: 'high' },
    });
    expect(override.status(), await override.text()).toBe(200);

    const sent = await reasoningSent(request, sessionCookieHeaders(member), `Member effort ${randomUUID()}`);
    expect(sent.build).toEqual(sent.build.map(() => ({ effort: 'high' })));
    expect(sent.plan).toEqual([{ effort: 'high' }]);

    const clear = await request.put(`${namespaceUrl}/model-settings`, {
      headers: sessionCookieHeaders(member),
      data: { reasoningEffort: null },
    });
    expect(clear.status(), await clear.text()).toBe(200);
  });
});
