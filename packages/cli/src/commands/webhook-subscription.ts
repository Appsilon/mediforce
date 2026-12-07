import {
  WEBHOOK_EVENT_TYPES,
  WebhookDeliveryStatusSchema,
  WebhookEventTypeSchema,
  type WebhookEventType,
} from '@mediforce/platform-core';
import { defineCommand, enumArg, parsePositiveIntArg } from '../define-command';
import { columnWidth, printError, printJson, printKv } from '../output';

/**
 * Outbound event webhooks (ADR-0033): a workspace's subscriptions and the
 * outbox of deliveries to them. Every command needs workspace owner/admin.
 */

const NAMESPACE_ARG = { type: 'string', required: true, description: 'Workspace handle' } as const;

function table(output: { stdout: (line: string) => void }, headers: readonly string[], rows: readonly (readonly string[])[]): void {
  const widths = headers.map((header, index) => columnWidth(header, rows, (row) => row[index] ?? ''));
  const line = (cells: readonly string[]): string =>
    `  ${cells.map((cell, index) => cell.padEnd(widths[index] ?? 0)).join('  ')}`.trimEnd();
  output.stdout(line(headers));
  for (const row of rows) output.stdout(line(row));
}

export const webhookSubscriptionListCommand = defineCommand({
  name: 'mediforce webhook-subscription list',
  description: "List a workspace's webhook subscriptions (owner/admin).",
  args: { namespace: NAMESPACE_ARG },
  async run({ args, output, mediforce, jsonMode }) {
    const result = await mediforce.webhookSubscriptions.list({ namespaceHandle: args.namespace });
    if (jsonMode) {
      printJson(output, result);
      return 0;
    }
    if (result.subscriptions.length === 0) {
      output.stdout(`No webhook subscriptions in '${args.namespace}' — no events are sent.`);
      return 0;
    }
    output.stdout(`Webhook subscriptions (${String(result.subscriptions.length)}):`);
    table(
      output,
      ['ID', 'URL', 'EVENTS', 'WORKFLOW', 'ENABLED'],
      result.subscriptions.map((subscription) => [
        subscription.id,
        subscription.url,
        subscription.events.join(','),
        subscription.workflowName ?? 'all',
        subscription.enabled === true ? 'yes' : 'no',
      ]),
    );
    return 0;
  },
});

export const webhookSubscriptionCreateCommand = defineCommand({
  name: 'mediforce webhook-subscription create',
  description: 'Subscribe a URL to workspace events. Prints the signing secret once.',
  args: {
    namespace: NAMESPACE_ARG,
    url: { type: 'string', required: true, description: 'Receiver URL (https://; http:// only for localhost)' },
    events: {
      type: 'string',
      required: true,
      description: `Comma-separated: ${WEBHOOK_EVENT_TYPES.join(', ')}`,
    },
    workflow: { type: 'string', description: 'Only runs of this workflow (default: every workflow)' },
  },
  async run({ args, output, mediforce, jsonMode }) {
    const events: WebhookEventType[] = [];
    for (const raw of args.events.split(',').map((value) => value.trim()).filter((value) => value !== '')) {
      const parsed = WebhookEventTypeSchema.safeParse(raw);
      if (parsed.success === false) {
        printError(output, { error: `Unknown event '${raw}'. Known: ${WEBHOOK_EVENT_TYPES.join(', ')}` }, jsonMode);
        return 2;
      }
      events.push(parsed.data);
    }

    const result = await mediforce.webhookSubscriptions.create({
      namespaceHandle: args.namespace,
      url: args.url,
      events,
      ...(args.workflow !== undefined ? { workflowName: args.workflow } : {}),
    });

    if (jsonMode) {
      printJson(output, result);
      return 0;
    }
    output.stdout(`Signing secret (shown once — store it now): ${result.signingSecret}`);
    output.stdout('');
    printKv(output, [
      ['id', result.subscription.id],
      ['url', result.subscription.url],
      ['events', result.subscription.events.join(', ')],
      ['workflow', result.subscription.workflowName ?? 'all'],
    ]);
    output.stdout('');
    output.stdout('Verify each request: Mediforce-Signature is t=<unix>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>.');
    return 0;
  },
});

function toggleCommand(enabled: boolean) {
  const verb = enabled === true ? 'enable' : 'disable';
  return defineCommand({
    name: `mediforce webhook-subscription ${verb}`,
    description: enabled === true
      ? 'Enable a webhook subscription.'
      : 'Disable a webhook subscription; it gets no new deliveries until enabled again.',
    args: {
      id: { type: 'positional', required: true, description: 'Subscription id (from `webhook-subscription list`)' },
      namespace: NAMESPACE_ARG,
    },
    async run({ args, output, mediforce, jsonMode }) {
      const result = await mediforce.webhookSubscriptions.update({ namespaceHandle: args.namespace, id: args.id, enabled });
      if (jsonMode) {
        printJson(output, result);
        return 0;
      }
      output.stdout(`${enabled === true ? 'Enabled' : 'Disabled'} webhook subscription ${result.subscription.id} (${result.subscription.url})`);
      return 0;
    },
  });
}

export const webhookSubscriptionEnableCommand = toggleCommand(true);
export const webhookSubscriptionDisableCommand = toggleCommand(false);

export const webhookSubscriptionDeleteCommand = defineCommand({
  name: 'mediforce webhook-subscription delete',
  description: 'Delete a webhook subscription and its queued deliveries.',
  args: {
    id: { type: 'positional', required: true, description: 'Subscription id (from `webhook-subscription list`)' },
    namespace: NAMESPACE_ARG,
  },
  async run({ args, output, mediforce, jsonMode }) {
    const result = await mediforce.webhookSubscriptions.delete({ namespaceHandle: args.namespace, id: args.id });
    if (jsonMode) {
      printJson(output, result);
      return 0;
    }
    output.stdout(`Deleted webhook subscription ${result.subscription.id} (${result.subscription.url})`);
    return 0;
  },
});

export const webhookSubscriptionTestCommand = defineCommand({
  name: 'mediforce webhook-subscription test',
  description: 'Send one signed ping to the subscription URL now and print the answer.',
  args: {
    id: { type: 'positional', required: true, description: 'Subscription id (from `webhook-subscription list`)' },
    namespace: NAMESPACE_ARG,
  },
  async run({ args, output, mediforce, jsonMode }) {
    const result = await mediforce.webhookSubscriptions.test({ namespaceHandle: args.namespace, id: args.id });
    if (jsonMode) {
      printJson(output, result);
      return result.delivered === true ? 0 : 1;
    }
    if (result.delivered === true) {
      output.stdout(`Delivered: the receiver answered HTTP ${String(result.status)}.`);
      return 0;
    }
    output.stderr(`Not delivered: ${result.error ?? 'no answer'}`);
    return 1;
  },
});

export const webhookSubscriptionDeliveriesCommand = defineCommand({
  name: 'mediforce webhook-subscription deliveries',
  description: 'List webhook deliveries, newest first: pending, delivered and dead.',
  args: {
    namespace: NAMESPACE_ARG,
    subscription: { type: 'string', description: 'Only this subscription' },
    status: enumArg(WebhookDeliveryStatusSchema.options, { description: 'Only deliveries in this status' }),
    limit: { type: 'string', description: 'How many (default 50, max 200)' },
  },
  async run({ args, output, mediforce, jsonMode }) {
    const limit = parsePositiveIntArg(args.limit);
    if (limit === 'invalid') {
      printError(output, { error: `--limit must be a positive integer, got '${String(args.limit)}'` }, jsonMode);
      return 2;
    }
    const result = await mediforce.webhookDeliveries.list({
      namespaceHandle: args.namespace,
      ...(args.subscription !== undefined ? { subscriptionId: args.subscription } : {}),
      ...(args.status !== undefined ? { status: args.status } : {}),
      ...(limit !== undefined ? { limit } : {}),
    });
    if (jsonMode) {
      printJson(output, result);
      return 0;
    }
    if (result.deliveries.length === 0) {
      output.stdout('No webhook deliveries.');
      return 0;
    }
    table(
      output,
      ['ID', 'EVENT', 'RUN', 'STATUS', 'ATTEMPTS', 'LAST', 'CREATED'],
      result.deliveries.map((delivery) => [
        delivery.id,
        delivery.event.type,
        delivery.runId,
        delivery.status,
        String(delivery.attempts),
        delivery.lastError ?? (delivery.lastResponseStatus === null ? '-' : `HTTP ${String(delivery.lastResponseStatus)}`),
        delivery.createdAt,
      ]),
    );
    return 0;
  },
});
