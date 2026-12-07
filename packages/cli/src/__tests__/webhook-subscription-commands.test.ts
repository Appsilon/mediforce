import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  webhookSubscriptionCreateCommand,
  webhookSubscriptionDeliveriesCommand,
  webhookSubscriptionDisableCommand,
  webhookSubscriptionListCommand,
  webhookSubscriptionTestCommand,
} from '../commands/webhook-subscription';
import { captureOutput, jsonResponse } from './test-helpers';

beforeEach(() => {
  vi.restoreAllMocks();
});

const BASE_ENV = { MEDIFORCE_API_KEY: 'k' };

const SUBSCRIPTION = {
  id: 'sub-1',
  namespace: 'acme',
  url: 'https://hooks.example/in',
  events: ['task.created', 'run.failed'],
  workflowName: null,
  enabled: true,
  createdBy: 'uid-ada',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

describe('webhook-subscription list', () => {
  it('prints each subscription', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ subscriptions: [SUBSCRIPTION] }));
    const output = captureOutput();

    const code = await webhookSubscriptionListCommand({ argv: ['--namespace', 'acme'], env: BASE_ENV, output });

    expect(code).toBe(0);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain('/api/namespaces/acme/webhook-subscriptions');
    expect(output.stdoutLines.join('\n')).toMatch(/sub-1\s+https:\/\/hooks\.example\/in\s+task\.created,run\.failed\s+all\s+yes/);
  });
});

describe('webhook-subscription create', () => {
  it('POSTs the parsed event list and prints the signing secret once', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ subscription: SUBSCRIPTION, signingSecret: 'whsec_abc' }, 201),
    );
    const output = captureOutput();

    const code = await webhookSubscriptionCreateCommand({
      argv: ['--namespace', 'acme', '--url', 'https://hooks.example/in', '--events', 'task.created, run.failed'],
      env: BASE_ENV,
      output,
    });

    expect(code).toBe(0);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(String(url)).toContain('/api/namespaces/acme/webhook-subscriptions');
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({
      url: 'https://hooks.example/in',
      events: ['task.created', 'run.failed'],
    });
    expect(output.stdoutLines.join('\n')).toMatch(/Signing secret \(shown once.*\): whsec_abc/);
  });

  it('refuses an unknown event before calling the API', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const output = captureOutput();

    const code = await webhookSubscriptionCreateCommand({
      argv: ['--namespace', 'acme', '--url', 'https://hooks.example/in', '--events', 'task.viewed'],
      env: BASE_ENV,
      output,
    });

    expect(code).toBe(2);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(output.stderrLines.join('\n')).toMatch(/Unknown event 'task\.viewed'/);
  });
});

describe('webhook-subscription disable', () => {
  it('PATCHes enabled=false', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ subscription: { ...SUBSCRIPTION, enabled: false } }),
    );
    const output = captureOutput();

    const code = await webhookSubscriptionDisableCommand({ argv: ['sub-1', '--namespace', 'acme'], env: BASE_ENV, output });

    expect(code).toBe(0);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(String(url)).toContain('/api/namespaces/acme/webhook-subscriptions/sub-1');
    expect((init as RequestInit).method).toBe('PATCH');
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ enabled: false });
  });
});

describe('webhook-subscription test', () => {
  it('exits 1 and says why when the receiver did not accept the ping', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ delivered: false, status: 500, error: 'HTTP 500' }));
    const output = captureOutput();

    const code = await webhookSubscriptionTestCommand({ argv: ['sub-1', '--namespace', 'acme'], env: BASE_ENV, output });

    expect(code).toBe(1);
    expect(output.stderrLines.join('\n')).toMatch(/Not delivered: HTTP 500/);
  });
});

describe('webhook-subscription deliveries', () => {
  it('passes the filters through and prints each delivery', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({
      deliveries: [{
        id: 'del-1', subscriptionId: 'sub-1', namespace: 'acme', runId: 'run-1',
        event: {
          id: 'evt-1', type: 'task.created', occurredAt: '2026-12-01T10:00:00.000Z', namespace: 'acme',
          workflow: { name: 'intake', version: '1' }, runId: 'run-1', links: { run: 'https://mediforce.example/api/runs/run-1' },
        },
        status: 'dead', attempts: 9, nextAttemptAt: '2026-12-02T10:00:00.000Z', lastAttemptAt: '2026-12-02T09:00:00.000Z',
        lastResponseStatus: 503, lastError: 'HTTP 503', createdAt: '2026-12-01T10:00:00.000Z', deliveredAt: null,
      }],
    }));
    const output = captureOutput();

    const code = await webhookSubscriptionDeliveriesCommand({
      argv: ['--namespace', 'acme', '--status', 'dead', '--limit', '5'],
      env: BASE_ENV,
      output,
    });

    expect(code).toBe(0);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toMatch(/\/api\/namespaces\/acme\/webhook-deliveries\?status=dead&limit=5/);
    expect(output.stdoutLines.join('\n')).toMatch(/del-1\s+task\.created\s+run-1\s+dead\s+9\s+HTTP 503/);
  });
});
