import { describe, it, expect } from 'vitest';
import type { HumanTask, CompleteHumanTaskPayload } from '@mediforce/platform-core';
import {
  resolveTaskKind,
  shapeCompletion,
  validatePayloadKindMatchesTask,
  validateVerdictPayload,
  validateUploadPayload,
} from '../complete-human-task';
import { CompleteHumanTaskValidationError } from '../errors';

function baseTask(overrides: Partial<HumanTask> = {}): HumanTask {
  return {
    id: 'task-1',
    processInstanceId: 'inst-1',
    stepId: 'step-1',
    assignedRole: 'reviewer',
    assignedUserId: 'user-1',
    status: 'claimed',
    deadline: null,
    createdAt: '2026-05-26T00:00:00.000Z',
    updatedAt: '2026-05-26T00:00:00.000Z',
    completedAt: null,
    completionData: null,
    creationReason: 'human_executor',
    ...overrides,
  } as HumanTask;
}

describe('resolveTaskKind', () => {
  it('upload for file-upload ui component', () => {
    expect(resolveTaskKind(baseTask({ ui: { component: 'file-upload' } as never }))).toBe('upload');
  });
  it('assignment for assignment-table', () => {
    expect(resolveTaskKind(baseTask({ ui: { component: 'assignment-table' } as never }))).toBe(
      'assignment',
    );
  });
  it('rows for table-editor', () => {
    expect(resolveTaskKind(baseTask({ ui: { component: 'table-editor' } as never }))).toBe('rows');
  });
  it('params when task has params but no verdicts', () => {
    expect(
      resolveTaskKind(
        baseTask({ params: [{ key: 'k', label: 'k', type: 'string' }] as never }),
      ),
    ).toBe('params');
  });
  it('verdict-with-params when task has both params and verdicts', () => {
    expect(
      resolveTaskKind(
        baseTask({
          params: [{ key: 'k', label: 'k', type: 'string' }] as never,
          verdicts: [{ key: 'approve', label: 'Approve', intent: 'positive' as never }] as never,
        }),
      ),
    ).toBe('verdict-with-params');
  });
  it('verdict by default', () => {
    expect(resolveTaskKind(baseTask())).toBe('verdict');
  });
});

describe('validatePayloadKindMatchesTask', () => {
  it('throws when payload kind does not match task kind', () => {
    const task = baseTask({ ui: { component: 'file-upload' } as never });
    expect(() =>
      validatePayloadKindMatchesTask(task, {
        kind: 'verdict',
        verdict: 'approve',
      }),
    ).toThrow(CompleteHumanTaskValidationError);
  });
  it('passes when kinds match', () => {
    const task = baseTask();
    expect(() =>
      validatePayloadKindMatchesTask(task, {
        kind: 'verdict',
        verdict: 'approve',
      }),
    ).not.toThrow();
  });
  it('passes for verdict-with-params when task has both params and verdicts', () => {
    const task = baseTask({
      params: [{ key: 'dose', label: 'Dose', type: 'string' }] as never,
      verdicts: [{ key: 'approve', label: 'Approve', intent: 'positive' as never }] as never,
    });
    expect(() =>
      validatePayloadKindMatchesTask(task, {
        kind: 'verdict-with-params',
        verdict: 'approve',
        paramValues: { dose: '10mg' },
      }),
    ).not.toThrow();
  });
});

describe('validateVerdictPayload', () => {
  it('rejects verdict outside task.verdicts allowlist', () => {
    const task = baseTask({
      verdicts: [
        { key: 'approve', label: 'Approve', intent: 'positive' as never },
      ] as never,
    });
    expect(() =>
      validateVerdictPayload(task, { kind: 'verdict', verdict: 'reject' }),
    ).toThrow(/verdict 'reject' not allowed/);
  });

  it('enforces requiresComment for verdicts that mandate one', () => {
    const task = baseTask({
      verdicts: [
        {
          key: 'reject',
          label: 'Reject',
          intent: 'negative' as never,
          requiresComment: true,
        },
      ] as never,
    });
    expect(() =>
      validateVerdictPayload(task, { kind: 'verdict', verdict: 'reject' }),
    ).toThrow(/requires a non-empty comment/);
    expect(() =>
      validateVerdictPayload(task, {
        kind: 'verdict',
        verdict: 'reject',
        comment: '   ',
      }),
    ).toThrow(/requires a non-empty comment/);
    expect(() =>
      validateVerdictPayload(task, {
        kind: 'verdict',
        verdict: 'reject',
        comment: 'no good',
      }),
    ).not.toThrow();
  });
});

describe('validateUploadPayload', () => {
  it('enforces uiConfig.minFiles/maxFiles', () => {
    const task = baseTask({
      ui: {
        component: 'file-upload',
        config: { minFiles: 2, maxFiles: 3 },
      } as never,
    });
    const oneFile: CompleteHumanTaskPayload = {
      kind: 'upload',
      attachments: [{ name: 'a.pdf', size: 1, type: 'application/pdf' }],
    };
    expect(() => validateUploadPayload(task, oneFile as never)).toThrow(/Expected 2-3 file/);
  });
});

describe('shapeCompletion — verdict-with-params variant', () => {
  function verdictWithParamsTask() {
    return baseTask({
      params: [{ key: 'dose', label: 'Dose', type: 'string' }] as never,
      verdicts: [
        { key: 'approve', label: 'Approve', intent: 'positive' as never },
        { key: 'reject', label: 'Reject', intent: 'negative' as never, requiresComment: true },
      ] as never,
    });
  }

  it('merges paramValues + verdict into flat stepOutput', () => {
    const result = shapeCompletion(
      verdictWithParamsTask(),
      { kind: 'verdict-with-params', verdict: 'approve', paramValues: { dose: '10mg' }, comment: 'looks good' },
      'user-1',
      '2026-06-03T00:00:00.000Z',
    );
    expect(result.stepOutput.dose).toBe('10mg');
    expect(result.stepOutput.verdict).toBe('approve');
    expect(result.stepOutput.comment).toBe('looks good');
    expect(result.isL3Revise).toBe(false);
  });

  it('stores trimmed comment and omits empty comment from stepOutput', () => {
    const result = shapeCompletion(
      verdictWithParamsTask(),
      { kind: 'verdict-with-params', verdict: 'approve', paramValues: {}, comment: '  ' },
      'user-1',
      '2026-06-03T00:00:00.000Z',
    );
    expect(result.stepOutput.comment).toBeUndefined();
    expect(result.completionData.comment).toBeUndefined();
  });

  it('omits comment from completionData when not provided', () => {
    const result = shapeCompletion(
      verdictWithParamsTask(),
      { kind: 'verdict-with-params', verdict: 'approve', paramValues: { dose: '5mg' } },
      'user-1',
      '2026-06-03T00:00:00.000Z',
    );
    expect(result.completionData.comment).toBeUndefined();
    expect(result.completionData.verdict).toBe('approve');
    expect(result.completionData.paramValues).toEqual({ dose: '5mg' });
  });

  it('rejects a verdict not in the task allowlist', () => {
    expect(() =>
      shapeCompletion(
        verdictWithParamsTask(),
        { kind: 'verdict-with-params', verdict: 'maybe', paramValues: {} },
        'user-1',
        '2026-06-03T00:00:00.000Z',
      ),
    ).toThrow(/verdict 'maybe' not allowed/);
  });
});

describe('shapeCompletion — agent review with params', () => {
  const task = baseTask({
    creationReason: 'agent_review_l3' as never,
    params: [{ name: 'ctcaeVersion', type: 'string', required: false }] as never,
    verdicts: [
      { key: 'approve', label: 'Approve', intent: 'success', requiresComment: false },
      { key: 'revise', label: 'Request changes', intent: 'warning', requiresComment: false },
    ],
    completionData: {
      reviewType: 'agent_output_review',
      agentOutput: { result: { grade: 3, ctcaeVersion: 'v4.0' } },
    },
  });
  const complete = (verdict: string, comment?: string, target = task) => shapeCompletion(
    target,
    { kind: 'verdict-with-params', verdict, comment, paramValues: { ctcaeVersion: 'v5.0' } },
    'user-1',
    '2026-06-03T00:00:00.000Z',
  );

  it('a revise re-runs the agent and hands it the values, with no comment needed', () => {
    const result = complete('revise');
    expect(result.isL3Revise).toBe(true);
    expect(result.stepOutput).toMatchObject({ grade: 3, ctcaeVersion: 'v5.0', verdict: 'revise' });
    expect(result.stepOutput.reviewerComment).toBeUndefined();
    expect(result.stepOutput.reviewerCallToAction).toContain('{"ctcaeVersion":"v5.0"}');
  });

  it('a revise keeps the comment in the feedback beside the values', () => {
    const result = complete('revise', 'Grade it again');
    expect(result.stepOutput.reviewerComment).toBe('Grade it again');
    expect(result.stepOutput.reviewerCallToAction).toContain('Grade it again');
    expect(result.stepOutput.reviewerCallToAction).toContain('{"ctcaeVersion":"v5.0"}');
  });

  it('an approve advances with the agent output and the values, the values winning', () => {
    const result = complete('approve');
    expect(result.isL3Revise).toBe(false);
    expect(result.stepOutput).toMatchObject({ grade: 3, ctcaeVersion: 'v5.0', verdict: 'approve' });
    expect(result.stepOutput.reviewerCallToAction).toBeUndefined();
  });

  it('keeps the agent output and the values on the completed task', () => {
    expect(complete('approve').completionData).toMatchObject({
      paramValues: { ctcaeVersion: 'v5.0' },
      agentOutput: { result: { grade: 3, ctcaeVersion: 'v4.0' } },
    });
  });

  it('still blocks approving an empty agent run', () => {
    const emptyRun = { ...task, completionData: { reviewType: 'agent_output_review', agentOutput: { result: null } } };
    expect(() => complete('approve', undefined, emptyRun)).toThrow(/agent produced no output/);
  });

  const reviseWith = (paramValues: Record<string, unknown>, comment?: string) => shapeCompletion(
    task,
    { kind: 'verdict-with-params', verdict: 'revise', comment, paramValues },
    'user-1',
    '2026-06-03T00:00:00.000Z',
  );

  it('a revise with no comment and only blank values sends the agent no feedback', () => {
    const result = reviseWith({ ctcaeVersion: '  ', notes: '', tags: [], reason: null });
    expect(result.isL3Revise).toBe(true);
    expect(result.stepOutput.reviewerCallToAction).toBeUndefined();
  });

  it('a revise lists only the values the reviewer filled in', () => {
    const result = reviseWith({ ctcaeVersion: 'v5.0', notes: '', tags: [] }, 'Grade it again');
    expect(result.stepOutput.reviewerCallToAction).toContain('Values the reviewer set: {"ctcaeVersion":"v5.0"}');
  });

  it('keeps blank values as submitted in the step output and on the completed task', () => {
    const paramValues = { ctcaeVersion: 'v5.0', notes: '', tags: [] };
    const result = reviseWith(paramValues);
    expect(result.stepOutput).toMatchObject(paramValues);
    expect(result.completionData.paramValues).toEqual(paramValues);
  });
});

describe('shapeCompletion — verdict variant', () => {
  it('builds stepOutput with verdict + reviewer feedback fence on non-empty comment', () => {
    const task = baseTask();
    const result = shapeCompletion(
      task,
      { kind: 'verdict', verdict: 'revise', comment: 'try harder' },
      'user-1',
      '2026-05-26T00:00:00.000Z',
    );
    expect(result.stepOutput.verdict).toBe('revise');
    expect(result.stepOutput.reviewerComment).toBe('try harder');
    expect(String(result.stepOutput.reviewerCallToAction)).toContain('SOURCE OF TRUTH');
    expect(result.isL3Revise).toBe(false);
  });

  it('marks isL3Revise true for revise on an agent_review_l3 task', () => {
    const task = baseTask({ creationReason: 'agent_review_l3' as never });
    const result = shapeCompletion(
      task,
      { kind: 'verdict', verdict: 'revise', comment: 'redo' },
      'user-1',
      '2026-05-26T00:00:00.000Z',
    );
    expect(result.isL3Revise).toBe(true);
  });

  it('rejects approve when agent_output_review has empty agentOutput.result', () => {
    const task = baseTask({
      completionData: {
        reviewType: 'agent_output_review',
        agentOutput: { result: {} },
      } as never,
    });
    expect(() =>
      shapeCompletion(
        task,
        { kind: 'verdict', verdict: 'approve' },
        'user-1',
        '2026-05-26T00:00:00.000Z',
      ),
    ).toThrow(/agent produced no output/);
  });
});
