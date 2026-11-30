import type { APIRequestContext } from '@playwright/test';
import { z } from 'zod';
import { test, expect } from '../helpers/test-fixtures';
import { pollUntil } from '../helpers/poll-until';
import { seedOutputFiles } from '../helpers/seed-output-files';
import { AUTH_HEADERS, JSON_HEADERS, agentStepWorkflow, startRun } from '../helpers/agent-step-runs';
import { sessionCookieHeaders, setupMultiNamespaceCallers } from '../helpers/multi-namespace';
import { GetTaskContextOutputSchema, type GetTaskContextOutput } from '@mediforce/platform-api/contract';

/**
 * L3 API E2E for `GET /api/tasks/:taskId/context` (#1731) — the one read a
 * headless caller needs to decide a task: previous step output, agent output,
 * files, and the JSON Schema of the completion payload.
 */

async function openTask(request: APIRequestContext, runId: string, stepId: string): Promise<{ id: string }> {
  return pollUntil(
    async () => {
      const res = await request.get(`/api/tasks?instanceId=${runId}`, { headers: AUTH_HEADERS });
      if (res.status() !== 200) return null;
      const { tasks } = (await res.json()) as { tasks: Array<{ id: string; stepId: string; status: string }> };
      return tasks.find((task) => task.stepId === stepId && task.status !== 'completed') ?? null;
    },
    { description: `open task on ${stepId} in ${runId}` },
  );
}

async function getContext(request: APIRequestContext, taskId: string): Promise<GetTaskContextOutput> {
  const res = await request.get(`/api/tasks/${taskId}/context`, { headers: AUTH_HEADERS });
  expect(res.status(), await res.text()).toBe(200);
  return GetTaskContextOutputSchema.parse(await res.json());
}

/** Read the advertised JSON Schema the way a headless caller would — from
 *  the wire — and check a payload against it. */
function satisfiesCompletion(context: GetTaskContextOutput, payload: unknown): boolean {
  return z.fromJSONSchema(context.completion!.schema as never).safeParse(payload).success;
}

/** The `verdict` consts an anyOf-of-verdicts completion schema allows. */
function verdictKeys(schema: Record<string, unknown>): string[] {
  const variants = (schema.anyOf as Array<{ properties: { verdict: { const: string } } }> | undefined) ?? [schema as never];
  return variants.map((variant) => variant.properties.verdict.const);
}

test.describe('GET /api/tasks/[taskId]/context — API E2E', () => {
  test('a human step after an agent step carries that step\'s output and its verdicts', async ({ request }) => {
    const workflowName = `e2e-task-context-human-${Date.now()}`;
    const runId = await startRun(request, {
      name: workflowName,
      title: workflowName,
      steps: [
        { id: 'grade-aes', name: 'Grade adverse events', type: 'creation', executor: 'agent', autonomyLevel: 'L2' },
        {
          id: 'sign-off',
          name: 'Sign off',
          type: 'review',
          executor: 'human',
          allowedRoles: ['operator'],
          verdicts: { accept: { target: 'done' }, reject: { target: 'done' } },
          comment: { requiredForVerdicts: ['reject'] },
        },
        { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
      ],
      transitions: [{ from: 'grade-aes', to: 'sign-off' }],
    });
    const task = await openTask(request, runId, 'sign-off');

    const context = await getContext(request, task.id);

    expect(context.run.id).toBe(runId);
    expect(context.task.allowedRoles).toEqual(expect.arrayContaining(['operator']));
    expect(context.previousStepOutput?.stepId).toBe('grade-aes');
    expect(context.previousStepOutput?.output).toMatchObject({ mock: true });
    expect(context.agentOutput).toBeNull();
    expect(context.completion?.kind).toBe('verdict');
    expect(verdictKeys(context.completion!.schema).sort()).toEqual(['accept', 'reject']);
    expect(satisfiesCompletion(context, { kind: 'verdict', verdict: 'reject' })).toBe(false);

    const payload = { kind: 'verdict', verdict: 'reject', comment: 'Grade 3 event missing' };
    expect(satisfiesCompletion(context, payload)).toBe(true);
    const completeRes = await request.post(`/api/tasks/${task.id}/complete`, {
      headers: JSON_HEADERS,
      data: payload,
    });
    expect(completeRes.status(), await completeRes.text()).toBe(200);
    expect((await getContext(request, task.id)).completion).toBeNull();
  });

  test('an L3 review carries the agent output and its files, and a payload valid against completion completes it', async ({ request }) => {
    const workflowName = `e2e-task-context-l3-${Date.now()}`;
    const runId = await startRun(request, agentStepWorkflow(workflowName, { autonomyLevel: 'L3', allowedRoles: ['operator'] }));
    const task = await openTask(request, runId, 'grade-aes');
    await seedOutputFiles(workflowName, runId, {
      'grade-aes': { 'result.json': '{"mock":true}', 'grades.csv': 'subject,grade\nS-001,3\n' },
    });

    const context = await getContext(request, task.id);

    expect(context.agentOutput).toMatchObject({ result: { mock: true }, model: 'mock-agent' });
    expect(context.agentOutput?.agentRunId).toEqual(expect.any(String));
    expect(context.files).toEqual([expect.objectContaining({
      source: 'output',
      stepId: 'grade-aes',
      name: 'grades.csv',
      downloadPath: `/api/runs/${runId}/files/.mediforce/output/grade-aes/grades.csv`,
    })]);
    const download = await request.get(context.files[0]!.downloadPath, { headers: AUTH_HEADERS });
    expect(download.status()).toBe(200);

    expect(context.completion?.kind).toBe('verdict');
    const payload = { kind: 'verdict', verdict: 'approve' };
    expect(satisfiesCompletion(context, payload)).toBe(true);
    const completeRes = await request.post(`/api/tasks/${task.id}/complete`, {
      headers: JSON_HEADERS,
      data: payload,
    });
    expect(completeRes.status(), await completeRes.text()).toBe(200);
  });

  test('an upload task\'s completion reflects minFiles, maxFiles and acceptedTypes', async ({ request }) => {
    const workflowName = `e2e-task-context-upload-${Date.now()}`;
    const runId = await startRun(request, {
      name: workflowName,
      title: workflowName,
      steps: [
        {
          id: 'upload-labs',
          name: 'Upload lab results',
          type: 'creation',
          executor: 'human',
          allowedRoles: ['operator'],
          ui: { component: 'file-upload', config: { minFiles: 2, maxFiles: 4, acceptedTypes: ['.csv', 'application/pdf'] } },
        },
        { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
      ],
      transitions: [{ from: 'upload-labs', to: 'done' }],
    });
    const task = await openTask(request, runId, 'upload-labs');

    const context = await getContext(request, task.id);

    expect(context.completion?.kind).toBe('upload');
    const attachments = (context.completion!.schema.properties as Record<string, Record<string, unknown>>).attachments!;
    expect(attachments.minItems).toBe(2);
    expect(attachments.maxItems).toBe(4);
    const items = JSON.stringify(attachments.items);
    expect(items).toContain('[cC][sS][vV]$');
    expect(items).toContain('application/pdf');
  });

  test('a caller outside the run\'s workspace gets 404', async ({ request }) => {
    const callers = await setupMultiNamespaceCallers();
    const workflowName = `e2e-task-context-gate-${Date.now()}`;
    const runId = await startRun(request, agentStepWorkflow(workflowName, { autonomyLevel: 'L3' }));
    const task = await openTask(request, runId, 'grade-aes');

    const res = await request.get(`/api/tasks/${task.id}/context`, { headers: sessionCookieHeaders(callers.outsider) });

    expect(res.status()).toBe(404);
  });
});
