import { describe, expect, it, beforeEach } from 'vitest';
import {
  InMemoryProcessInstanceRepository,
  buildProcessInstance,
  buildStepExecution,
  resetFactorySequence,
} from '@mediforce/platform-core/testing';
import { getWorkflowMonitoringRuns } from '../get-workflow-monitoring-runs';
import { createTestScope } from '../../../repositories/__tests__/create-test-scope';

describe('getWorkflowMonitoringRuns handler', () => {
  let instanceRepo: InMemoryProcessInstanceRepository;

  beforeEach(async () => {
    resetFactorySequence();
    instanceRepo = new InMemoryProcessInstanceRepository();

    await instanceRepo.create(buildProcessInstance({ id: 'r-older', definitionName: 'wf', definitionVersion: '2', createdAt: '2026-01-01T00:00:00.000Z' }));
    await instanceRepo.create(buildProcessInstance({ id: 'r-newer', definitionName: 'wf', definitionVersion: '2', createdAt: '2026-01-02T00:00:00.000Z' }));
    await instanceRepo.create(buildProcessInstance({ id: 'r-other-step', definitionName: 'wf', definitionVersion: '2', createdAt: '2026-01-03T00:00:00.000Z' }));

    await instanceRepo.addStepExecution('r-older', buildStepExecution({
      instanceId: 'r-older', stepId: 'review', verdict: 'approve', iterationNumber: 0,
      completedAt: '2026-01-01T00:01:00.000Z',
    }));
    await instanceRepo.addStepExecution('r-newer', buildStepExecution({
      instanceId: 'r-newer', stepId: 'review', verdict: 'revise', iterationNumber: 0,
      completedAt: '2026-01-02T00:01:00.000Z',
    }));
    // A different step must not leak into 'review's run list.
    await instanceRepo.addStepExecution('r-other-step', buildStepExecution({
      instanceId: 'r-other-step', stepId: 'map', verdict: 'approve', iterationNumber: 0,
    }));
  });

  it('returns the runs that touched the step, newest first, with that step\'s own verdict', async () => {
    const scope = createTestScope({ instanceRepo });
    const result = await getWorkflowMonitoringRuns({ namespace: 'test', workflowName: 'wf', stepId: 'review' }, scope);

    expect(result.runs).toEqual([
      expect.objectContaining({ instance: expect.objectContaining({ id: 'r-newer' }), verdict: 'revise', decidedAt: '2026-01-02T00:01:00.000Z' }),
      expect.objectContaining({ instance: expect.objectContaining({ id: 'r-older' }), verdict: 'approve', decidedAt: '2026-01-01T00:01:00.000Z' }),
    ]);
  });
});
