import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { WebhookDelivery, WebhookSubscription } from '@mediforce/platform-core';

const listMock = vi.fn();
const createMock = vi.fn();
const updateMock = vi.fn();
const deleteMock = vi.fn();
const testMock = vi.fn();
const listDeliveriesMock = vi.fn();

vi.mock('@/lib/mediforce', () => ({
  ApiError: class ApiError extends Error {},
  mediforce: {
    webhookSubscriptions: {
      list: (...args: unknown[]) => listMock(...args),
      create: (...args: unknown[]) => createMock(...args),
      update: (...args: unknown[]) => updateMock(...args),
      delete: (...args: unknown[]) => deleteMock(...args),
      test: (...args: unknown[]) => testMock(...args),
    },
    webhookDeliveries: {
      list: (...args: unknown[]) => listDeliveriesMock(...args),
    },
  },
}));

import { WebhookSubscriptionsSection } from '../webhook-subscriptions-section';

const RECEIVER_URL = 'https://hooks.acme.dev/mediforce';

function subscription(overrides: Partial<WebhookSubscription> & Pick<WebhookSubscription, 'id'>): WebhookSubscription {
  return {
    namespace: 'acme',
    url: RECEIVER_URL,
    events: ['task.created', 'run.failed'],
    workflowName: null,
    enabled: true,
    createdBy: 'owner-uid',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

function delivery(overrides: Partial<WebhookDelivery> & Pick<WebhookDelivery, 'id'>): WebhookDelivery {
  return {
    subscriptionId: 'sub-1',
    namespace: 'acme',
    runId: 'run-42',
    event: {
      id: 'evt-1',
      type: 'run.failed',
      occurredAt: '2026-11-02T00:00:00.000Z',
      namespace: 'acme',
      workflow: { name: 'supply-chain-review', version: '1' },
      runId: 'run-42',
      links: { run: 'https://app.mediforce.dev/api/runs/run-42' },
    },
    status: 'dead',
    attempts: 7,
    nextAttemptAt: '2026-11-02T00:00:00.000Z',
    lastAttemptAt: '2026-11-02T00:00:00.000Z',
    lastResponseStatus: 500,
    lastError: 'Internal Server Error',
    createdAt: '2026-11-02T00:00:00.000Z',
    deliveredAt: null,
    ...overrides,
  };
}

function renderSection() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <WebhookSubscriptionsSection handle="acme" />
    </QueryClientProvider>,
  );
}

describe('WebhookSubscriptionsSection', () => {
  beforeEach(() => {
    listMock.mockReset();
    createMock.mockReset();
    updateMock.mockReset();
    deleteMock.mockReset();
    testMock.mockReset();
    listDeliveriesMock.mockReset();
    listDeliveriesMock.mockResolvedValue({ deliveries: [] });
  });

  it('says nothing is sent when the workspace has no subscriptions', async () => {
    listMock.mockResolvedValue({ subscriptions: [] });
    renderSection();

    expect(await screen.findByText('No webhooks yet — no events are sent anywhere.')).toBeInTheDocument();
    expect(listMock).toHaveBeenCalledWith({ namespaceHandle: 'acme' });
  });

  it('lists subscriptions with their events, workflow filter and recent deliveries', async () => {
    listMock.mockResolvedValue({
      subscriptions: [
        subscription({ id: 'sub-1' }),
        subscription({ id: 'sub-2', url: 'https://other.acme.dev/hook', workflowName: 'supply-chain-review', enabled: false }),
      ],
    });
    listDeliveriesMock.mockResolvedValue({ deliveries: [delivery({ id: 'del-1' })] });
    renderSection();

    const list = await screen.findByRole('list', { name: 'Webhook subscriptions' });
    expect(within(list).getByText(RECEIVER_URL)).toBeInTheDocument();
    expect(within(list).getByText('· All workflows')).toBeInTheDocument();
    expect(within(list).getByText('· supply-chain-review')).toBeInTheDocument();
    expect(within(list).getAllByText('task.created')).toHaveLength(2);
    expect(within(list).getByLabelText(`Enable webhook ${RECEIVER_URL}`)).toBeChecked();
    expect(within(list).getByLabelText('Enable webhook https://other.acme.dev/hook')).not.toBeChecked();

    const deliveries = await screen.findByRole('table', { name: 'Recent webhook deliveries' });
    expect(within(deliveries).getByText('run-42')).toBeInTheDocument();
    expect(within(deliveries).getByText('dead')).toBeInTheDocument();
    expect(within(deliveries).getByText('HTTP 500: Internal Server Error')).toBeInTheDocument();
    expect(listDeliveriesMock).toHaveBeenCalledWith({ namespaceHandle: 'acme', limit: 20 });
  });

  it('rejects a plain-http URL to a remote host before calling the API', async () => {
    listMock.mockResolvedValue({ subscriptions: [] });
    const user = userEvent.setup();
    renderSection();

    await screen.findByText('No webhooks yet — no events are sent anywhere.');
    await user.click(screen.getByRole('button', { name: 'Add webhook' }));
    await user.type(screen.getByLabelText('URL'), 'http://hooks.acme.dev/mediforce');
    await user.click(screen.getByLabelText('task.created'));
    await user.click(screen.getByRole('button', { name: 'Add webhook' }));

    expect(screen.getByText(/URL must be https:\/\//)).toBeInTheDocument();
    expect(createMock).not.toHaveBeenCalled();
  });

  it('requires at least one event', async () => {
    listMock.mockResolvedValue({ subscriptions: [] });
    const user = userEvent.setup();
    renderSection();

    await screen.findByText('No webhooks yet — no events are sent anywhere.');
    await user.click(screen.getByRole('button', { name: 'Add webhook' }));
    await user.type(screen.getByLabelText('URL'), RECEIVER_URL);
    await user.click(screen.getByRole('button', { name: 'Add webhook' }));

    expect(screen.getByText('Pick at least one event.')).toBeInTheDocument();
    expect(createMock).not.toHaveBeenCalled();
  });

  it('creates a subscription and shows its signing secret once', async () => {
    listMock.mockResolvedValue({ subscriptions: [] });
    createMock.mockResolvedValue({
      subscription: subscription({ id: 'sub-new', events: ['task.created', 'run.completed'], workflowName: 'supply-chain-review' }),
      signingSecret: 'whsec_secretsecret',
    });
    const user = userEvent.setup();
    renderSection();

    await screen.findByText('No webhooks yet — no events are sent anywhere.');
    await user.click(screen.getByRole('button', { name: 'Add webhook' }));
    await user.type(screen.getByLabelText('URL'), RECEIVER_URL);
    await user.click(screen.getByLabelText('run.completed'));
    await user.click(screen.getByLabelText('task.created'));
    await user.type(screen.getByLabelText(/Workflow/), 'supply-chain-review');
    await user.click(screen.getByRole('button', { name: 'Add webhook' }));

    expect(createMock).toHaveBeenCalledWith({
      namespaceHandle: 'acme',
      url: RECEIVER_URL,
      events: ['task.created', 'run.completed'],
      workflowName: 'supply-chain-review',
    });
    expect(await screen.findByLabelText('Signing secret')).toHaveValue('whsec_secretsecret');
    expect(screen.getByText(/cannot be shown again/)).toBeInTheDocument();
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(2));

    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByLabelText('Signing secret')).toBeNull();
  });

  it('disables a subscription through the client', async () => {
    listMock.mockResolvedValue({ subscriptions: [subscription({ id: 'sub-1' })] });
    updateMock.mockResolvedValue({ subscription: subscription({ id: 'sub-1', enabled: false }) });
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByLabelText(`Enable webhook ${RECEIVER_URL}`));

    await waitFor(() => expect(updateMock).toHaveBeenCalledWith({ namespaceHandle: 'acme', id: 'sub-1', enabled: false }));
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(2));
  });

  it('shows the result of a test ping inline', async () => {
    listMock.mockResolvedValue({ subscriptions: [subscription({ id: 'sub-1' })] });
    testMock.mockResolvedValue({ delivered: false, status: 404, error: 'Not Found' });
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole('button', { name: `Send test event to ${RECEIVER_URL}` }));

    expect(testMock).toHaveBeenCalledWith({ namespaceHandle: 'acme', id: 'sub-1' });
    expect(await screen.findByText('Failed (HTTP 404): Not Found')).toBeInTheDocument();
  });

  it('deletes only after confirmation', async () => {
    listMock.mockResolvedValue({ subscriptions: [subscription({ id: 'sub-1' })] });
    deleteMock.mockResolvedValue({ subscription: subscription({ id: 'sub-1' }) });
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole('button', { name: `Delete webhook ${RECEIVER_URL}` }));
    expect(deleteMock).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));

    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith({ namespaceHandle: 'acme', id: 'sub-1' }));
  });
});
