import { describe, expect, it, beforeEach } from 'vitest';
import {
  InMemoryProcessInstanceRepository,
  buildProcessInstance,
  buildStepExecution,
  resetFactorySequence,
} from '@mediforce/platform-core/testing';
import { getWorkflowMonitoringStats } from '../get-workflow-monitoring-stats';
import { createTestScope, userCaller } from '../../../repositories/__tests__/create-test-scope';

describe('getWorkflowMonitoringStats handler', () => {
  let instanceRepo: InMemoryProcessInstanceRepository;

  beforeEach(async () => {
    resetFactorySequence();
    instanceRepo = new InMemoryProcessInstanceRepository();

    await instanceRepo.create(buildProcessInstance({ id: 'r-a', definitionName: 'wf', definitionVersion: '2' }));
    await instanceRepo.create(buildProcessInstance({ id: 'r-b', definitionName: 'wf', definitionVersion: '2' }));

    // r-a: accepted on the first attempt (iterationNumber 0), 60s.
    await instanceRepo.addStepExecution('r-a', buildStepExecution({
      instanceId: 'r-a', stepId: 'review', verdict: 'approve', iterationNumber: 0,
      startedAt: '2026-01-01T00:00:00.000Z', completedAt: '2026-01-01T00:01:00.000Z',
    }));
    // r-b: sent back on the first attempt (120s), then approved on the second (30s) — not "first time".
    await instanceRepo.addStepExecution('r-b', buildStepExecution({
      instanceId: 'r-b', stepId: 'review', verdict: 'revise', iterationNumber: 0,
      startedAt: '2026-01-02T00:00:00.000Z', completedAt: '2026-01-02T00:02:00.000Z',
    }));
    await instanceRepo.addStepExecution('r-b', buildStepExecution({
      instanceId: 'r-b', stepId: 'review', verdict: 'approve', iterationNumber: 1,
      startedAt: '2026-01-02T00:02:00.000Z', completedAt: '2026-01-02T00:02:30.000Z',
    }));
  });

  it('aggregates run count, first-time acceptance rate and mean duration per step', async () => {
    const scope = createTestScope({ instanceRepo });
    const result = await getWorkflowMonitoringStats({ namespace: 'test', workflowName: 'wf' }, scope);

    expect(result.steps).toEqual([{
      stepId: 'review',
      runCount: 2,
      decisions: 3,
      acceptanceRate: 1 / 3,
      meanDurationMs: (60_000 + 120_000 + 30_000) / 3,
    }]);
  });

  it('scopes to the user caller\'s namespaces', async () => {
    await instanceRepo.create(buildProcessInstance({ id: 'r-other-ns', namespace: 'other', definitionName: 'wf', definitionVersion: '2' }));
    await instanceRepo.addStepExecution('r-other-ns', buildStepExecution({
      instanceId: 'r-other-ns', stepId: 'review', verdict: 'approve', iterationNumber: 0,
    }));
    const scope = createTestScope({ instanceRepo, caller: userCaller('u-1', ['test']) });

    const result = await getWorkflowMonitoringStats({ namespace: 'test', workflowName: 'wf' }, scope);
    expect(result.steps.find((step) => step.stepId === 'review')?.runCount).toBe(2);
  });
});
