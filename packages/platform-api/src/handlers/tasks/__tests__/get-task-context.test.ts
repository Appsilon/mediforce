import { describe, it, expect, beforeEach } from 'vitest';
import {
  InMemoryAgentRunRepository,
  InMemoryHumanTaskRepository,
  InMemoryProcessInstanceRepository,
  buildAgentRun,
  buildHumanTask,
  buildProcessInstance,
  buildStepExecution,
  resetFactorySequence,
} from '@mediforce/platform-core/testing';
import type { OutputFileEntry } from '@mediforce/agent-runtime';
import { getTaskContext, selectPreviousStepOutput } from '../get-task-context';
import { NotFoundError } from '../../../errors';
import { createTestScope, userCaller } from '../../../repositories/__tests__/create-test-scope';

describe('selectPreviousStepOutput', () => {
  beforeEach(() => resetFactorySequence());

  it('returns the latest completed step that ran before this one', () => {
    const executions = [
      buildStepExecution({ id: 'e1', stepId: 'extract', output: { first: true }, startedAt: '2026-04-29T09:00:00.000Z' }),
      buildStepExecution({ id: 'e2', stepId: 'interpret', output: { second: true }, startedAt: '2026-04-29T10:00:00.000Z' }),
      buildStepExecution({ id: 'e3', stepId: 'review', status: 'pending', output: null, startedAt: '2026-04-29T11:00:00.000Z' }),
    ];
    expect(selectPreviousStepOutput(executions, 'review', { currentStepId: 'review' }))
      .toEqual({ stepId: 'interpret', executionId: 'e2', output: { second: true } });
  });

  it('bounds by the most recent entry into the step on a review loop', () => {
    const executions = [
      buildStepExecution({ id: 'd1', stepId: 'draft', output: { v: 1 }, startedAt: '2026-04-29T09:00:00.000Z' }),
      buildStepExecution({ id: 'r1', stepId: 'review', output: { verdict: 'revise' }, startedAt: '2026-04-29T09:30:00.000Z' }),
      buildStepExecution({ id: 'd2', stepId: 'draft', output: { v: 2 }, startedAt: '2026-04-29T10:00:00.000Z' }),
      buildStepExecution({ id: 'r2', stepId: 'review', status: 'pending', output: null, startedAt: '2026-04-29T10:30:00.000Z' }),
      buildStepExecution({ id: 'later', stepId: 'publish', output: { v: 3 }, startedAt: '2026-04-29T11:00:00.000Z' }),
    ];
    expect(selectPreviousStepOutput(executions, 'review', { currentStepId: 'review' })?.executionId).toBe('d2');
  });

  it('takes the latest preceding output on a loop revisit with no record yet', () => {
    const executions = [
      buildStepExecution({ id: 'd1', stepId: 'draft', output: { v: 1 }, startedAt: '2026-04-29T09:00:00.000Z' }),
      buildStepExecution({ id: 'r1', stepId: 'review', output: { verdict: 'revise' }, startedAt: '2026-04-29T09:30:00.000Z' }),
      buildStepExecution({ id: 'd2', stepId: 'draft', output: { v: 2 }, startedAt: '2026-04-29T10:00:00.000Z' }),
    ];
    expect(selectPreviousStepOutput(executions, 'review', { currentStepId: 'review' })?.executionId).toBe('d2');
  });

  it('returns null when no other step completed with output', () => {
    const executions = [buildStepExecution({ stepId: 'extract', output: null })];
    expect(selectPreviousStepOutput(executions, 'review', { currentStepId: 'review' })).toBeNull();
  });
});

describe('getTaskContext', () => {
  const outputFile: OutputFileEntry = {
    stepId: 'draft',
    name: 'report v1.csv',
    path: '.mediforce/output/draft/report v1.csv',
    size: 12,
  };
  const outputFileReader = { listOutputFiles: async () => [outputFile] };

  async function seed() {
    const instanceRepo = new InMemoryProcessInstanceRepository();
    const humanTaskRepo = new InMemoryHumanTaskRepository(instanceRepo);
    const agentRunRepo = new InMemoryAgentRunRepository(instanceRepo);
    const run = buildProcessInstance({ id: 'run-1', namespace: 'acme', currentStepId: 'draft', status: 'paused' });
    await instanceRepo.create(run);
    const task = buildHumanTask({
      id: 'task-1',
      processInstanceId: 'run-1',
      stepId: 'draft',
      status: 'pending',
      creationReason: 'agent_review_l3',
      verdicts: [
        { key: 'approve', label: 'Approve', intent: 'success', requiresComment: false },
        { key: 'revise', label: 'Revise', intent: 'warning', requiresComment: true },
      ],
      completionData: {
        reviewType: 'agent_output_review',
        agentOutput: { result: { grade: 2 }, escalationReason: 'output_schema', agentRunId: 'agent-run-1' },
      },
    });
    await humanTaskRepo.create(task);
    await agentRunRepo.create(buildAgentRun({
      id: 'agent-run-1',
      processInstanceId: 'run-1',
      stepId: 'draft',
      envelope: {
        confidence: 0.8,
        reasoning_summary: 'graded',
        reasoning_chain: [],
        annotations: [],
        model: 'mock-agent',
        duration_ms: 10,
        result: { grade: 2 },
      },
    }));
    return { instanceRepo, humanTaskRepo, agentRunRepo };
  }

  it('returns the agent output, files and a completion schema narrowed to the task verdicts', async () => {
    const repos = await seed();
    const scope = createTestScope(repos);

    const context = await getTaskContext({ taskId: 'task-1' }, scope, outputFileReader);

    expect(context.run.id).toBe('run-1');
    expect(context.agentOutput).toMatchObject({ agentRunId: 'agent-run-1', result: { grade: 2 }, escalationReason: 'output_schema' });
    expect(context.files).toEqual([{
      source: 'output',
      stepId: 'draft',
      name: 'report v1.csv',
      path: outputFile.path,
      size: 12,
      downloadPath: '/api/runs/run-1/files/.mediforce/output/draft/report%20v1.csv',
    }]);
    expect(context.completion?.kind).toBe('verdict');
    expect(JSON.stringify(context.completion?.schema)).toContain('"revise"');
  });

  it('lists only the Output Files of the task step and the previous step, as the step page does', async () => {
    const repos = await seed();
    await repos.instanceRepo.addStepExecution('run-1', buildStepExecution({
      id: 'exec-extract',
      stepId: 'extract',
      output: { rows: 3 },
      startedAt: '2026-04-29T09:00:00.000Z',
    }));
    const fileOf = (stepId: string): OutputFileEntry => ({
      stepId,
      name: 'out.csv',
      path: `.mediforce/output/${stepId}/out.csv`,
      size: 1,
    });
    const reader = { listOutputFiles: async () => [fileOf('intake'), fileOf('extract'), fileOf('draft')] };

    const context = await getTaskContext({ taskId: 'task-1' }, createTestScope(repos), reader);

    expect(context.previousStepOutput?.stepId).toBe('extract');
    expect(context.files.map((file) => file.source === 'output' ? file.stepId : null)).toEqual(['extract', 'draft']);
  });

  it('still answers when the Output Files cannot be read', async () => {
    const repos = await seed();
    const failingReader = { listOutputFiles: async (): Promise<OutputFileEntry[]> => { throw new Error('git unavailable'); } };

    const context = await getTaskContext({ taskId: 'task-1' }, createTestScope(repos), failingReader);

    expect(context.files).toEqual([]);
    expect(context.agentOutput).toMatchObject({ result: { grade: 2 } });
  });

  it('has no completion schema once the task is completed', async () => {
    const repos = await seed();
    await repos.humanTaskRepo.complete('task-1', { verdict: 'approve' });

    const context = await getTaskContext({ taskId: 'task-1' }, createTestScope(repos), outputFileReader);

    expect(context.completion).toBeNull();
  });

  it('is a 404 for a caller outside the run workspace', async () => {
    const repos = await seed();
    const scope = createTestScope({ ...repos, caller: userCaller('outsider', ['elsewhere']) });

    await expect(getTaskContext({ taskId: 'task-1' }, scope, outputFileReader)).rejects.toBeInstanceOf(NotFoundError);
  });
});
