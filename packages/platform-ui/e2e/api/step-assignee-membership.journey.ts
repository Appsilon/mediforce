import type { APIRequestContext } from '@playwright/test';
import { test, expect } from '../helpers/test-fixtures';
import { pollUntil } from '../helpers/poll-until';
import { AUTH_HEADERS, agentStepWorkflow, startRun } from '../helpers/agent-step-runs';
import {
  OUTSIDER_EMAIL,
  TEST_USER_EMAIL,
  TEST_USER_ID,
  setupMultiNamespaceCallers,
} from '../helpers/multi-namespace';

/**
 * L3 API E2E for #1481: a step's `assignedTo` that names a real user who is not
 * a member of the run's workspace is treated like an address nobody holds. The
 * task is not pinned to the outsider — it stays pending for the step's role —
 * and `task.assignee_unresolved` is audited.
 *
 * Both task-creating paths: a human step reached through the engine, and an
 * agent step's L3 review task. Runs live in the shared `test` workspace; the
 * outsider (`outsider@mediforce.dev`) is a member of `other` only.
 */

interface Task {
  readonly id: string;
  readonly stepId: string;
  readonly assignedUserId: string | null;
  readonly status: string;
}

interface AuditEvent {
  readonly action: string;
  readonly entityId: string;
  readonly inputSnapshot: Record<string, unknown>;
}

function humanStepWorkflow(name: string): Record<string, unknown> {
  return {
    name,
    title: name,
    triggerInput: [{ name: 'assignee', type: 'string', required: true }],
    steps: [
      { id: 'grade-aes', name: 'Grade adverse events', type: 'creation', executor: 'agent', autonomyLevel: 'L2' },
      {
        id: 'sign-off',
        name: 'Sign off',
        type: 'review',
        executor: 'human',
        allowedRoles: ['operator'],
        assignedTo: '${triggerPayload.assignee}',
        verdicts: { accept: { target: 'done' } },
      },
      { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
    ],
    transitions: [{ from: 'grade-aes', to: 'sign-off' }],
  };
}

function reviewStepWorkflow(name: string): Record<string, unknown> {
  return {
    ...agentStepWorkflow(name, {
      autonomyLevel: 'L3',
      allowedRoles: ['operator'],
      assignedTo: '${triggerPayload.assignee}',
    }),
    triggerInput: [{ name: 'assignee', type: 'string', required: true }],
  };
}

async function openTask(request: APIRequestContext, runId: string, stepId: string): Promise<Task> {
  return pollUntil(
    async () => {
      const res = await request.get(`/api/tasks?instanceId=${runId}`, { headers: AUTH_HEADERS });
      if (res.status() !== 200) return null;
      const { tasks } = (await res.json()) as { tasks: Task[] };
      return tasks.find((task) => task.stepId === stepId && task.status !== 'completed') ?? null;
    },
    { description: `open task on ${stepId} in ${runId}` },
  );
}

async function unresolvedEvents(request: APIRequestContext, runId: string): Promise<AuditEvent[]> {
  const res = await request.get(`/api/processes/${runId}/audit`, { headers: AUTH_HEADERS });
  expect(res.status(), await res.text()).toBe(200);
  const { events } = (await res.json()) as { events: AuditEvent[] };
  return events.filter((event) => event.action === 'task.assignee_unresolved');
}

const PATHS = [
  { label: 'human step', workflow: humanStepWorkflow, stepId: 'sign-off' },
  { label: 'L3 agent review', workflow: reviewStepWorkflow, stepId: 'grade-aes' },
] as const;

test.describe('Step assignee outside the run\'s workspace — API E2E', () => {
  test.beforeAll(async () => {
    await setupMultiNamespaceCallers();
  });

  for (const path of PATHS) {
    test(`${path.label}: an outsider assignee leaves the task pending for the role and is audited`, async ({ request }) => {
      const runId = await startRun(request, path.workflow(`e2e-assignee-outsider-${path.stepId}-${Date.now()}`), {
        assignee: OUTSIDER_EMAIL,
      });

      const task = await openTask(request, runId, path.stepId);

      expect(task.assignedUserId).toBeNull();
      expect(task.status).toBe('pending');
      const events = await unresolvedEvents(request, runId);
      expect(events).toHaveLength(1);
      expect(events[0]!.entityId).toBe(task.id);
      expect(events[0]!.inputSnapshot).toMatchObject({ assignedTo: OUTSIDER_EMAIL });
    });

    test(`${path.label}: a workspace member assignee is still pinned`, async ({ request }) => {
      const runId = await startRun(request, path.workflow(`e2e-assignee-member-${path.stepId}-${Date.now()}`), {
        assignee: TEST_USER_EMAIL,
      });

      const task = await openTask(request, runId, path.stepId);

      expect(task.assignedUserId).toBe(TEST_USER_ID);
      expect(task.status).toBe('claimed');
      expect(await unresolvedEvents(request, runId)).toHaveLength(0);
    });
  }
});
