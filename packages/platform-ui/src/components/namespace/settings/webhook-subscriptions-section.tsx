'use client';

import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { WEBHOOK_EVENT_TYPES } from '@mediforce/platform-core';
import type {
  WebhookDelivery,
  WebhookDeliveryStatus,
  WebhookEventType,
  WebhookSubscription,
} from '@mediforce/platform-core';
import { isAllowedWebhookUrl } from '@mediforce/platform-api/contract';
import type {
  CreateWebhookSubscriptionOutput,
  TestWebhookSubscriptionOutput,
} from '@mediforce/platform-api/contract';
import { OneTimeSecretCard } from './one-time-secret-card';
import { useWebhookSubscriptions } from '@/hooks/use-webhook-subscriptions';

/**
 * Outbound event webhooks (ADR-0033) — workspace owner/admin only; the caller
 * does not render this for anybody else.
 *
 * The signing secret is shown once and then never again, so the freshly
 * created subscription gets a persistent card with a copy button rather than a
 * toast that can be missed.
 */
export function WebhookSubscriptionsSection({ handle }: { handle: string }) {
  const {
    subscriptions,
    deliveries,
    loading,
    error: listError,
    deliveriesError,
    create,
    setEnabled,
    remove,
    sendTest,
  } = useWebhookSubscriptions(handle);

  const [showForm, setShowForm] = useState(false);
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState<WebhookEventType[]>([]);
  const [workflowName, setWorkflowName] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreateWebhookSubscriptionOutput | null>(null);
  const [testResults, setTestResults] = useState<Record<string, TestWebhookSubscriptionOutput>>({});
  const [testingId, setTestingId] = useState<string | null>(null);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);

  function openForm() {
    setError(null);
    setUrl('');
    setEvents([]);
    setWorkflowName('');
    setShowForm(true);
  }

  function toggleEvent(eventType: WebhookEventType) {
    setEvents((current) =>
      current.includes(eventType)
        ? current.filter((selected) => selected !== eventType)
        : [...current, eventType],
    );
  }

  async function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const trimmedUrl = url.trim();
    if (isAllowedWebhookUrl(trimmedUrl) === false) {
      setError('URL must be https:// (http:// is allowed for localhost only), without credentials.');
      return;
    }
    if (events.length === 0) {
      setError('Pick at least one event.');
      return;
    }
    setCreating(true);
    try {
      const trimmedWorkflow = workflowName.trim();
      const result = await create({
        url: trimmedUrl,
        // Keep the canonical order, not the click order.
        events: WEBHOOK_EVENT_TYPES.filter((eventType) => events.includes(eventType)),
        ...(trimmedWorkflow !== '' ? { workflowName: trimmedWorkflow } : {}),
      });
      setCreated(result);
      setShowForm(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to create webhook.');
    } finally {
      setCreating(false);
    }
  }

  async function handleToggle(subscription: WebhookSubscription) {
    setError(null);
    try {
      await setEnabled(subscription.id, subscription.enabled === false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update webhook.');
    }
  }

  async function handleTest(id: string) {
    setError(null);
    setTestingId(id);
    try {
      const result = await sendTest(id);
      setTestResults((current) => ({ ...current, [id]: result }));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to send test event.');
    } finally {
      setTestingId(null);
    }
  }

  async function handleDelete(id: string) {
    setError(null);
    setConfirmingDeleteId(null);
    try {
      await remove(id);
      // The secret of a deleted subscription verifies nothing; drop the card.
      if (created?.subscription.id === id) setCreated(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to delete webhook.');
    }
  }

  return (
    <div className="mb-10">
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Webhooks
        </h2>
        {showForm === false && (
          <button
            type="button"
            onClick={openForm}
            className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted transition-colors"
          >
            Add webhook
          </button>
        )}
      </div>

      <p className="mb-4 text-xs text-muted-foreground">
        The platform POSTs a signed event to each URL when a task is created or completed, or a run
        pauses, completes, fails or is cancelled. The payload carries ids and links only — the
        receiver reads the rest with its own personal access token. Verify the{' '}
        <code className="font-mono">Mediforce-Signature</code> header with the signing secret.
      </p>

      {created !== null && (
        <OneTimeSecretCard
          key={created.signingSecret}
          icon={<KeyRound className="h-4 w-4" />}
          title="Webhook created — copy its signing secret now"
          value={created.signingSecret}
          valueLabel="Signing secret"
          note="This secret cannot be shown again. Lost it? Add the webhook again and delete this one."
          onDismiss={() => setCreated(null)}
         />
      )}

      {error !== null && (
        <p className="mb-3 text-xs text-destructive">{error}</p>
      )}

      {showForm === true && (
        <form onSubmit={handleCreate} noValidate className="mb-4 flex flex-col gap-3 rounded-lg border bg-card px-4 py-5">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="webhookUrl" className="text-sm font-medium">URL</label>
            <input
              id="webhookUrl"
              type="url"
              maxLength={2048}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com/mediforce-events"
              className="rounded-md border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
              disabled={creating}
              required
            />
          </div>

          <fieldset className="flex flex-col gap-1.5" disabled={creating}>
            <legend className="mb-1.5 text-sm font-medium">Events</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {WEBHOOK_EVENT_TYPES.map((eventType) => (
                <label key={eventType} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={events.includes(eventType)}
                    onChange={() => toggleEvent(eventType)}
                  />
                  <span className="font-mono text-xs">{eventType}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="webhookWorkflow" className="text-sm font-medium">
              Workflow <span className="text-muted-foreground">(blank = all workflows)</span>
            </label>
            <input
              id="webhookWorkflow"
              type="text"
              value={workflowName}
              onChange={(e) => setWorkflowName(e.target.value)}
              placeholder="e.g. supply-chain-review"
              className="rounded-md border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
              disabled={creating}
            />
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              disabled={creating}
              className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors"
            >
              {creating === true ? 'Adding…' : 'Add webhook'}
            </button>
          </div>
        </form>
      )}

      {loading === true ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : listError !== null ? (
        // "No webhooks" and "we could not read them" are opposite facts that
        // would otherwise render identically — an admin must not conclude
        // nothing is being sent because the read failed.
        <p className="text-sm text-destructive">Could not load webhooks: {listError.message}</p>
      ) : subscriptions.length === 0 ? (
        <p className="text-sm text-muted-foreground">No webhooks yet — no events are sent anywhere.</p>
      ) : (
        <ul aria-label="Webhook subscriptions" className="divide-y rounded-lg border">
          {subscriptions.map((subscription) => (
            <WebhookSubscriptionRow
              key={subscription.id}
              subscription={subscription}
              testResult={testResults[subscription.id]}
              testing={testingId === subscription.id}
              confirmingDelete={confirmingDeleteId === subscription.id}
              onToggle={() => handleToggle(subscription)}
              onTest={() => handleTest(subscription.id)}
              onAskDelete={() => setConfirmingDeleteId(subscription.id)}
              onCancelDelete={() => setConfirmingDeleteId(null)}
              onConfirmDelete={() => handleDelete(subscription.id)}
            />
          ))}
        </ul>
      )}

      {subscriptions.length > 0 && (
        <RecentDeliveries deliveries={deliveries} error={deliveriesError} />
      )}
    </div>
  );
}

function WebhookSubscriptionRow({
  subscription,
  testResult,
  testing,
  confirmingDelete,
  onToggle,
  onTest,
  onAskDelete,
  onCancelDelete,
  onConfirmDelete,
}: {
  subscription: WebhookSubscription;
  testResult: TestWebhookSubscriptionOutput | undefined;
  testing: boolean;
  confirmingDelete: boolean;
  onToggle: () => void;
  onTest: () => void;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
}) {
  return (
    <li className="flex flex-col gap-2 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 break-all font-mono text-xs">{subscription.url}</span>
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={subscription.enabled}
            onChange={onToggle}
            aria-label={`Enable webhook ${subscription.url}`}
          />
          {subscription.enabled === true ? 'Enabled' : 'Disabled'}
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {subscription.events.map((eventType) => (
          <span key={eventType} className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px]">
            {eventType}
          </span>
        ))}
        <span className="text-xs text-muted-foreground">
          · {subscription.workflowName ?? 'All workflows'}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onTest}
          disabled={testing}
          aria-label={`Send test event to ${subscription.url}`}
          className="rounded-md border px-3 py-1 text-xs font-medium hover:bg-muted transition-colors disabled:opacity-50"
        >
          {testing === true ? 'Sending…' : 'Send test'}
        </button>
        {testResult !== undefined && <TestResult result={testResult} />}
        <div className="ml-auto flex items-center gap-2">
          {confirmingDelete === true ? (
            <>
              <span className="text-xs text-muted-foreground">Delete this webhook and its queued deliveries?</span>
              <button
                type="button"
                onClick={onConfirmDelete}
                className="text-xs font-medium text-destructive hover:underline"
              >
                Confirm delete
              </button>
              <button
                type="button"
                onClick={onCancelDelete}
                className="text-xs font-medium hover:underline"
              >
                Cancel
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onAskDelete}
              aria-label={`Delete webhook ${subscription.url}`}
              className="text-xs font-medium text-destructive hover:underline"
            >
              Delete
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

function TestResult({ result }: { result: TestWebhookSubscriptionOutput }) {
  const statusText = result.status === null ? 'no response' : `HTTP ${result.status}`;
  if (result.delivered === true) {
    return <span className="text-xs text-green-700 dark:text-green-400">Delivered ({statusText})</span>;
  }
  return (
    <span className="text-xs text-destructive">
      Failed ({statusText}){result.error !== null ? `: ${result.error}` : ''}
    </span>
  );
}

const DELIVERY_STATUS_STYLE: Record<WebhookDeliveryStatus, string> = {
  pending: 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
  delivered: 'bg-green-100 text-green-800 dark:bg-green-950/40 dark:text-green-300',
  dead: 'bg-red-100 text-red-800 dark:bg-red-950/40 dark:text-red-300',
};

function lastOutcome(delivery: WebhookDelivery): string {
  if (delivery.lastError !== null) {
    return delivery.lastResponseStatus === null
      ? delivery.lastError
      : `HTTP ${delivery.lastResponseStatus}: ${delivery.lastError}`;
  }
  return delivery.lastResponseStatus === null ? '—' : `HTTP ${delivery.lastResponseStatus}`;
}

function RecentDeliveries({ deliveries, error }: { deliveries: WebhookDelivery[]; error: Error | null }) {
  return (
    <div className="mt-6">
      <h3 className="mb-2 text-xs font-medium text-muted-foreground">Recent deliveries</h3>
      {error !== null ? (
        <p className="text-sm text-destructive">Could not load deliveries: {error.message}</p>
      ) : deliveries.length === 0 ? (
        <p className="text-sm text-muted-foreground">No deliveries yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table aria-label="Recent webhook deliveries" className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Event</th>
                <th className="px-4 py-2 font-medium">Run</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 font-medium">Attempts</th>
                <th className="px-4 py-2 font-medium">Last result</th>
                <th className="px-4 py-2 font-medium">Time</th>
              </tr>
            </thead>
            <tbody>
              {deliveries.map((delivery) => (
                <tr key={delivery.id} className="border-b last:border-b-0">
                  <td className="px-4 py-2 font-mono text-xs">{delivery.event.type}</td>
                  <td className="px-4 py-2 font-mono text-xs">{delivery.event.runId}</td>
                  <td className="px-4 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${DELIVERY_STATUS_STYLE[delivery.status]}`}>
                      {delivery.status}
                    </span>
                  </td>
                  <td className="px-4 py-2">{delivery.attempts}</td>
                  <td className="px-4 py-2 text-xs text-muted-foreground">{lastOutcome(delivery)}</td>
                  <td className="px-4 py-2 text-xs text-muted-foreground">
                    {new Date(delivery.createdAt).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
