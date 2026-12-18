import { randomUUID } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import { PostgresNamespaceSecretsRepository, createPostgresClient } from '@mediforce/platform-infra';
import { test, expect } from '../helpers/test-fixtures';
import { createTestUser, signInAndGetSessionCookie } from '../helpers/emulator';
import { seedPostgresOrganizationNamespace } from '../helpers/postgres-seed';
import { EVALUATION_WORKSPACE, seedEvaluationWorkspace } from '../helpers/evaluation-workspace';
import { scriptOpenRouter } from '../helpers/mock-openrouter-server';
import {
  TEST_ORG_HANDLE,
  TEST_USER_ID,
  apiKeyHeaders,
  sessionCookieHeaders,
  setupMultiNamespaceCallers,
  type UserCaller,
} from '../helpers/multi-namespace';

/**
 * L3 API E2E for saved assistant conversations (#1940): every successful ask
 * on the four assistants saves the turn for its caller, and
 * `/api/assistant-conversations` lists, reads and deletes them — per user, per
 * workspace. The model is the scripted mock OpenRouter.
 */

const WORKSPACE = EVALUATION_WORKSPACE;
const COLLEAGUE_EMAIL = 'conversations-colleague@mediforce.dev';
const COLLEAGUE_PASSWORD = 'conversations123456';

const canvas = {
  steps: [
    { id: 'start', name: 'Start', type: 'creation', executor: 'human' },
    { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
  ],
  transitions: [{ from: 'start', to: 'done' }],
};

type Message = { role: 'user' | 'assistant'; content: string };

let owner: UserCaller;
let colleague: UserCaller;
let agentId: string;

/** One turn on the named assistant; returns the raw response. */
async function ask(
  request: APIRequestContext,
  headers: Record<string, string>,
  kind: 'workflow' | 'agent' | 'evaluation' | 'monitoring',
  messages: Message[],
  extra: Record<string, unknown> = {},
  namespace = WORKSPACE,
) {
  if (kind === 'workflow') {
    return request.post(`/api/workflow-assistant?namespace=${namespace}`, {
      headers,
      data: { messages, workflowDefinition: canvas, ...extra },
    });
  }
  if (kind === 'agent') {
    return request.post('/api/agent-assistant', { headers, data: { namespace, messages, ...extra } });
  }
  if (kind === 'evaluation') {
    return request.post('/api/evaluation/assistant', { headers, data: { namespace, agentId, messages, ...extra } });
  }
  return request.post('/api/workflow-monitoring/assistant', {
    headers,
    data: { namespace, workflowName: 'conversations-e2e', stepId: 'review', messages, ...extra },
  });
}

async function getConversation(request: APIRequestContext, headers: Record<string, string>, id: string, namespace = WORKSPACE) {
  return request.get(`/api/assistant-conversations/${id}?namespace=${namespace}`, { headers });
}

test.describe('assistant conversations — API E2E', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    await seedEvaluationWorkspace();
    owner = (await setupMultiNamespaceCallers()).member;

    const colleagueUid = await createTestUser(COLLEAGUE_EMAIL, COLLEAGUE_PASSWORD, 'Conversations Colleague');
    const { client } = createPostgresClient();
    try {
      await client`INSERT INTO workspace_members (workspace, uid, role, joined_at)
        VALUES (${WORKSPACE}, ${colleagueUid}, 'member', now()) ON CONFLICT (workspace, uid) DO NOTHING`;
    } finally {
      await client.end({ timeout: 5 });
    }
    colleague = { uid: colleagueUid, sessionCookie: await signInAndGetSessionCookie(COLLEAGUE_EMAIL, COLLEAGUE_PASSWORD) };

    const agentRes = await request.post('/api/agents', {
      headers: apiKeyHeaders(),
      data: {
        name: `Conversation grader ${randomUUID().slice(0, 8)}`,
        iconName: 'Bot',
        description: 'Grades adverse events',
        runtimeId: 'claude-code-agent',
        foundationModel: 'anthropic/claude-sonnet-4',
        systemPrompt: 'You grade adverse events by CTCAE v5.',
        inputDescription: 'Extracted AEs',
        outputDescription: 'Graded AEs',
        namespace: WORKSPACE,
      },
    });
    expect(agentRes.status(), await agentRes.text()).toBe(201);
    agentId = ((await agentRes.json()) as { agent: { id: string } }).agent.id;
  });

  test('a first turn creates a conversation and a second turn with its id appends to it', async ({ request }) => {
    const first = `Build me an intake workflow ${randomUUID()}`;
    await scriptOpenRouter(first, [{ content: 'Which data source?' }, { content: 'Done: EDC intake.' }]);

    const created = await ask(request, sessionCookieHeaders(owner), 'workflow', [{ role: 'user', content: first }], { workflowName: 'intake' });
    expect(created.status(), await created.text()).toBe(200);
    const { conversationId } = (await created.json()) as { conversationId?: string };
    expect(typeof conversationId).toBe('string');

    const thread: Message[] = [
      { role: 'user', content: first },
      { role: 'assistant', content: 'Which data source?' },
      { role: 'user', content: 'EDC' },
    ];
    const appended = await ask(request, sessionCookieHeaders(owner), 'workflow', thread, { workflowName: 'intake', conversationId });
    expect(appended.status(), await appended.text()).toBe(200);
    expect(((await appended.json()) as { conversationId?: string }).conversationId).toBe(conversationId);

    const read = await getConversation(request, sessionCookieHeaders(owner), conversationId!);
    expect(read.status(), await read.text()).toBe(200);
    expect(await read.json()).toMatchObject({
      conversation: {
        id: conversationId,
        kind: 'workflow',
        title: first,
        workflowName: 'intake',
        stepId: null,
        agentId: null,
        messages: [...thread, { role: 'assistant', content: 'Done: EDC intake.' }],
      },
    });
  });

  test('each assistant saves its own kind with the links it was given', async ({ request }) => {
    const expected = {
      agent: { workflowName: null, stepId: null, agentId: null },
      evaluation: { workflowName: null, stepId: null },
      monitoring: { workflowName: 'conversations-e2e', stepId: 'review', agentId: null },
    } as const;
    for (const kind of ['agent', 'evaluation', 'monitoring'] as const) {
      const question = `${kind} question ${randomUUID()}`;
      await scriptOpenRouter(question, [{ content: `${kind} answer` }]);
      const res = await ask(request, sessionCookieHeaders(owner), kind, [{ role: 'user', content: question }]);
      expect(res.status(), await res.text()).toBe(200);
      const { conversationId } = (await res.json()) as { conversationId?: string };
      const read = await getConversation(request, sessionCookieHeaders(owner), conversationId!);
      expect(await read.json()).toMatchObject({
        conversation: {
          kind,
          title: question,
          ...expected[kind],
          ...(kind === 'evaluation' ? { agentId } : {}),
          messages: [{ role: 'user', content: question }, { role: 'assistant', content: `${kind} answer` }],
        },
      });
    }
  });

  test('another user, another workspace or a failed turn never touches the row', async ({ request }) => {
    const question = `Who uses this agent? ${randomUUID()}`;
    await scriptOpenRouter(question, [{ content: 'Nobody yet.' }]);
    const created = await ask(request, sessionCookieHeaders(owner), 'evaluation', [{ role: 'user', content: question }]);
    const { conversationId } = (await created.json()) as { conversationId: string };
    const before = await (await getConversation(request, sessionCookieHeaders(owner), conversationId)).json();

    const thread: Message[] = [
      { role: 'user', content: question },
      { role: 'assistant', content: 'Nobody yet.' },
      { role: 'user', content: 'Overwrite it' },
    ];
    // The colleague shares the workspace but not the conversation.
    expect((await ask(request, sessionCookieHeaders(colleague), 'evaluation', thread, { conversationId })).status()).toBe(404);
    expect((await getConversation(request, sessionCookieHeaders(colleague), conversationId)).status()).toBe(404);
    expect((await request.delete(`/api/assistant-conversations/${conversationId}?namespace=${WORKSPACE}`, {
      headers: sessionCookieHeaders(colleague),
    })).status()).toBe(404);
    // The owner, naming it from another workspace they belong to.
    expect((await ask(request, sessionCookieHeaders(owner), 'agent', thread, { conversationId }, TEST_ORG_HANDLE)).status()).toBe(404);
    // Another assistant's kind.
    expect((await ask(request, sessionCookieHeaders(owner), 'agent', thread, { conversationId })).status()).toBe(404);
    // A turn that fails after the conversation check: the agent does not exist.
    const failed = await request.post('/api/evaluation/assistant', {
      headers: sessionCookieHeaders(owner),
      data: { namespace: WORKSPACE, agentId: 'no-such-agent', messages: thread, conversationId },
    });
    expect(failed.ok()).toBe(false);
    // The system API key has no user to save for.
    expect((await ask(request, apiKeyHeaders(), 'evaluation', thread, { conversationId })).status()).toBe(404);

    expect(await (await getConversation(request, sessionCookieHeaders(owner), conversationId)).json()).toEqual(before);
  });

  test('an API-key turn succeeds and saves nothing', async ({ request }) => {
    const question = `Anonymous question ${randomUUID()}`;
    await scriptOpenRouter(question, [{ content: 'Answer.' }]);
    const res = await ask(request, apiKeyHeaders(), 'agent', [{ role: 'user', content: question }]);
    expect(res.status(), await res.text()).toBe(200);
    expect((await res.json()) as Record<string, unknown>).not.toHaveProperty('conversationId');
  });

  test('list is the caller\'s own, newest first, narrowed by kind and links', async ({ request }) => {
    const list = async (headers: Record<string, string>, query: string) => {
      const res = await request.get(`/api/assistant-conversations?namespace=${WORKSPACE}${query}`, { headers });
      expect(res.status(), await res.text()).toBe(200);
      return (await res.json()) as { conversations: Array<Record<string, unknown>>; nextCursor?: string };
    };

    const all = await list(sessionCookieHeaders(owner), '');
    expect(all.conversations.length).toBeGreaterThanOrEqual(5);
    const updated = all.conversations.map((conversation) => conversation.updatedAt as string);
    expect(updated).toEqual([...updated].sort().reverse());
    expect(all.conversations[0]).not.toHaveProperty('messages');

    const monitoring = await list(sessionCookieHeaders(owner), '&kind=monitoring&workflowName=conversations-e2e&stepId=review');
    expect(monitoring.conversations.length).toBeGreaterThanOrEqual(1);
    expect(monitoring.conversations.every((conversation) => conversation.kind === 'monitoring' && conversation.stepId === 'review')).toBe(true);

    const byAgent = await list(sessionCookieHeaders(owner), `&agentId=${agentId}`);
    expect(byAgent.conversations.length).toBe(2);
    expect(byAgent.conversations.every((conversation) => conversation.kind === 'evaluation')).toBe(true);

    const firstPage = await list(sessionCookieHeaders(owner), '&limit=2');
    expect(firstPage.conversations).toHaveLength(2);
    const secondPage = await list(sessionCookieHeaders(owner), `&limit=2&cursor=${encodeURIComponent(firstPage.nextCursor!)}`);
    expect(secondPage.conversations[0]?.id).toBe(all.conversations[2]?.id);

    expect((await list(sessionCookieHeaders(colleague), '')).conversations).toEqual([]);
  });

  test('delete removes the row', async ({ request }) => {
    const question = `Short-lived ${randomUUID()}`;
    await scriptOpenRouter(question, [{ content: 'Bye.' }]);
    const created = await ask(request, sessionCookieHeaders(owner), 'agent', [{ role: 'user', content: question }]);
    const { conversationId } = (await created.json()) as { conversationId: string };

    const removed = await request.delete(`/api/assistant-conversations/${conversationId}?namespace=${WORKSPACE}`, {
      headers: sessionCookieHeaders(owner),
    });
    expect(removed.status(), await removed.text()).toBe(200);
    expect((await getConversation(request, sessionCookieHeaders(owner), conversationId)).status()).toBe(404);
  });

  test('an Agent Assistant conversation links to the agent its first proposal names, once', async ({ request }) => {
    const question = `Which agent grades AEs? ${randomUUID()}`;
    await scriptOpenRouter(question, [
      { content: 'Tell me more.' },
      { toolCalls: [{ name: 'propose_agent_match', arguments: { agentId, rationale: 'It grades AEs.' } }] },
      { content: 'Use the grader.' },
    ]);
    const created = await ask(request, sessionCookieHeaders(owner), 'agent', [{ role: 'user', content: question }]);
    expect(created.status(), await created.text()).toBe(200);
    const { conversationId } = (await created.json()) as { conversationId: string };
    const linked = async () => ((await (await getConversation(request, sessionCookieHeaders(owner), conversationId)).json()) as {
      conversation: { agentId: string | null };
    }).conversation.agentId;
    expect(await linked()).toBeNull();

    const thread: Message[] = [
      { role: 'user', content: question },
      { role: 'assistant', content: 'Tell me more.' },
      { role: 'user', content: 'CTCAE v5' },
    ];
    const followUp = await ask(request, sessionCookieHeaders(owner), 'agent', thread, { conversationId });
    expect(followUp.status(), await followUp.text()).toBe(200);
    expect(await linked()).toBe(agentId);

    const res = await request.get(`/api/assistant-conversations?namespace=${WORKSPACE}&kind=agent&agentId=${agentId}`, {
      headers: sessionCookieHeaders(owner),
    });
    const { conversations } = (await res.json()) as { conversations: Array<{ id: string }> };
    expect(conversations.map((conversation) => conversation.id)).toEqual([conversationId]);
  });

  test('link fills a new workflow or agent link once, on the caller\'s own conversation of that kind', async ({ request }) => {
    const link = (headers: Record<string, string>, id: string, data: Record<string, unknown>) =>
      request.patch(`/api/assistant-conversations/${id}?namespace=${WORKSPACE}`, { headers, data });

    // A workflow built on the new-workflow canvas has no name until it is saved.
    const build = `Build a new SAE workflow ${randomUUID()}`;
    await scriptOpenRouter(build, [{ content: 'Built it.' }]);
    const built = await ask(request, sessionCookieHeaders(owner), 'workflow', [{ role: 'user', content: build }]);
    const workflowConversation = ((await built.json()) as { conversationId: string }).conversationId;
    expect((await link(sessionCookieHeaders(colleague), workflowConversation, { workflowName: 'sae-intake' })).status()).toBe(404);
    expect((await link(sessionCookieHeaders(owner), workflowConversation, { agentId })).status()).toBe(400);
    const linked = await link(sessionCookieHeaders(owner), workflowConversation, { workflowName: 'sae-intake' });
    expect(linked.status(), await linked.text()).toBe(200);
    expect(await linked.json()).toMatchObject({ conversation: { id: workflowConversation, workflowName: 'sae-intake' } });
    expect((await link(sessionCookieHeaders(owner), workflowConversation, { workflowName: 'other' })).status()).toBe(409);
    expect((await link(sessionCookieHeaders(owner), workflowConversation, { workflowName: 'sae-intake' })).status()).toBe(200);

    // An agent the Agent Assistant proposed is created in the browser after the turn.
    const design = `Design a narrative writer ${randomUUID()}`;
    await scriptOpenRouter(design, [{ content: 'Here is the proposal.' }]);
    const designed = await ask(request, sessionCookieHeaders(owner), 'agent', [{ role: 'user', content: design }]);
    const agentConversation = ((await designed.json()) as { conversationId: string }).conversationId;
    expect((await link(sessionCookieHeaders(owner), agentConversation, { workflowName: 'sae-intake' })).status()).toBe(400);
    const agentLinked = await link(sessionCookieHeaders(owner), agentConversation, { agentId });
    expect(agentLinked.status(), await agentLinked.text()).toBe(200);
    expect(await agentLinked.json()).toMatchObject({ conversation: { agentId, workflowName: null } });
  });

  test('a continued workflow turn fills the workflow the conversation had none for', async ({ request }) => {
    const first = `Draft a workflow ${randomUUID()}`;
    await scriptOpenRouter(first, [{ content: 'Drafted.' }, { content: 'Renamed.' }]);
    const created = await ask(request, sessionCookieHeaders(owner), 'workflow', [{ role: 'user', content: first }]);
    const { conversationId } = (await created.json()) as { conversationId: string };
    const thread: Message[] = [
      { role: 'user', content: first },
      { role: 'assistant', content: 'Drafted.' },
      { role: 'user', content: 'Rename a step' },
    ];
    const continued = await ask(request, sessionCookieHeaders(owner), 'workflow', thread, { workflowName: 'drafted', conversationId });
    expect(continued.status(), await continued.text()).toBe(200);
    expect(await (await getConversation(request, sessionCookieHeaders(owner), conversationId)).json())
      .toMatchObject({ conversation: { workflowName: 'drafted' } });
  });

  test('deleting the workspace removes its conversations', async ({ request }) => {
    const handle = `conversations-${randomUUID().slice(0, 8)}`;
    await seedPostgresOrganizationNamespace(handle, TEST_USER_ID, 'Conversations Delete E2E');
    const { client, db } = createPostgresClient();
    try {
      await new PostgresNamespaceSecretsRepository(db).upsertSecret(handle, 'OPENROUTER_API_KEY', 'sk-mock-openrouter');
      const question = `Doomed ${randomUUID()}`;
      await scriptOpenRouter(question, [{ content: 'Soon gone.' }]);
      const created = await ask(request, sessionCookieHeaders(owner), 'agent', [{ role: 'user', content: question }], {}, handle);
      expect(created.status(), await created.text()).toBe(200);

      const count = async () => (await client`SELECT count(*)::int AS n FROM assistant_conversations WHERE workspace = ${handle}`)[0]?.n as number;
      expect(await count()).toBe(1);
      const deleted = await request.delete(`/api/namespaces/${handle}`, { headers: apiKeyHeaders() });
      expect(deleted.ok(), await deleted.text()).toBe(true);
      expect(await count()).toBe(0);
    } finally {
      await client.end({ timeout: 5 });
    }
  });
});
