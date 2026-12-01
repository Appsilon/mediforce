import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHmac } from 'node:crypto';
import { test, expect } from '../helpers/test-fixtures';
import { pollUntil } from '../helpers/poll-until';
import { AUTH_HEADERS, JSON_HEADERS, startRun } from '../helpers/agent-step-runs';
import { TEST_ORG_HANDLE, TEST_USER_ID } from '../helpers/constants';
import { seedPostgresOrganizationNamespace } from '../helpers/postgres-seed';
import {
  CreateWebhookSubscriptionOutputSchema,
  ListWebhookDeliveriesOutputSchema,
} from '@mediforce/platform-api/contract';
import { WebhookEventSchema, type WebhookEvent } from '@mediforce/platform-core';

/**
 * L3 API E2E for outbound event webhooks (ADR-0033, #1733): a run reaching a
 * human step POSTs a signed `task.created` to the subscribed workspace's URL
 * and nothing to another workspace's; completing the task through the
 * payload's own `complete` link POSTs `task.completed`.
 */

interface ReceivedRequest {
  path: string;
  headers: IncomingHttpHeaders;
  body: string;
}

async function startReceiver(): Promise<{ baseUrl: string; received: ReceivedRequest[]; close: () => Promise<void> }> {
  const received: ReceivedRequest[] = [];
  const server: Server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => { body += chunk.toString('utf8'); });
    request.on('end', () => {
      received.push({ path: request.url ?? '', headers: request.headers, body });
      response.statusCode = 204;
      response.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${String(port)}`,
    received,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** The receiver's check, written from the documented algorithm rather than imported from the platform. */
function signatureVerifies(secret: string, header: string, body: string): boolean {
  const match = /^t=(\d+),v1=([0-9a-f]+)$/.exec(header);
  if (match === null) return false;
  const expected = createHmac('sha256', secret).update(`${match[1]}.${body}`).digest('hex');
  return expected === match[2];
}

test.describe('Outbound event webhooks — API E2E', () => {
  test('a human step sends a signed task.created to the subscribed workspace only; completing it sends task.completed', async ({ request }) => {
    const receiver = await startReceiver();
    const stamp = Date.now();
    const workflowName = `e2e-outbound-webhooks-${stamp}`;
    const otherWorkspace = `e2e-webhooks-other-${stamp}`;
    await seedPostgresOrganizationNamespace(otherWorkspace, TEST_USER_ID, 'Webhooks Other Org');

    try {
      const createRes = await request.post(`/api/namespaces/${TEST_ORG_HANDLE}/webhook-subscriptions`, {
        headers: JSON_HEADERS,
        data: { url: `${receiver.baseUrl}/subscribed`, events: ['task.created', 'task.completed'], workflowName },
      });
      expect(createRes.status(), await createRes.text()).toBe(201);
      const created = CreateWebhookSubscriptionOutputSchema.parse(await createRes.json());

      const otherRes = await request.post(`/api/namespaces/${otherWorkspace}/webhook-subscriptions`, {
        headers: JSON_HEADERS,
        data: { url: `${receiver.baseUrl}/other`, events: ['task.created', 'task.completed', 'run.completed'] },
      });
      expect(otherRes.status(), await otherRes.text()).toBe(201);

      const runId = await startRun(request, {
        name: workflowName,
        title: workflowName,
        steps: [
          {
            id: 'sign-off',
            name: 'Sign off',
            type: 'review',
            executor: 'human',
            allowedRoles: ['operator'],
            verdicts: { accept: { target: 'done' }, reject: { target: 'done' } },
          },
          { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
        ],
        transitions: [],
      });

      const eventsFor = (type: WebhookEvent['type']) =>
        receiver.received
          .filter((entry) => entry.path === '/subscribed')
          .map((entry) => ({ entry, event: WebhookEventSchema.parse(JSON.parse(entry.body)) }))
          .find(({ event }) => event.type === type && event.runId === runId) ?? null;

      const taskCreated = await pollUntil(async () => eventsFor('task.created'), { description: 'task.created delivery' });
      expect(taskCreated.event).toMatchObject({
        namespace: TEST_ORG_HANDLE,
        workflow: { name: workflowName },
        stepId: 'sign-off',
        taskKind: 'verdict',
      });
      expect(taskCreated.entry.headers['mediforce-event-id']).toBe(taskCreated.event.id);
      expect(signatureVerifies(
        created.signingSecret,
        String(taskCreated.entry.headers['mediforce-signature']),
        taskCreated.entry.body,
      )).toBe(true);

      // Thin event, authenticated read: the receiver pulls the context with its own credential.
      const contextPath = new URL(taskCreated.event.links.context!).pathname;
      const contextRes = await request.get(contextPath, { headers: AUTH_HEADERS });
      expect(contextRes.status(), await contextRes.text()).toBe(200);

      const completePath = new URL(taskCreated.event.links.complete!).pathname;
      const completeRes = await request.post(completePath, {
        headers: JSON_HEADERS,
        data: { kind: 'verdict', verdict: 'accept' },
      });
      expect(completeRes.status(), await completeRes.text()).toBe(200);

      const taskCompleted = await pollUntil(async () => eventsFor('task.completed'), { description: 'task.completed delivery' });
      expect(taskCompleted.event.taskId).toBe(taskCreated.event.taskId);

      const deliveriesRes = await request.get(
        `/api/namespaces/${TEST_ORG_HANDLE}/webhook-deliveries?subscriptionId=${created.subscription.id}`,
        { headers: AUTH_HEADERS },
      );
      expect(deliveriesRes.status()).toBe(200);
      const { deliveries } = ListWebhookDeliveriesOutputSchema.parse(await deliveriesRes.json());
      expect(deliveries.filter((delivery) => delivery.runId === runId).map((delivery) => [delivery.event.type, delivery.status]).sort())
        .toEqual([['task.completed', 'delivered'], ['task.created', 'delivered']]);

      const otherDeliveriesRes = await request.get(`/api/namespaces/${otherWorkspace}/webhook-deliveries`, { headers: AUTH_HEADERS });
      const otherDeliveries = ListWebhookDeliveriesOutputSchema.parse(await otherDeliveriesRes.json()).deliveries;
      expect(otherDeliveries.filter((delivery) => delivery.runId === runId)).toEqual([]);
      expect(receiver.received.filter((entry) => entry.path === '/other')).toEqual([]);

      const deleteRes = await request.delete(
        `/api/namespaces/${TEST_ORG_HANDLE}/webhook-subscriptions/${created.subscription.id}`,
        { headers: AUTH_HEADERS },
      );
      expect(deleteRes.status()).toBe(200);
    } finally {
      await receiver.close();
    }
  });

  test('refuses a plain-http receiver that is not localhost', async ({ request }) => {
    const res = await request.post(`/api/namespaces/${TEST_ORG_HANDLE}/webhook-subscriptions`, {
      headers: JSON_HEADERS,
      data: { url: 'http://hooks.example/in', events: ['task.created'] },
    });
    expect(res.status()).toBe(400);
  });
});
