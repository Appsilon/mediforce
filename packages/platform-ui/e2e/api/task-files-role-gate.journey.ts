import type { APIRequestContext } from '@playwright/test';
import { uploadCompletionAttachment, type TaskAttachment } from '@mediforce/platform-core';
import { test, expect } from '../helpers/test-fixtures';
import { createTestUser, signInAndGetSessionCookie } from '../helpers/emulator';
import { seedPostgresOrganizationNamespace } from '../helpers/postgres-seed';
import { pollUntil } from '../helpers/poll-until';
import {
  apiKeyHeaders,
  sessionCookieHeaders,
  TEST_USER_ID,
  type UserCaller,
} from '../helpers/multi-namespace';

/**
 * API-level journey for the step role gate (ADR-0019) on a task's files and on
 * cowork finalize, and for the headless upload flow it guards: only a caller
 * who may act on the step may attach files to it, delete them, or finalize its
 * cowork session. Driven through real Postgres, middleware, session cookies and
 * a personal access token.
 *
 * Everything lives in a dedicated `files-gate-org` workspace. Runs are dry
 * runs, so the agent step after the upload is the deterministic mock and needs
 * no Docker. Serial for the same reason as `task-role-gate.journey.ts`: the
 * workflows and role grants are one shared, check-then-create fixture.
 */
const ORG_HANDLE = 'files-gate-org';
const STEP_ROLE = 'files-uploader';

const UPLOAD_WD = 'files-gate-upload';
const COWORK_WD = 'files-gate-cowork';

interface Persona {
  readonly email: string;
  readonly password: string;
  readonly grants: ReadonlyArray<{ role: string; workflowName: string | null }>;
}

const PERSONAS = {
  /** Plain member of the workspace, holding nothing. */
  noRole: {
    email: 'files-gate-none@mediforce.dev',
    password: 'filesgatenone123456',
    grants: [],
  },
  /** Holds the role the upload and cowork steps restrict action to. */
  uploader: {
    email: 'files-gate-uploader@mediforce.dev',
    password: 'filesgateuploader123456',
    grants: [{ role: STEP_ROLE, workflowName: null }],
  },
} as const satisfies Record<string, Persona>;

type Callers = Record<keyof typeof PERSONAS, UserCaller>;

let fixture: Promise<Callers> | null = null;

function ensureFixture(request: APIRequestContext): Promise<Callers> {
  fixture ??= buildFixture(request);
  return fixture;
}

const uploadWorkflow = {
  name: UPLOAD_WD,
  title: UPLOAD_WD,
  steps: [
    {
      id: 'upload',
      name: 'Upload',
      type: 'creation',
      executor: 'human',
      allowedRoles: [STEP_ROLE],
      ui: {
        component: 'file-upload',
        config: { acceptedTypes: ['text/csv'], minFiles: 1, maxFiles: 2 },
      },
    },
    { id: 'consume', name: 'Consume', type: 'creation', executor: 'agent', autonomyLevel: 'L4' },
    { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
  ],
  transitions: [
    { from: 'upload', to: 'consume' },
    { from: 'consume', to: 'done' },
  ],
};

const coworkWorkflow = {
  name: COWORK_WD,
  title: COWORK_WD,
  steps: [
    {
      id: 'draft',
      name: 'Draft',
      type: 'creation',
      executor: 'cowork',
      allowedRoles: [STEP_ROLE],
      cowork: { agent: 'chat', systemPrompt: 'Draft the plan.' },
    },
    { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
  ],
  transitions: [{ from: 'draft', to: 'done' }],
};

async function registerWorkflow(
  request: APIRequestContext,
  definition: { readonly name: string },
): Promise<void> {
  const existing = await request.get(
    `/api/workflow-definitions/${definition.name}?namespace=${ORG_HANDLE}`,
    { headers: apiKeyHeaders() },
  );
  if (existing.status() === 200) return;

  const res = await request.post(
    `/api/workflow-definitions?namespace=${ORG_HANDLE}`,
    { headers: apiKeyHeaders(), data: definition },
  );
  expect(res.status(), await res.text()).toBe(201);
}

async function startRun(request: APIRequestContext, workflowName: string): Promise<string> {
  const triggered = await request.post('/api/processes', {
    headers: apiKeyHeaders(),
    data: {
      namespace: ORG_HANDLE,
      definitionName: workflowName,
      triggeredBy: 'files-gate-journey',
      triggerName: 'Start',
      dryRun: true,
    },
  });
  expect(triggered.status(), await triggered.text()).toBe(201);
  const { run } = (await triggered.json()) as { run: { id: string } };
  return run.id;
}

/** Start an upload run and return its waiting `upload` task. */
async function startUploadTask(request: APIRequestContext): Promise<{ runId: string; taskId: string }> {
  const runId = await startRun(request, UPLOAD_WD);
  const taskId = await pollUntil(
    async () => {
      const res = await request.get(`/api/tasks?instanceId=${runId}`, { headers: apiKeyHeaders() });
      if (res.status() !== 200) return null;
      const { tasks } = (await res.json()) as { tasks: Array<{ id: string; stepId: string }> };
      return tasks.find((candidate) => candidate.stepId === 'upload')?.id ?? null;
    },
    { description: `the upload task of run ${runId}` },
  );
  return { runId, taskId };
}

/** Start a cowork run and return the session the auto-runner opened for it. */
async function startCoworkSession(request: APIRequestContext): Promise<string> {
  const runId = await startRun(request, COWORK_WD);
  return pollUntil(
    async () => {
      const res = await request.get(`/api/cowork/by-instance/${runId}`, { headers: apiKeyHeaders() });
      if (res.status() !== 200) return null;
      return ((await res.json()) as { id: string }).id;
    },
    { description: `the cowork session of run ${runId}` },
  );
}

function upload(
  request: APIRequestContext,
  taskId: string,
  headers: Record<string, string>,
  name = 'ae.csv',
) {
  // Drop the shared helpers' JSON Content-Type so Playwright sets the
  // multipart boundary itself.
  const authOnly = Object.fromEntries(
    Object.entries(headers).filter(([header]) => header !== 'Content-Type'),
  );
  return request.post(`/api/tasks/${taskId}/attachments`, {
    headers: authOnly,
    multipart: {
      file: { name, mimeType: 'text/csv', buffer: Buffer.from('drug,grade\naspirin,2\n') },
    },
  });
}

async function attachmentOf(res: { json: () => Promise<unknown> }): Promise<TaskAttachment> {
  return ((await res.json()) as { attachment: TaskAttachment }).attachment;
}

async function mintToken(request: APIRequestContext, caller: UserCaller): Promise<Record<string, string>> {
  const res = await request.post('/api/tokens', {
    headers: sessionCookieHeaders(caller),
    data: { name: `files gate ${Date.now()}` },
  });
  expect(res.status(), await res.text()).toBe(201);
  const { plaintext } = (await res.json()) as { plaintext: string };
  return { Authorization: `Bearer ${plaintext}` };
}

async function buildFixture(request: APIRequestContext): Promise<Callers> {
  await seedPostgresOrganizationNamespace(ORG_HANDLE, TEST_USER_ID, 'Files Gate Org');
  await registerWorkflow(request, uploadWorkflow);
  await registerWorkflow(request, coworkWorkflow);

  const callers = {} as Callers;
  for (const [key, persona] of Object.entries(PERSONAS)) {
    const uid = await createTestUser(persona.email, persona.password, key);
    const invited = await request.post('/api/users/invite', {
      headers: apiKeyHeaders(),
      data: { email: persona.email, namespaceHandle: ORG_HANDLE, role: 'member' },
    });
    expect(invited.status(), await invited.text()).toBe(201);

    const granted = await request.put(
      `/api/namespaces/${ORG_HANDLE}/members/${uid}/roles`,
      { headers: apiKeyHeaders(), data: { grants: persona.grants } },
    );
    expect(granted.status(), await granted.text()).toBe(200);

    callers[key as keyof typeof PERSONAS] = {
      uid,
      sessionCookie: await signInAndGetSessionCookie(persona.email, persona.password),
    };
  }
  return callers;
}

test.describe.configure({ mode: 'serial' });

test.describe('Step role gate on task files and cowork finalize — API E2E', () => {
  test('upload: a member without the step role gets 403, a holder uploads', async ({ request }) => {
    const callers = await ensureFixture(request);
    const { taskId } = await startUploadTask(request);

    const refused = await upload(request, taskId, sessionCookieHeaders(callers.noRole));
    expect(refused.status(), await refused.text()).toBe(403);
    expect(((await refused.json()) as { error: { message: string } }).error.message).toContain(STEP_ROLE);

    const allowed = await upload(request, taskId, sessionCookieHeaders(callers.uploader));
    expect(allowed.status(), await allowed.text()).toBe(201);

    const listed = await request.get(`/api/tasks/${taskId}/attachments`, { headers: apiKeyHeaders() });
    const { attachments } = (await listed.json()) as { attachments: TaskAttachment[] };
    expect(attachments).toHaveLength(1);
  });

  test('delete: a member without the step role gets 403, a holder deletes', async ({ request }) => {
    const callers = await ensureFixture(request);
    const { taskId } = await startUploadTask(request);
    const uploaded = await upload(request, taskId, sessionCookieHeaders(callers.uploader));
    expect(uploaded.status(), await uploaded.text()).toBe(201);
    const attachment = await attachmentOf(uploaded);

    const refused = await request.delete(`/api/attachments/${attachment.id}`, {
      headers: sessionCookieHeaders(callers.noRole),
    });
    expect(refused.status(), await refused.text()).toBe(403);

    const allowed = await request.delete(`/api/attachments/${attachment.id}`, {
      headers: sessionCookieHeaders(callers.uploader),
    });
    expect(allowed.status(), await allowed.text()).toBe(200);
  });

  test('upload is refused once another user has claimed the task', async ({ request }) => {
    const callers = await ensureFixture(request);
    const { taskId } = await startUploadTask(request);

    const claimed = await request.post(`/api/tasks/${taskId}/claim`, {
      headers: sessionCookieHeaders(callers.uploader),
    });
    expect(claimed.status(), await claimed.text()).toBe(200);

    const res = await upload(request, taskId, sessionCookieHeaders(callers.noRole));
    expect(res.status(), await res.text()).toBe(403);
    expect(((await res.json()) as { error: { message: string } }).error.message).toBe(
      'Task is claimed by another user',
    );
  });

  test('cowork finalize: a member without the step role gets 403, a holder finalizes', async ({
    request,
  }) => {
    const callers = await ensureFixture(request);
    const sessionId = await startCoworkSession(request);

    const refused = await request.post(`/api/cowork/${sessionId}/finalize`, {
      headers: sessionCookieHeaders(callers.noRole),
      data: { artifact: { plan: 'A' } },
    });
    expect(refused.status(), await refused.text()).toBe(403);

    const session = await request.get(`/api/cowork/${sessionId}`, { headers: apiKeyHeaders() });
    expect(((await session.json()) as { status: string }).status).toBe('active');

    const allowed = await request.post(`/api/cowork/${sessionId}/finalize`, {
      headers: sessionCookieHeaders(callers.uploader),
      data: { artifact: { plan: 'A' } },
    });
    expect(allowed.status(), await allowed.text()).toBe(200);
    const body = (await allowed.json()) as { resolvedStepId: string };
    expect(body.resolvedStepId).toBe('draft');
  });

  test('headless: a PAT uploads and completes, and the next step receives the files', async ({
    request,
  }) => {
    const callers = await ensureFixture(request);
    const token = await mintToken(request, callers.uploader);
    const { runId, taskId } = await startUploadTask(request);

    const uploaded = await upload(request, taskId, token);
    expect(uploaded.status(), await uploaded.text()).toBe(201);
    const attachment = await attachmentOf(uploaded);
    const descriptor = uploadCompletionAttachment(attachment, `/api/attachments/${attachment.id}/blob`);

    const completed = await request.post(`/api/tasks/${taskId}/complete`, {
      headers: token,
      data: { kind: 'upload', attachments: [descriptor] },
    });
    expect(completed.status(), await completed.text()).toBe(200);
    const { task } = (await completed.json()) as { task: { status: string } };
    expect(task.status).toBe('completed');

    const run = await pollUntil(
      async () => {
        const res = await request.get(`/api/runs/${runId}`, { headers: apiKeyHeaders() });
        if (res.status() !== 200) return null;
        const body = (await res.json()) as { status: string; error: string | null };
        return body.status === 'completed' || body.status === 'failed' ? body : null;
      },
      { description: `run ${runId} to reach a terminal status` },
    );
    expect(run.status, run.error ?? '').toBe('completed');

    const auditRes = await request.get(`/api/processes/${runId}/audit`, { headers: apiKeyHeaders() });
    expect(auditRes.status(), await auditRes.text()).toBe(200);
    const { events } = (await auditRes.json()) as {
      events: Array<{ action: string; stepId?: string; inputSnapshot: Record<string, unknown> }>;
    };
    const started = events.find(
      (event) => event.action === 'agent.step.started' && event.stepId === 'consume',
    );
    expect(started?.inputSnapshot).toMatchObject({ files: [expect.objectContaining(descriptor)] });
  });
});
