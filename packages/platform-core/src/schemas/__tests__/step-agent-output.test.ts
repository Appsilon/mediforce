import { describe, it, expect } from 'vitest';
import type { AgentOutputEnvelope, AgentRun, HumanTask } from '../index';
import {
  agentOutputFromEnvelope,
  agentOutputFromTask,
  resolveStepAgentOutput,
} from '../step-agent-output';
import { buildHumanTask } from '../../testing';

function buildEnvelope(overrides: Partial<AgentOutputEnvelope> = {}): AgentOutputEnvelope {
  return {
    confidence: 0.9,
    reasoning_summary: 'looks good',
    reasoning_chain: [],
    annotations: [],
    model: 'claude-sonnet-4-5',
    duration_ms: 1234,
    result: { ok: true },
    ...overrides,
  };
}

function buildAgentRun(overrides: Partial<AgentRun> = {}): AgentRun {
  return {
    id: 'agent-run-1',
    processInstanceId: 'run-1',
    stepId: 'draft',
    pluginId: 'mock-agent',
    autonomyLevel: 'L3',
    status: 'paused',
    envelope: buildEnvelope(),
    fallbackReason: null,
    startedAt: '2026-11-01T10:00:00.000Z',
    completedAt: '2026-11-01T10:01:00.000Z',
    ...overrides,
  };
}

function buildReviewTask(agentOutput: Record<string, unknown>, overrides: Partial<HumanTask> = {}): HumanTask {
  return buildHumanTask({
    stepId: 'draft',
    creationReason: 'agent_review_l3',
    completionData: { reviewType: 'agent_output_review', agentOutput },
    ...overrides,
  });
}

describe('agentOutputFromEnvelope', () => {
  it('maps confidence, reasoning, result, model, duration and annotations', () => {
    const annotation = { id: 'a1', content: 'note', timestamp: '2026-11-01T10:00:00.000Z' };
    const out = agentOutputFromEnvelope('agent-run-7', buildEnvelope({
      confidence: 0.42,
      confidence_rationale: 'mid certainty',
      reasoning_summary: 'because reasons',
      model: 'gpt-5',
      duration_ms: 5000,
      result: { foo: 'bar' },
      annotations: [annotation],
    }));

    expect(out.agentRunId).toBe('agent-run-7');
    expect(out.confidence).toBe(0.42);
    expect(out.confidence_rationale).toBe('mid certainty');
    expect(out.reasoning).toBe('because reasons');
    expect(out.model).toBe('gpt-5');
    expect(out.duration_ms).toBe(5000);
    expect(out.result).toEqual({ foo: 'bar' });
    expect(out.annotations).toEqual([annotation]);
  });

  it('passes git metadata and tokenUsage through', () => {
    const git = { commitSha: 'deadbeef', branch: 'feat/x', changedFiles: ['a.ts'], repoUrl: 'https://github.com/org/repo' };
    const out = agentOutputFromEnvelope('r', buildEnvelope({
      gitMetadata: git,
      tokenUsage: { inputTokens: 100, outputTokens: 200 },
    }));
    expect(out.gitMetadata).toEqual(git);
    expect(out.tokenUsage).toEqual({ inputTokens: 100, outputTokens: 200 });
  });

  it('returns null for what the envelope does not carry', () => {
    const out = agentOutputFromEnvelope('r', buildEnvelope());
    expect(out.tokenUsage).toBeNull();
    expect(out.estimatedCostUsd).toBeNull();
    expect(out.escalationReason).toBeNull();
    expect(out.confidence_rationale).toBeNull();
    expect(out.gitMetadata).toBeNull();
  });
});

describe('agentOutputFromTask', () => {
  it('[DATA] reads an L3 task written before ADR-0030, ignoring its presentation', () => {
    const output = agentOutputFromTask(buildHumanTask({
      completionData: {
        agentOutput: {
          presentation: '<div>some html</div>',
          confidence: 0.95,
          reasoning: 'looks good',
          result: { grade: 3 },
        },
      },
    }));
    expect(output).not.toBeNull();
    expect(output!.confidence).toBe(0.95);
    expect(output!.reasoning).toBe('looks good');
    expect(output!.result).toEqual({ grade: 3 });
    expect(output!.annotations).toEqual([]);
    expect(output!.agentRunId).toBeNull();
    expect(output).not.toHaveProperty('presentation');
  });

  it('reads the escalation reason and agent run id the review task recorded', () => {
    const output = agentOutputFromTask(buildReviewTask({
      result: { grade: 3 },
      escalationReason: 'output_schema',
      agentRunId: 'agent-run-1',
    }));
    expect(output!.escalationReason).toBe('output_schema');
    expect(output!.agentRunId).toBe('agent-run-1');
  });

  it('drops an escalation reason it does not know', () => {
    const output = agentOutputFromTask(buildReviewTask({ escalationReason: 'gremlins' }));
    expect(output!.escalationReason).toBeNull();
  });

  it('returns null for a task with no agent output', () => {
    expect(agentOutputFromTask(buildHumanTask({ completionData: null }))).toBeNull();
  });
});

describe('resolveStepAgentOutput', () => {
  it('prefers the latest Agent Run envelope over the task copy', () => {
    const older = buildAgentRun({ id: 'old', startedAt: '2026-11-01T09:00:00.000Z', envelope: buildEnvelope({ result: { v: 1 } }) });
    const newer = buildAgentRun({ id: 'new', startedAt: '2026-11-01T11:00:00.000Z', envelope: buildEnvelope({ result: { v: 2 } }) });
    const task = buildReviewTask({ result: { v: 0 } });

    const output = resolveStepAgentOutput({ agentRuns: [older, newer], tasks: [task] });

    expect(output!.agentRunId).toBe('new');
    expect(output!.result).toEqual({ v: 2 });
  });

  it('takes the escalation reason from the review task of that Agent Run', () => {
    const run = buildAgentRun({ id: 'agent-run-1' });
    const task = buildReviewTask({ escalationReason: 'production_evaluator', agentRunId: 'agent-run-1' });

    const output = resolveStepAgentOutput({ agentRuns: [run], tasks: [task] });

    expect(output!.escalationReason).toBe('production_evaluator');
    expect(output!.result).toEqual({ ok: true });
  });

  it('ignores the escalation reason of a review task from another Agent Run', () => {
    const run = buildAgentRun({ id: 'agent-run-2' });
    const task = buildReviewTask({ escalationReason: 'timeout', agentRunId: 'agent-run-1' });

    const output = resolveStepAgentOutput({ agentRuns: [run], tasks: [task] });

    expect(output!.escalationReason).toBeNull();
  });

  it('falls back to the newest task that carries agent output when no run has an envelope', () => {
    const run = buildAgentRun({ envelope: null });
    const older = buildReviewTask({ result: { v: 1 } }, { id: 't1', createdAt: '2026-11-01T09:00:00.000Z' });
    const newer = buildReviewTask({ result: { v: 2 } }, { id: 't2', createdAt: '2026-11-01T11:00:00.000Z' });
    const plain = buildHumanTask({ id: 't3', createdAt: '2026-11-01T12:00:00.000Z', completionData: null });

    const output = resolveStepAgentOutput({ agentRuns: [run], tasks: [older, newer, plain] });

    expect(output!.result).toEqual({ v: 2 });
  });

  it('returns null when neither source has output', () => {
    expect(resolveStepAgentOutput({ agentRuns: [], tasks: [buildHumanTask({ completionData: null })] })).toBeNull();
  });
});
