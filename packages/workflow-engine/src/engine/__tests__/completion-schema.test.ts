import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { CompleteHumanTaskPayloadSchema, type HumanTask } from '@mediforce/platform-core';
import { buildCompletionPayloadSchema } from '../completion-schema';
import { shapeCompletion } from '../complete-human-task';

function baseTask(overrides: Partial<HumanTask> = {}): HumanTask {
  return {
    id: 'task-1',
    processInstanceId: 'inst-1',
    stepId: 'step-1',
    assignedRole: 'reviewer',
    assignedUserId: null,
    status: 'pending',
    deadline: null,
    createdAt: '2026-05-26T00:00:00.000Z',
    updatedAt: '2026-05-26T00:00:00.000Z',
    completedAt: null,
    completionData: null,
    creationReason: 'human_executor',
    ...overrides,
  } as HumanTask;
}

const verdict = (key: string, requiresComment = false) => ({
  key,
  label: key,
  intent: 'neutral' as const,
  requiresComment,
});

const file = (name: string, type: string) => ({ name, size: 10, type });

/** What `POST /api/tasks/:taskId/complete` accepts: the core payload schema,
 *  then the engine's own checks. */
function engineAccepts(task: HumanTask, payload: unknown): boolean {
  const parsed = CompleteHumanTaskPayloadSchema.safeParse(payload);
  if (parsed.success === false) return false;
  try {
    shapeCompletion(task, parsed.data, 'user-1', '2026-05-26T00:00:00.000Z');
    return true;
  } catch {
    return false;
  }
}

/** The schema and the engine agree on every case, except where the schema
 *  follows the UI and asks for more than the engine checks (`ui-only`). */
function expectAccepted(task: HumanTask, payload: unknown): void {
  const parsed = buildCompletionPayloadSchema(task).safeParse(payload);
  expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
  expect(engineAccepts(task, payload)).toBe(true);
}

function expectRejected(task: HumanTask, payload: unknown, rule: 'engine' | 'ui-only' = 'engine'): void {
  expect(buildCompletionPayloadSchema(task).safeParse(payload).success).toBe(false);
  expect(engineAccepts(task, payload)).toBe(rule === 'ui-only');
}

describe('buildCompletionPayloadSchema', () => {
  describe('verdict', () => {
    it('defaults to approve / revise when the task declares no verdicts', () => {
      const task = baseTask();
      expectAccepted(task, { kind: 'verdict', verdict: 'approve' });
      expectAccepted(task, { kind: 'verdict', verdict: 'revise', comment: 'redo' });
      expectRejected(task, { kind: 'verdict', verdict: 'reject' });
    });

    it('narrows to the task verdicts and requires a comment where the verdict does', () => {
      const task = baseTask({ verdicts: [verdict('accept'), verdict('reject', true)] });
      expectAccepted(task, { kind: 'verdict', verdict: 'accept' });
      expectAccepted(task, { kind: 'verdict', verdict: 'reject', comment: 'missing data' });
      expectRejected(task, { kind: 'verdict', verdict: 'reject' });
      expectRejected(task, { kind: 'verdict', verdict: 'reject', comment: '   ' });
      expectRejected(task, { kind: 'verdict', verdict: 'approve' });
    });

    it('rejects a payload of another kind or with unknown keys', () => {
      const task = baseTask();
      expectRejected(task, { kind: 'params', paramValues: {} });
      expectRejected(task, { kind: 'verdict', verdict: 'approve', extra: true });
    });

    it('bounds selectedIndex by the options and requires a pick to approve a selection', () => {
      const task = baseTask({ selection: 1, options: [{ value: { a: 1 } }, { value: { a: 2 } }] });
      expectAccepted(task, { kind: 'verdict', verdict: 'approve', selectedIndex: 1 });
      expectAccepted(task, { kind: 'verdict', verdict: 'revise', comment: 'none fit' });
      expectRejected(task, { kind: 'verdict', verdict: 'approve' }, 'ui-only');
      expectRejected(task, { kind: 'verdict', verdict: 'approve', selectedIndex: 2 });
    });

    it('forbids selectedIndex when the task has no options', () => {
      expectRejected(baseTask(), { kind: 'verdict', verdict: 'approve', selectedIndex: 0 });
    });

    it('drops approve on an L3 review whose agent produced nothing', () => {
      const task = baseTask({
        creationReason: 'agent_review_l3',
        completionData: { reviewType: 'agent_output_review', agentOutput: { result: {} } },
      });
      expectRejected(task, { kind: 'verdict', verdict: 'approve' });
      expectAccepted(task, { kind: 'verdict', verdict: 'revise', comment: 'empty' });
    });

    it('keeps approve on an L3 review with a result', () => {
      const task = baseTask({
        creationReason: 'agent_review_l3',
        completionData: { reviewType: 'agent_output_review', agentOutput: { result: { grade: 2 } } },
      });
      expectAccepted(task, { kind: 'verdict', verdict: 'approve' });
    });
  });

  describe('params', () => {
    const task = baseTask({
      params: [
        { name: 'site', type: 'string', required: true },
        { name: 'count', type: 'number', required: false },
        { name: 'urgent', type: 'boolean', required: false },
        { name: 'tags', type: 'multiselect', required: false },
      ],
    });

    it('requires the required params and types the values the form sends', () => {
      expectAccepted(task, { kind: 'params', paramValues: { site: 'S-01', count: 3, urgent: true, tags: ['a'] } });
      expectAccepted(task, { kind: 'params', paramValues: { site: 'S-01' } });
      expectRejected(task, { kind: 'params', paramValues: { count: 3 } }, 'ui-only');
      expectRejected(task, { kind: 'params', paramValues: { site: '' } }, 'ui-only');
      expectRejected(task, { kind: 'params', paramValues: { site: 'S-01', count: '3' } }, 'ui-only');
    });

    it('types select, datetime and object params as the strings the form sends', () => {
      const typed = baseTask({
        params: [
          { name: 'arm', type: 'select', required: true, options: ['A', 'B'] },
          { name: 'visitAt', type: 'datetime', required: false },
          { name: 'extra', type: 'object', required: false },
        ],
      });
      expectAccepted(typed, {
        kind: 'params',
        paramValues: { arm: 'B', visitAt: '2026-06-18T09:15:00.000Z', extra: '{"a":1}' },
      });
      expectRejected(typed, { kind: 'params', paramValues: { arm: 'C' } }, 'ui-only');
      expectRejected(typed, { kind: 'params', paramValues: { arm: 1 } }, 'ui-only');
      expectRejected(typed, { kind: 'params', paramValues: { arm: 'A', visitAt: 1750237200000 } }, 'ui-only');
      expectRejected(typed, { kind: 'params', paramValues: { arm: 'A', extra: { a: 1 } } }, 'ui-only');
    });
  });

  describe('verdict-with-params', () => {
    const task = baseTask({
      verdicts: [verdict('approve'), verdict('revise', true)],
      params: [
        { name: 'dose', type: 'number', required: false, requiredForVerdicts: ['approve'] },
        { name: 'note', type: 'textarea', required: false },
      ],
    });

    it('requires a param only for the verdicts that name it', () => {
      expectAccepted(task, { kind: 'verdict-with-params', verdict: 'approve', paramValues: { dose: 5 } });
      expectAccepted(task, { kind: 'verdict-with-params', verdict: 'revise', comment: 'lower', paramValues: {} });
      expectRejected(task, { kind: 'verdict-with-params', verdict: 'approve', paramValues: {} }, 'ui-only');
      expectRejected(task, { kind: 'verdict-with-params', verdict: 'revise', paramValues: {} });
    });
  });

  describe('upload', () => {
    it('reflects minFiles, maxFiles and acceptedTypes', () => {
      const task = baseTask({
        ui: { component: 'file-upload', config: { minFiles: 2, maxFiles: 3, acceptedTypes: ['.CSV', 'image/*', 'application/pdf'] } },
      });
      expectAccepted(task, { kind: 'upload', attachments: [file('a.csv', 'text/csv'), file('b.png', 'image/png')] });
      expectAccepted(task, { kind: 'upload', attachments: [file('a.pdf', 'application/pdf'), file('B.Csv', 'text/plain')] });
      expectRejected(task, { kind: 'upload', attachments: [file('a.csv', 'text/csv')] });
      expectRejected(task, { kind: 'upload', attachments: Array.from({ length: 4 }, () => file('a.csv', 'text/csv')) });
      expectRejected(task, { kind: 'upload', attachments: [file('a.csv', 'text/csv'), file('b.txt', 'text/plain')] });
    });

    it('needs at least one file when the step sets no minimum', () => {
      const task = baseTask({ ui: { component: 'file-upload' } });
      expectAccepted(task, { kind: 'upload', attachments: [file('a.bin', 'application/octet-stream')] });
      expectRejected(task, { kind: 'upload', attachments: [] });
    });
  });

  describe('assignment and rows', () => {
    it('accept their payload shapes', () => {
      expectAccepted(baseTask({ ui: { component: 'assignment-table' } }), {
        kind: 'assignment',
        assignments: [{ itemId: 'i1', assigneeId: 'u1', assigneeKind: 'human', priority: 'high' }],
      });
      expectAccepted(baseTask({ ui: { component: 'table-editor' } }), {
        kind: 'rows',
        rows: [{ itemId: 'i1', values: { a: 1 } }],
      });
    });
  });

  it('converts to JSON Schema for every task kind', () => {
    const tasks = [
      baseTask({ verdicts: [verdict('approve'), verdict('revise', true)] }),
      baseTask({ params: [{ name: 'site', type: 'string', required: true }] }),
      baseTask({ ui: { component: 'file-upload', config: { acceptedTypes: ['.csv', 'image/*'] } } }),
      baseTask({ ui: { component: 'assignment-table' } }),
      baseTask({ ui: { component: 'table-editor' } }),
    ];
    for (const task of tasks) {
      expect(() => z.toJSONSchema(buildCompletionPayloadSchema(task))).not.toThrow();
    }
  });
});
