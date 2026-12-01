import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import {
  WEBHOOK_SIGNING_SECRET_PREFIX,
  nextWebhookAttemptAt,
  type ClaimedWebhookDelivery,
  type HumanTask,
  type HumanTaskRepository,
  type ProcessInstance,
  type ProcessInstanceRepository,
  type UpdateRunOptions,
  type WebhookEvent,
  type WebhookEventType,
  type WebhookPingEvent,
  type WebhookRepository,
  type WebhookTaskKind,
} from '@mediforce/platform-core';
import { resolveTaskKind } from '@mediforce/workflow-engine';
import { publicOnlyFetch, resolvesToPublicAddresses } from './public-only-fetch';

/**
 * Outbound event webhooks (ADR-0033).
 *
 *   record  — `withWebhookEvents` wraps the run and task repositories, so every
 *             path that creates a task or changes a run's status writes outbox
 *             rows, whichever code path it is (engine, auto-runner, agent
 *             runtime, cancel, heartbeat sweep).
 *   send    — a run-scoped drain sends what is due right after a run's status
 *             change, so a receiver reading the task context sees the state
 *             the event announced. A task created on a run that is already
 *             paused, and every task completion, send at once: no status
 *             change may follow them.
 *   retry   — the heartbeat drains everything still due, with backoff, until
 *             each delivery is `delivered` or `dead`.
 */

const WEBHOOK_EVENT_ID_HEADER = 'Mediforce-Event-Id';
const WEBHOOK_SIGNATURE_HEADER = 'Mediforce-Signature';

/** How long one attempt may take before it counts as failed. */
const WEBHOOK_SEND_TIMEOUT_MS = 10_000;
/** How long a claimed delivery stays invisible to other drainers. Outlasts a batch of sends. */
const WEBHOOK_LEASE_MS = 2 * 60 * 1000;
const DRAIN_BATCH_SIZE = 50;
/** The heartbeat's caller gives up after 120 s; leave it room for the rest of the beat. */
const DRAIN_TIME_BUDGET_MS = 60_000;
const MAX_ERROR_LENGTH = 500;

export function mintWebhookSigningSecret(): string {
  return `${WEBHOOK_SIGNING_SECRET_PREFIX}${randomBytes(32).toString('base64url')}`;
}

/** `t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>` — the `Mediforce-Signature` value. */
export function signWebhookBody(secret: string, timestampSeconds: number, body: string): string {
  const digest = createHmac('sha256', secret).update(`${String(timestampSeconds)}.${body}`).digest('hex');
  return `t=${String(timestampSeconds)},v1=${digest}`;
}

function taskKindOf(task: HumanTask): WebhookTaskKind {
  return task.creationReason === 'agent_review_l3' ? 'agent_review' : resolveTaskKind(task);
}

function runEventType(
  before: ProcessInstance,
  updates: Partial<ProcessInstance>,
  options: UpdateRunOptions | undefined,
): WebhookEventType | null {
  const status = updates.status;
  if (status === undefined || status === before.status) return null;
  if (status === 'paused') return 'run.paused';
  if (status === 'completed') return 'run.completed';
  if (status === 'failed') return options?.cause === 'cancel' ? 'run.cancelled' : 'run.failed';
  return null;
}

/** Writes outbox rows for an event to every enabled subscription that wants it. */
export class WebhookEventRecorder {
  constructor(
    private readonly webhooks: WebhookRepository,
    private readonly runs: Pick<ProcessInstanceRepository, 'getById'>,
    private readonly appUrl: () => Promise<string>,
  ) {}

  /** Returns the task's run, `null` when it is gone. */
  async taskCreated(task: HumanTask): Promise<ProcessInstance | null> {
    const run = await this.runs.getById(task.processInstanceId);
    if (run === null) return null;
    await this.record(run, 'task.created', { task, taskKind: taskKindOf(task) });
    return run;
  }

  async taskCompleted(task: HumanTask): Promise<void> {
    const run = await this.runs.getById(task.processInstanceId);
    if (run === null) return;
    await this.record(run, 'task.completed', { task });
  }

  /** `before` is the run as read just before `updates` were written. */
  async runUpdated(
    before: ProcessInstance,
    updates: Partial<ProcessInstance>,
    options: UpdateRunOptions | undefined,
  ): Promise<void> {
    const type = runEventType(before, updates, options);
    if (type === null) return;
    const pauseReason = type === 'run.paused' ? (updates.pauseReason ?? before.pauseReason ?? undefined) : undefined;
    await this.record({ ...before, ...updates }, type, { pauseReason });
  }

  private async record(
    run: ProcessInstance,
    type: WebhookEventType,
    extras: { task?: HumanTask; taskKind?: WebhookTaskKind; pauseReason?: string },
  ): Promise<void> {
    // Eval trials and dry runs are rehearsals; nobody outside acts on them.
    if (run.evalRunId !== undefined || run.dryRun === true) return;
    const namespace = run.namespace;
    if (namespace === undefined) return;

    const subscriptions = (await this.webhooks.listSubscriptions(namespace)).filter(
      (subscription) =>
        subscription.enabled === true
        && subscription.events.includes(type)
        && (subscription.workflowName === null || subscription.workflowName === run.definitionName),
    );
    if (subscriptions.length === 0) return;

    const base = await this.appUrl();
    const task = extras.task;
    const event: WebhookEvent = {
      id: randomUUID(),
      type,
      occurredAt: new Date().toISOString(),
      namespace,
      workflow: { name: run.definitionName, version: run.definitionVersion },
      runId: run.id,
      ...(task === undefined ? {} : { taskId: task.id, stepId: task.stepId }),
      ...(extras.taskKind === undefined ? {} : { taskKind: extras.taskKind }),
      ...(extras.pauseReason === undefined ? {} : { pauseReason: extras.pauseReason }),
      links: {
        run: `${base}/api/runs/${encodeURIComponent(run.id)}`,
        ...(task === undefined
          ? {}
          : {
              context: `${base}/api/tasks/${encodeURIComponent(task.id)}/context`,
              complete: `${base}/api/tasks/${encodeURIComponent(task.id)}/complete`,
              taskPage: `${base}/${encodeURIComponent(namespace)}/tasks/${encodeURIComponent(task.id)}`,
            }),
      },
    };
    const now = new Date();
    await this.webhooks.enqueueDeliveries(
      subscriptions.map((subscription) => ({
        id: randomUUID(),
        subscriptionId: subscription.id,
        namespace,
        runId: run.id,
        event,
        nextAttemptAt: now,
      })),
    );
  }
}

function logRecordFailure(what: string, err: unknown): void {
  console.error(`[webhooks] Failed to record ${what}; the change itself went through:`, err);
}

/**
 * The run and task repositories, with outbox writes on the changes that are
 * events. A failure to record never fails the change: the run's state is the
 * source of truth, the event a notification about it.
 */
export function withWebhookEvents(input: {
  runs: ProcessInstanceRepository;
  tasks: HumanTaskRepository;
  recorder: WebhookEventRecorder;
  /** Sends what is due for a run now, in the background. */
  sendDue: (runId: string) => void;
}): { runs: ProcessInstanceRepository; tasks: HumanTaskRepository } {
  const { recorder } = input;

  const runs = overriding(input.runs, {
    async update(instanceId: string, updates: Partial<ProcessInstance>, options?: UpdateRunOptions): Promise<void> {
      if (updates.status === undefined) {
        await input.runs.update(instanceId, updates, options);
        return;
      }
      const before = await input.runs.getById(instanceId);
      await input.runs.update(instanceId, updates, options);
      if (before === null || before.status === updates.status) return;
      try {
        await recorder.runUpdated(before, updates, options);
      } catch (err) {
        logRecordFailure(`the status change of run '${instanceId}'`, err);
      }
      input.sendDue(instanceId);
    },
  });

  const tasks = overriding(input.tasks, {
    async create(task: HumanTask): Promise<HumanTask> {
      const created = await input.tasks.create(task);
      try {
        const run = await recorder.taskCreated(created);
        // On a running run the coming pause sends it; on a paused one nothing may follow.
        if (run !== null && run.status !== 'running') input.sendDue(run.id);
      } catch (err) {
        logRecordFailure(`the creation of task '${created.id}'`, err);
      }
      return created;
    },
    async complete(taskId: string, completionData: Record<string, unknown>): Promise<HumanTask> {
      const completed = await input.tasks.complete(taskId, completionData);
      try {
        await recorder.taskCompleted(completed);
      } catch (err) {
        logRecordFailure(`the completion of task '${taskId}'`, err);
      }
      input.sendDue(completed.processInstanceId);
      return completed;
    },
  });

  return { runs, tasks };
}

/** `target` with some methods replaced; everything else still reaches `target` itself. */
function overriding<T extends object>(target: T, overrides: Partial<T>): T {
  return new Proxy(target, {
    get(object, property) {
      if (Object.prototype.hasOwnProperty.call(overrides, property)) {
        return overrides[property as keyof T];
      }
      const value: unknown = Reflect.get(object, property, object);
      return typeof value === 'function' ? value.bind(object) : value;
    },
  });
}

export interface WebhookSendResult {
  readonly ok: boolean;
  readonly status: number | null;
  readonly error: string | null;
}

export type SendWebhook = (request: {
  url: string;
  signingSecret: string;
  event: WebhookEvent | WebhookPingEvent;
  now: Date;
}) => Promise<WebhookSendResult>;

/**
 * Receivers on the deployment's own network (loopback, private ranges, cloud
 * metadata) are refused unless the deployment opts in: any workspace owner can
 * subscribe a URL, and a subscription must not become a probe of the internal
 * network. `next dev` allows them so a local receiver works with no setup;
 * `ALLOW_PRIVATE_WEBHOOK_URLS=true` allows them for e2e and for on-prem
 * deployments whose receivers live on the internal network.
 */
export function privateWebhookTargetsAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.ALLOW_PRIVATE_WEBHOOK_URLS === 'true' || env.NODE_ENV === 'development';
}

const PRIVATE_TARGET_ERROR = 'Receiver address is not publicly reachable';

/** POST one event, signed. Any 2xx is delivered; anything else, a timeout included, is a failed attempt. */
export const sendWebhook: SendWebhook = async ({ url, signingSecret, event, now }) => {
  const allowPrivate = privateWebhookTargetsAllowed();
  if (allowPrivate === false && (await resolvesToPublicAddresses(url)) === false) {
    return { ok: false, status: null, error: PRIVATE_TARGET_ERROR };
  }
  const body = JSON.stringify(event);
  try {
    const response = await (allowPrivate === true ? fetch : publicOnlyFetch)(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mediforce-Webhooks/1',
        [WEBHOOK_EVENT_ID_HEADER]: event.id,
        [WEBHOOK_SIGNATURE_HEADER]: signWebhookBody(signingSecret, Math.floor(now.getTime() / 1000), body),
      },
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(WEBHOOK_SEND_TIMEOUT_MS),
    });
    await response.body?.cancel();
    const ok = response.status >= 200 && response.status < 300;
    return { ok, status: response.status, error: ok ? null : `HTTP ${String(response.status)}` };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, status: null, error: message.slice(0, MAX_ERROR_LENGTH) };
  }
};

export interface DrainWebhookDeliveriesResult {
  delivered: number;
  retrying: number;
  dead: number;
}

async function attempt(
  webhooks: WebhookRepository,
  claimed: ClaimedWebhookDelivery,
  send: SendWebhook,
): Promise<'delivered' | 'retrying' | 'dead'> {
  const now = new Date();
  const result = await send({ url: claimed.url, signingSecret: claimed.signingSecret, event: claimed.delivery.event, now });
  const attempts = claimed.delivery.attempts + 1;
  if (result.ok === true) {
    await webhooks.recordAttempt(claimed.delivery.id, {
      status: 'delivered', attempts, nextAttemptAt: now, lastAttemptAt: now,
      lastResponseStatus: result.status, lastError: null, deliveredAt: now,
    });
    return 'delivered';
  }
  const next = nextWebhookAttemptAt(claimed.delivery, attempts, now);
  await webhooks.recordAttempt(claimed.delivery.id, {
    status: next === null ? 'dead' : 'pending',
    attempts,
    nextAttemptAt: next ?? now,
    lastAttemptAt: now,
    lastResponseStatus: result.status,
    lastError: result.error,
    deliveredAt: null,
  });
  return next === null ? 'dead' : 'retrying';
}

/**
 * Send every delivery that is due — only `runId`'s when given — in batches,
 * until none is left or the time budget runs out (the rest wait for the next
 * beat). Concurrent drains are safe: each claims a disjoint set of rows.
 */
export async function drainWebhookDeliveries(
  webhooks: WebhookRepository,
  options: { runId?: string; send?: SendWebhook } = {},
): Promise<DrainWebhookDeliveriesResult> {
  const send = options.send ?? sendWebhook;
  const result: DrainWebhookDeliveriesResult = { delivered: 0, retrying: 0, dead: 0 };
  const startedAt = Date.now();
  while (Date.now() - startedAt < DRAIN_TIME_BUDGET_MS) {
    const now = new Date();
    const claimed = await webhooks.claimDue(now, new Date(now.getTime() + WEBHOOK_LEASE_MS), DRAIN_BATCH_SIZE, options.runId);
    if (claimed.length === 0) break;
    const outcomes = await Promise.all(claimed.map((entry) => attempt(webhooks, entry, send)));
    for (const outcome of outcomes) result[outcome] += 1;
  }
  return result;
}
