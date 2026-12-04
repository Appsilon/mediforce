import { describe, it, expect, beforeEach } from 'vitest';
import {
  InMemoryProcessRepository,
  InMemoryProcessInstanceRepository,
  InMemoryAuditRepository,
  InMemoryHumanTaskRepository,
  InMemoryTriggerRepository,
  buildHumanTask,
} from '@mediforce/platform-core';
import type { WorkflowDefinition } from '@mediforce/platform-core';
import { WorkflowEngine, ManualTrigger, WebhookRouter } from '../index';

/**
 * A personal access token is its user acting (ADR-0032): the records the
 * engine writes itself for a firing or a step driven through one carry
 * `actorType: 'pat'` and the token id, the same as the handler's own records.
 * Without a token nothing changes — those records stay `user`.
 */

const reviewDef: WorkflowDefinition = {
  name: 'token-review',
  version: 1,
  namespace: 'test',
  visibility: 'private',
  steps: [
    { id: 'act', name: 'Act', type: 'review', executor: 'human', verdicts: { approve: { target: 'done' } } },
    { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
  ],
  transitions: [{ from: 'act', to: 'done' }],
};

describe('engine audit records for a personal access token', () => {
  let instanceRepo: InMemoryProcessInstanceRepository;
  let auditRepo: InMemoryAuditRepository;
  let humanTaskRepo: InMemoryHumanTaskRepository;
  let triggerRepo: InMemoryTriggerRepository;
  let engine: WorkflowEngine;
  let processRepo: InMemoryProcessRepository;

  beforeEach(async () => {
    processRepo = new InMemoryProcessRepository();
    instanceRepo = new InMemoryProcessInstanceRepository();
    auditRepo = new InMemoryAuditRepository();
    humanTaskRepo = new InMemoryHumanTaskRepository(instanceRepo);
    triggerRepo = new InMemoryTriggerRepository();
    engine = new WorkflowEngine(processRepo, instanceRepo, auditRepo, undefined, undefined, humanTaskRepo);
    await processRepo.saveWorkflowDefinition(reviewDef);
    const now = new Date().toISOString();
    await triggerRepo.create({
      type: 'manual',
      namespace: 'test',
      workflowName: 'token-review',
      name: 'Start',
      enabled: true,
      config: {},
      lastTriggeredAt: null,
      createdAt: now,
      updatedAt: now,
    });
  });

  async function fire(tokenId?: string): Promise<string> {
    const trigger = new ManualTrigger(engine, processRepo, triggerRepo);
    const { instanceId } = await trigger.fireWorkflow({
      namespace: 'test',
      definitionName: 'token-review',
      definitionVersion: 1,
      triggerName: 'Start',
      triggeredBy: 'u-1',
      ...(tokenId === undefined ? {} : { tokenId }),
    });
    return instanceId;
  }

  async function recordFor(instanceId: string, action: string) {
    const events = await auditRepo.getByProcess(instanceId);
    return events.find((event) => event.action === action);
  }

  // A run that starts on a human step waits for its task once the runner
  // reaches it; leave the run in that waiting state.
  async function waitForTask(instanceId: string, taskId: string) {
    await instanceRepo.update(instanceId, { status: 'paused', pauseReason: 'waiting_for_human' });
    return humanTaskRepo.create(buildHumanTask({ id: taskId, processInstanceId: instanceId, stepId: 'act' }));
  }

  it('attributes instance.created and instance.started of a run fired through a token to the token', async () => {
    const instanceId = await fire('tok-1');

    expect(await recordFor(instanceId, 'instance.created')).toMatchObject({ actorId: 'u-1', actorType: 'pat', tokenId: 'tok-1' });
    expect(await recordFor(instanceId, 'instance.started')).toMatchObject({ actorId: 'u-1', actorType: 'pat', tokenId: 'tok-1' });
  });

  it('keeps a run fired without a token attributed to the user', async () => {
    const instanceId = await fire();

    for (const action of ['instance.created', 'instance.started']) {
      const record = await recordFor(instanceId, action);
      expect(record).toMatchObject({ actorId: 'u-1', actorType: 'user' });
      expect(record).not.toHaveProperty('tokenId');
    }
  });

  it('attributes a webhook firing that carries a token to the token', async () => {
    await triggerRepo.create({
      type: 'webhook',
      namespace: 'test',
      workflowName: 'token-review',
      name: 'Hook',
      enabled: true,
      config: { method: 'POST', path: '/go' },
      lastTriggeredAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const router = new WebhookRouter(engine, processRepo, triggerRepo);

    const result = await router.route({
      namespace: 'test',
      workflowName: 'token-review',
      suffix: '/go',
      method: 'POST',
      body: null,
      triggeredBy: 'u-1',
      tokenId: 'tok-1',
    });

    expect(result.status).toBe(202);
    const runId = result.status === 202 ? result.runId : '';
    expect(await recordFor(runId, 'instance.created')).toMatchObject({ actorType: 'pat', tokenId: 'tok-1' });
    expect(await recordFor(runId, 'instance.started')).toMatchObject({ actorType: 'pat', tokenId: 'tok-1' });
  });

  it('attributes the step and instance.completed of a task completed through a token to the token', async () => {
    const instanceId = await fire();
    const task = await waitForTask(instanceId, 'task-1');

    await engine.completeHumanTask(task.id, { kind: 'verdict', verdict: 'approve' }, { id: 'u-1', type: 'pat', tokenId: 'tok-1' });

    const events = await auditRepo.getByProcess(instanceId);
    const engineRecords = events.filter((event) => event.action.startsWith('step.') || event.action === 'instance.completed');
    expect(engineRecords.map((event) => event.action)).toContain('instance.completed');
    for (const record of engineRecords) {
      expect(record).toMatchObject({ actorId: 'u-1', actorType: 'pat', tokenId: 'tok-1' });
    }
  });

  it('keeps a task completed without a token attributed to the user', async () => {
    const instanceId = await fire();
    const task = await waitForTask(instanceId, 'task-2');

    await engine.completeHumanTask(task.id, { kind: 'verdict', verdict: 'approve' }, { id: 'u-1' });

    const completed = await recordFor(instanceId, 'instance.completed');
    expect(completed).toMatchObject({ actorId: 'u-1', actorType: 'user' });
    expect(completed).not.toHaveProperty('tokenId');
  });

  it('attributes a step retried through a token to the token', async () => {
    const instanceId = await fire();
    await instanceRepo.update(instanceId, { status: 'failed' });
    const now = new Date().toISOString();
    await instanceRepo.addStepExecution(instanceId, {
      id: 'exec-1',
      instanceId,
      stepId: 'act',
      status: 'failed',
      input: {},
      output: null,
      verdict: null,
      executedBy: 'agent',
      startedAt: now,
      completedAt: now,
      iterationNumber: 0,
      gateResult: null,
      error: 'boom',
    });

    await engine.retryStep(instanceId, 'act', { id: 'u-1', role: 'operator', type: 'pat', tokenId: 'tok-1' });

    const events = await auditRepo.getByEntity('stepExecution', 'exec-1');
    expect(events.find((event) => event.action === 'step.retried')).toMatchObject({ actorId: 'u-1', actorType: 'pat', tokenId: 'tok-1' });
  });
});
