import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import type { WebhookEvent, WebhookEventType } from '@mediforce/platform-core';
import {
  InMemoryHumanTaskRepository,
  InMemoryProcessInstanceRepository,
  InMemoryWebhookRepository,
  buildHumanTask,
  buildProcessInstance,
} from '@mediforce/platform-core/testing';
import {
  WebhookEventRecorder,
  drainWebhookDeliveries,
  privateWebhookTargetsAllowed,
  sendWebhook,
  signWebhookBody,
  withWebhookEvents,
  type SendWebhook,
} from '../webhook-events';
import { verifyWebhookSignature } from '../../testing/webhook-signature';

const APP_URL = 'https://mediforce.example';

function event(): WebhookEvent {
  return {
    id: 'evt-1',
    type: 'run.completed',
    occurredAt: '2026-12-01T10:00:00.000Z',
    namespace: 'acme',
    workflow: { name: 'intake', version: '1' },
    runId: 'run-1',
    links: { run: `${APP_URL}/api/runs/run-1` },
  };
}

describe('webhook signature', () => {
  it('is HMAC-SHA256 over "<t>.<body>", hex, in the documented header format', () => {
    const body = JSON.stringify(event());
    const expected = createHmac('sha256', 'whsec_test').update(`1764583200.${body}`).digest('hex');
    expect(signWebhookBody('whsec_test', 1764583200, body)).toBe(`t=1764583200,v1=${expected}`);
  });

  it('verifies its own signature and refuses a tampered body, a wrong secret or a stale timestamp', () => {
    const body = JSON.stringify(event());
    const now = new Date('2026-12-01T10:00:00.000Z');
    const header = signWebhookBody('whsec_test', Math.floor(now.getTime() / 1000), body);
    expect(verifyWebhookSignature({ secret: 'whsec_test', header, body, now })).toBe(true);
    expect(verifyWebhookSignature({ secret: 'whsec_test', header, body: `${body} `, now })).toBe(false);
    expect(verifyWebhookSignature({ secret: 'whsec_other', header, body, now })).toBe(false);
    expect(verifyWebhookSignature({ secret: 'whsec_test', header, body, now: new Date(now.getTime() + 301_000) })).toBe(false);
    expect(verifyWebhookSignature({ secret: 'whsec_test', header: 'garbage', body, now })).toBe(false);
  });
});

describe('sendWebhook', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('refuses a receiver on a private address without connecting to it', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ALLOW_PRIVATE_WEBHOOK_URLS', '');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    for (const url of ['http://127.0.0.1:5432/hook', 'https://10.0.0.5/hook', 'https://169.254.169.254/latest', 'https://[::1]/hook']) {
      expect(await sendWebhook({ url, signingSecret: 'whsec_test', event: event(), now: new Date() }))
        .toEqual({ ok: false, status: null, error: 'Receiver address is not publicly reachable' });
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('allows private receivers only under next dev or the explicit opt-in', () => {
    expect(privateWebhookTargetsAllowed({ NODE_ENV: 'production' })).toBe(false);
    expect(privateWebhookTargetsAllowed({ NODE_ENV: 'test' })).toBe(false);
    expect(privateWebhookTargetsAllowed({ NODE_ENV: 'development' })).toBe(true);
    expect(privateWebhookTargetsAllowed({ NODE_ENV: 'production', ALLOW_PRIVATE_WEBHOOK_URLS: 'true' })).toBe(true);
  });
});

describe('drainWebhookDeliveries', () => {
  let webhooks: InMemoryWebhookRepository;

  beforeEach(async () => {
    webhooks = new InMemoryWebhookRepository();
    await webhooks.createSubscription({
      id: 'sub-1', namespace: 'acme', url: 'https://hooks.example/in', events: ['run.completed'],
      workflowName: null, enabled: true, createdBy: 'uid-ada', signingSecret: 'whsec_test',
    });
  });

  it('marks a 2xx delivered and sends it signed', async () => {
    await webhooks.enqueueDeliveries([
      { id: 'del-1', subscriptionId: 'sub-1', namespace: 'acme', runId: 'run-1', event: event(), nextAttemptAt: new Date() },
    ]);
    const send = vi.fn<SendWebhook>().mockResolvedValue({ ok: true, status: 204, error: null });

    expect(await drainWebhookDeliveries(webhooks, { send })).toEqual({ delivered: 1, retrying: 0, dead: 0 });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://hooks.example/in', signingSecret: 'whsec_test' }));
    expect(await webhooks.listDeliveries('acme', { limit: 10 })).toMatchObject([{ status: 'delivered', attempts: 1, lastResponseStatus: 204 }]);
  });

  it('retries a 500 with backoff and stops at dead once the event is a day old', async () => {
    vi.useFakeTimers();
    try {
      const start = new Date('2026-12-01T10:00:00.000Z');
      vi.setSystemTime(start);
      await webhooks.enqueueDeliveries([
        { id: 'del-1', subscriptionId: 'sub-1', namespace: 'acme', runId: 'run-1', event: event(), nextAttemptAt: start },
      ]);
      const send = vi.fn<SendWebhook>().mockResolvedValue({ ok: false, status: 500, error: 'HTTP 500' });

      expect(await drainWebhookDeliveries(webhooks, { send })).toEqual({ delivered: 0, retrying: 1, dead: 0 });
      const [afterFirst] = await webhooks.listDeliveries('acme', { limit: 10 });
      expect(afterFirst).toMatchObject({ status: 'pending', attempts: 1, lastResponseStatus: 500, lastError: 'HTTP 500' });
      expect(Date.parse(afterFirst!.nextAttemptAt) - start.getTime()).toBe(60_000);

      // Not due yet: nothing is sent.
      expect(await drainWebhookDeliveries(webhooks, { send })).toEqual({ delivered: 0, retrying: 0, dead: 0 });

      let outcome = { delivered: 0, retrying: 0, dead: 0 };
      for (let beat = 0; beat < 200 && outcome.dead === 0; beat += 1) {
        vi.setSystemTime(new Date(Date.now() + 15 * 60 * 1000));
        outcome = await drainWebhookDeliveries(webhooks, { send });
      }
      expect(outcome.dead).toBe(1);
      const [dead] = await webhooks.listDeliveries('acme', { limit: 10 });
      expect(dead!.status).toBe('dead');
      expect(Date.now() - start.getTime()).toBeLessThanOrEqual(25 * 60 * 60 * 1000);

      const sentBefore = send.mock.calls.length;
      vi.setSystemTime(new Date(Date.now() + 24 * 60 * 60 * 1000));
      await drainWebhookDeliveries(webhooks, { send });
      expect(send.mock.calls.length).toBe(sentBefore);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('withWebhookEvents', () => {
  let webhooks: InMemoryWebhookRepository;
  let rawRuns: InMemoryProcessInstanceRepository;
  let rawTasks: InMemoryHumanTaskRepository;
  let sentRuns: string[];

  function wrap() {
    sentRuns = [];
    return withWebhookEvents({
      runs: rawRuns,
      tasks: rawTasks,
      recorder: new WebhookEventRecorder(webhooks, rawRuns, async () => APP_URL),
      sendDue: (runId) => sentRuns.push(runId),
    });
  }

  async function subscribe(namespace: string, events: WebhookEventType[], workflowName: string | null = null) {
    await webhooks.createSubscription({
      id: `sub-${namespace}-${events.join('-')}`, namespace, url: 'https://hooks.example/in', events,
      workflowName, enabled: true, createdBy: 'uid-ada', signingSecret: 'whsec_test',
    });
  }

  async function recordedEvents(namespace = 'acme'): Promise<WebhookEvent[]> {
    return (await webhooks.listDeliveries(namespace, { limit: 50 })).map((delivery) => delivery.event).reverse();
  }

  beforeEach(() => {
    webhooks = new InMemoryWebhookRepository();
    rawRuns = new InMemoryProcessInstanceRepository();
    rawTasks = new InMemoryHumanTaskRepository(rawRuns);
  });

  it('records task.created with the kind and links for a subscribed workspace, and nothing for another', async () => {
    await subscribe('acme', ['task.created']);
    const { tasks } = wrap();
    await rawRuns.create(buildProcessInstance({ id: 'run-1', namespace: 'acme', definitionName: 'intake', definitionVersion: '3', status: 'running' }));
    await rawRuns.create(buildProcessInstance({ id: 'run-2', namespace: 'other', status: 'running' }));

    await tasks.create(buildHumanTask({ id: 'task-1', processInstanceId: 'run-1', stepId: 'review', ui: { component: 'file-upload' } }));
    await tasks.create(buildHumanTask({ id: 'task-2', processInstanceId: 'run-2', stepId: 'review' }));

    expect(await recordedEvents()).toEqual([
      expect.objectContaining({
        type: 'task.created',
        namespace: 'acme',
        workflow: { name: 'intake', version: '3' },
        runId: 'run-1',
        taskId: 'task-1',
        stepId: 'review',
        taskKind: 'upload',
        links: {
          run: `${APP_URL}/api/runs/run-1`,
          context: `${APP_URL}/api/tasks/task-1/context`,
          complete: `${APP_URL}/api/tasks/task-1/complete`,
          taskPage: `${APP_URL}/acme/tasks/task-1`,
        },
      }),
    ]);
    expect(await recordedEvents('other')).toEqual([]);
  });

  it('names an L3 review task agent_review', async () => {
    await subscribe('acme', ['task.created']);
    const { tasks } = wrap();
    await rawRuns.create(buildProcessInstance({ id: 'run-1', namespace: 'acme', status: 'running' }));
    await tasks.create(buildHumanTask({ id: 'task-1', processInstanceId: 'run-1', creationReason: 'agent_review_l3' }));
    expect(await recordedEvents()).toMatchObject([{ taskKind: 'agent_review' }]);
  });

  it('records task.completed', async () => {
    await subscribe('acme', ['task.completed']);
    const { tasks } = wrap();
    await rawRuns.create(buildProcessInstance({ id: 'run-1', namespace: 'acme', status: 'paused' }));
    await rawTasks.create(buildHumanTask({ id: 'task-1', processInstanceId: 'run-1', status: 'claimed' }));
    await tasks.complete('task-1', { verdict: 'approve' });
    expect(await recordedEvents()).toMatchObject([{ type: 'task.completed', taskId: 'task-1' }]);
    // The run may stay paused (another open task), so no status change would send it.
    expect(sentRuns).toEqual(['run-1']);
  });

  it('sends a task created on an already-paused run at once, and leaves one on a running run to the coming pause', async () => {
    await subscribe('acme', ['task.created']);
    const { tasks } = wrap();
    await rawRuns.create(buildProcessInstance({ id: 'run-paused', namespace: 'acme', status: 'paused' }));
    await rawRuns.create(buildProcessInstance({ id: 'run-running', namespace: 'acme', status: 'running' }));

    await tasks.create(buildHumanTask({ id: 'task-1', processInstanceId: 'run-paused' }));
    await tasks.create(buildHumanTask({ id: 'task-2', processInstanceId: 'run-running' }));

    expect(sentRuns).toEqual(['run-paused']);
  });

  it('maps run status changes to run.* events and signals each change', async () => {
    await subscribe('acme', ['run.paused', 'run.completed', 'run.failed', 'run.cancelled']);
    const { runs } = wrap();
    for (const id of ['run-1', 'run-2', 'run-3']) {
      await rawRuns.create(buildProcessInstance({ id, namespace: 'acme', status: 'running' }));
    }

    await runs.update('run-1', { status: 'paused', pauseReason: 'agent_escalated' });
    await runs.update('run-1', { status: 'running', pauseReason: null });
    await runs.update('run-1', { status: 'completed' });
    await runs.update('run-2', { status: 'failed', error: 'boom' });
    await runs.update('run-3', { status: 'failed', error: 'Cancelled by user' }, { cause: 'cancel' });
    await runs.update('run-3', { variables: { touched: true } });

    expect((await recordedEvents()).map((recorded) => [recorded.type, recorded.runId, recorded.pauseReason])).toEqual([
      ['run.paused', 'run-1', 'agent_escalated'],
      ['run.completed', 'run-1', undefined],
      ['run.failed', 'run-2', undefined],
      ['run.cancelled', 'run-3', undefined],
    ]);
    expect(sentRuns).toEqual(['run-1', 'run-1', 'run-1', 'run-2', 'run-3']);
  });

  it('honours the workflow filter and skips disabled subscriptions, dry runs and eval trials', async () => {
    await subscribe('acme', ['run.completed'], 'intake');
    await webhooks.createSubscription({
      id: 'sub-disabled', namespace: 'acme', url: 'https://hooks.example/off', events: ['run.completed'],
      workflowName: null, enabled: false, createdBy: 'uid-ada', signingSecret: 'whsec_test',
    });
    const { runs } = wrap();
    await rawRuns.create(buildProcessInstance({ id: 'run-other', namespace: 'acme', definitionName: 'other', status: 'running' }));
    await rawRuns.create(buildProcessInstance({ id: 'run-dry', namespace: 'acme', definitionName: 'intake', status: 'running', dryRun: true }));
    await rawRuns.create(buildProcessInstance({ id: 'run-eval', namespace: 'acme', definitionName: 'intake', status: 'running', evalRunId: 'eval-1' }));
    await rawRuns.create(buildProcessInstance({ id: 'run-real', namespace: 'acme', definitionName: 'intake', status: 'running' }));

    for (const id of ['run-other', 'run-dry', 'run-eval', 'run-real']) {
      await runs.update(id, { status: 'completed' });
    }

    const deliveries = await webhooks.listDeliveries('acme', { limit: 50 });
    expect(deliveries.map((delivery) => [delivery.runId, delivery.subscriptionId])).toEqual([['run-real', 'sub-acme-run.completed']]);
  });

  it('still applies the change when recording the event fails', async () => {
    await subscribe('acme', ['run.completed']);
    vi.spyOn(webhooks, 'enqueueDeliveries').mockRejectedValue(new Error('outbox down'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { runs } = wrap();
    await rawRuns.create(buildProcessInstance({ id: 'run-1', namespace: 'acme', status: 'running' }));

    await runs.update('run-1', { status: 'completed' });

    expect((await rawRuns.getById('run-1'))?.status).toBe('completed');
  });
});
