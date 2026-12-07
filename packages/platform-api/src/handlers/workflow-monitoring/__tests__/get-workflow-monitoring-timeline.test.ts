import { describe, expect, it, beforeEach } from 'vitest';
import {
  InMemoryProcessInstanceRepository,
  buildProcessInstance,
  buildStepExecution,
  resetFactorySequence,
} from '@mediforce/platform-core/testing';
import { getWorkflowMonitoringTimeline } from '../get-workflow-monitoring-timeline';
import { createTestScope } from '../../../repositories/__tests__/create-test-scope';

describe('getWorkflowMonitoringTimeline handler', () => {
  let instanceRepo: InMemoryProcessInstanceRepository;

  beforeEach(async () => {
    resetFactorySequence();
    instanceRepo = new InMemoryProcessInstanceRepository();

    // Monday 2026-01-05 and Monday 2026-01-12 — two different ISO weeks.
    await instanceRepo.create(buildProcessInstance({ id: 'r-week1', definitionName: 'wf', definitionVersion: '2', createdAt: '2026-01-06T10:00:00.000Z' }));
    await instanceRepo.create(buildProcessInstance({ id: 'r-week2', definitionName: 'wf', definitionVersion: '2', createdAt: '2026-01-14T10:00:00.000Z' }));
    await instanceRepo.create(buildProcessInstance({ id: 'r-other-step', definitionName: 'wf', definitionVersion: '2', createdAt: '2026-01-06T10:00:00.000Z' }));

    await instanceRepo.addStepExecution('r-week1', buildStepExecution({
      instanceId: 'r-week1', stepId: 'review', verdict: 'approve', iterationNumber: 0,
      startedAt: '2026-01-06T10:00:00.000Z', completedAt: '2026-01-06T10:01:00.000Z',
    }));
    await instanceRepo.addStepExecution('r-week2', buildStepExecution({
      instanceId: 'r-week2', stepId: 'review', verdict: 'revise', iterationNumber: 0,
      startedAt: '2026-01-14T10:00:00.000Z', completedAt: '2026-01-14T10:02:00.000Z',
    }));
    // A different step in the same week must not leak into 'review's bucket.
    await instanceRepo.addStepExecution('r-other-step', buildStepExecution({
      instanceId: 'r-other-step', stepId: 'map', verdict: 'approve', iterationNumber: 0,
    }));
  });

  it('buckets one step\'s stats by ISO week, Monday-start', async () => {
    const scope = createTestScope({ instanceRepo });
    const result = await getWorkflowMonitoringTimeline({ namespace: 'test', workflowName: 'wf', stepId: 'review', bucketUnit: 'week' }, scope);

    expect(result.buckets).toEqual([
      { bucketStart: '2026-01-05T00:00:00.000Z', runCount: 1, acceptanceRate: 1, meanDurationMs: 60_000 },
      { bucketStart: '2026-01-12T00:00:00.000Z', runCount: 1, acceptanceRate: 0, meanDurationMs: 120_000 },
    ]);
  });

  it('merges both weeks into one bucket when bucketing by month', async () => {
    const scope = createTestScope({ instanceRepo });
    const result = await getWorkflowMonitoringTimeline({ namespace: 'test', workflowName: 'wf', stepId: 'review', bucketUnit: 'month' }, scope);

    expect(result.buckets).toEqual([
      { bucketStart: '2026-01-01T00:00:00.000Z', runCount: 2, acceptanceRate: 0.5, meanDurationMs: 90_000 },
    ]);
  });
});
