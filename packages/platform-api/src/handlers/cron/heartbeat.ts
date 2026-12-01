import type {
  CronTriggerResource,
  ProcessInstance,
  WorkflowDefinition,
} from '@mediforce/platform-core';
import {
  resolveRunnableVersion,
  resolveStrandedBudgetMs,
  validatePayload,
  WEBHOOK_DELIVERY_RETENTION_MS,
} from '@mediforce/platform-core';
import { syncRegistryIfStale } from '@mediforce/platform-infra';
import { validateCronSchedule, isDue } from '@mediforce/workflow-engine';
import type {
  HeartbeatInput,
  HeartbeatOutput,
  SkippedEntry,
  TriggeredEntry,
} from '../../contract/cron';
import type { CallerScope } from '../../repositories/index';
import { ForbiddenError, PreconditionFailedError } from '../../errors';
import { resumeWait } from '../processes/resume-wait';
import { settleRunWaits } from '../processes/settle-run-waits';
import { driveOpenEvalRuns } from '../evaluation/eval-runs';
import { IMAGE_PRUNE_AUDIT_ENTITY, pruneDockerImages } from '../docker-images/prune-images';
import { DEFAULT_IMAGE_PRUNE_MIN_AGE_DAYS } from '../../contract/docker-images';
import { drainWebhookDeliveries } from '../../services/webhook-events';

type Evaluation = { fire: true } | { fire: false; reason: string };

const IMAGE_PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;

/**
 * Prune unneeded workflow images once a day. The last sweep's audit
 * event is the clock, so a redeploy neither skips a day nor runs two. On unless
 * `ENABLE_IMAGE_PRUNE=false`, and skipped where nothing can delete an image.
 */
async function pruneImagesIfDue(scope: CallerScope, now: Date): Promise<void> {
  if (process.env.ENABLE_IMAGE_PRUNE === 'false' || scope.system.dockerImages === null) return;
  const sweeps = await scope.system.audit.getByEntity(
    IMAGE_PRUNE_AUDIT_ENTITY.entityType,
    IMAGE_PRUNE_AUDIT_ENTITY.entityId,
  );
  const lastSweep = sweeps[0];
  if (lastSweep !== undefined && now.getTime() - new Date(lastSweep.timestamp).getTime() < IMAGE_PRUNE_INTERVAL_MS) {
    return;
  }
  const result = await pruneDockerImages({ dryRun: false, minAgeDays: DEFAULT_IMAGE_PRUNE_MIN_AGE_DAYS }, scope);
  if (result.available === false) {
    console.warn('[cron-heartbeat] Image prune skipped: Docker daemon unavailable, retrying next tick');
    return;
  }
  console.log(
    `[cron-heartbeat] Image prune: ${String(result.pruned.length)} deleted, ${String(result.kept.length)} kept, ${String(result.failed.length)} failed`,
  );
}

// A firing tick also carries the payload it fires with — the row's static input
// resolved against the contract's defaults, not the raw config (ADR-0012).
type PayloadEvaluation =
  | { fire: true; payload: Record<string, unknown> }
  | { fire: false; reason: string };

// Fallback age used only when a run's current step (or its definition) can't be
// resolved: the runtime's default step timeout + grace, derived from the same
// shared budget helper as the live path (`resolveStrandedBudgetMs`) by passing a
// step with no configured timeout. The live path below derives the bound from
// the current step's *configured* timeout so a step that legitimately runs
// longer than the default is never mistaken for stranded.
export const STRANDED_RUNNING_THRESHOLD_MS = resolveStrandedBudgetMs({});

// Longest a `running` instance may sit idle (no `updatedAt` refresh) before its
// driver is presumed dead: the current step's effective timeout + grace. Falls
// back to the default bound when the step or its definition can't be loaded.
// Single-sources the timeout + grace with the driver's reap bound (ADR-0010) via
// resolveStrandedBudgetMs so the sweep and reap thresholds can't drift.
async function strandedBudgetMs(
  inst: ProcessInstance,
  scope: CallerScope,
): Promise<number> {
  if (inst.currentStepId === null) return STRANDED_RUNNING_THRESHOLD_MS;
  try {
    const version = parseInt(inst.definitionVersion, 10);
    const def = Number.isNaN(version)
      ? null
      : await scope.workflowDefinitions.get(inst.namespace ?? '', inst.definitionName, version);
    const step = def?.steps.find((s) => s.id === inst.currentStepId);
    if (step === undefined) return STRANDED_RUNNING_THRESHOLD_MS;
    return resolveStrandedBudgetMs(step);
  } catch {
    return STRANDED_RUNNING_THRESHOLD_MS;
  }
}

// A failed run can still be retried or resumed. Retry checks the run branch out
// again when its worktree is gone, so the grace period is not needed for
// correctness: it keeps the sweep from removing a worktree in the moment
// someone retries the run.
export const FAILED_RUN_WORKTREE_GRACE_MS = 24 * 60 * 60 * 1000;

// The first sweep on a deployment meets every finished run's worktree at once,
// and the heartbeat's caller gives up on the request after 120 s. The rest go
// on the next beats.
export const RUN_WORKTREE_DISPOSALS_PER_BEAT = 25;

function isWorktreeDisposable(run: Pick<ProcessInstance, 'status' | 'updatedAt'>, now: Date): boolean {
  if (run.status === 'completed') return true;
  if (run.status !== 'failed') return false;
  return now.getTime() - new Date(run.updatedAt).getTime() >= FAILED_RUN_WORKTREE_GRACE_MS;
}

// Remove the worktrees of finished runs. Output Files, step history and
// Eval Cases read the run branch in the bare repo, which stays. A worktree whose
// run is not in the database is kept: nothing says that run is finished.
//
// One query reads the status of every run with a worktree, so a beat costs the
// same however many paused or rowless worktrees are kept. Each candidate is read
// again just before its removal: a retry may have restarted the run since.
async function sweepRunWorktrees(scope: CallerScope, now: Date): Promise<void> {
  const worktrees = await scope.system.runWorktrees.listRunWorktrees();
  if (worktrees.length === 0) return;
  const lifecycles = await scope.runs.getLifecycles(worktrees.map((worktree) => worktree.runId));
  const runsById = new Map(lifecycles.map((run) => [run.id, run]));
  const candidates = worktrees.filter((worktree) => {
    const run = runsById.get(worktree.runId);
    return run !== undefined && isWorktreeDisposable(run, now);
  });
  if (candidates.length > RUN_WORKTREE_DISPOSALS_PER_BEAT) {
    console.log(`[cron-heartbeat] ${String(candidates.length)} worktrees of finished runs; removing ${String(RUN_WORKTREE_DISPOSALS_PER_BEAT)}, the rest wait for the next beats`);
  }

  let disposed = 0;
  for (const worktree of candidates.slice(0, RUN_WORKTREE_DISPOSALS_PER_BEAT)) {
    try {
      const run = await scope.runs.getById(worktree.runId);
      if (run === null || isWorktreeDisposable(run, now) === false) continue;
      await scope.system.runWorktrees.disposeRunWorkspace(worktree);
      disposed += 1;
    } catch (err) {
      console.error(`[cron-heartbeat] Failed to remove the worktree of run '${worktree.runId}':`, err);
    }
  }
  if (disposed > 0) console.log(`[cron-heartbeat] Removed ${String(disposed)} worktree(s) of finished runs`);
}

function evaluateTrigger(
  trigger: CronTriggerResource,
  definitionCreatedAt: string | undefined,
  now: Date,
): Evaluation {
  const schedule = trigger.config.schedule;

  const validation = validateCronSchedule(schedule);
  if (!validation.valid) return { fire: false, reason: `Invalid schedule: ${validation.error}` };

  const lastTriggeredAt = trigger.lastTriggeredAt
    ? new Date(trigger.lastTriggeredAt)
    : definitionCreatedAt
      ? new Date(definitionCreatedAt)
      : undefined;
  if (!isDue(schedule, now, lastTriggeredAt)) return { fire: false, reason: 'Not due' };

  return { fire: true };
}

// Fire-time half of ADR-0012's two-stage cron payload check. The attach-time
// check already rejected a payload that violated the contract as it stood then,
// so reaching here means a *later* definition version moved the contract under a
// trigger row nobody touched. That is drift, not a caller error — skip the tick
// with a reason on the heartbeat's audit trail rather than erroring, exactly as
// a deleted workflow or an invalid schedule does.
function evaluatePayload(
  trigger: CronTriggerResource,
  def: WorkflowDefinition,
): PayloadEvaluation {
  const validation = validatePayload(trigger.config.payload ?? {}, def.triggerInput ?? []);
  if (validation.valid) return { fire: true, payload: validation.payload };
  const detail = validation.errors.map((error) => error.message).join('; ');
  return {
    fire: false,
    reason: `Payload no longer satisfies triggerInput of v${String(def.version)}: ${detail}`,
  };
}

// System-actor only — reads across every workspace's definitions; gating
// is by apiKey at the call site, not per row. Skipped triggers surface in
// the response body + console.log but are NOT audited (no state change).
/** @public-handler  The model registry it sweeps is platform-global, and the beat itself is system-actor gated. */
export async function heartbeat(
  _input: HeartbeatInput,
  scope: CallerScope,
): Promise<HeartbeatOutput> {
  if (scope.caller.kind !== 'apiKey') {
    throw new ForbiddenError(
      'cron heartbeat requires system-actor credentials (X-Api-Key)',
    );
  }

  const now = new Date();
  const triggered: TriggeredEntry[] = [];
  const skipped: SkippedEntry[] = [];

  // Row-driven (ADR-0011): enabled cron rows across every workspace are the
  // source of truth (system-actor read).
  const cronRows = await scope.system.triggers.listEnabledByType('cron');
  const cronTriggers = cronRows.filter(
    (row): row is CronTriggerResource => row.type === 'cron',
  );

  for (const trigger of cronTriggers) {
    const resolution = await resolveRunnableVersion(
      scope.workflowDefinitions,
      trigger.namespace,
      trigger.workflowName,
    );
    if (!resolution.ok) {
      skipped.push({
        definitionName: trigger.workflowName,
        definitionVersion: 0,
        triggerName: trigger.name,
        reason: resolution.reason,
      });
      console.log(
        `[cron-heartbeat] skip '${trigger.workflowName}/${trigger.name}': ${resolution.reason}`,
      );
      continue;
    }

    const def = resolution.def;
    const entryHead = {
      definitionName: trigger.workflowName,
      definitionVersion: def.version,
      triggerName: trigger.name,
    };

    const evaluation = evaluateTrigger(trigger, def.createdAt, now);
    if (!evaluation.fire) {
      skipped.push({ ...entryHead, reason: evaluation.reason });
      console.log(`[cron-heartbeat] skip '${trigger.workflowName}/${trigger.name}': ${evaluation.reason}`);
      continue;
    }

    // Checked only once the tick is otherwise due, so a drifted payload on a
    // schedule that isn't firing yet stays quiet instead of logging every beat.
    const payloadCheck = evaluatePayload(trigger, def);
    if (!payloadCheck.fire) {
      skipped.push({ ...entryHead, reason: payloadCheck.reason });
      console.log(`[cron-heartbeat] skip '${trigger.workflowName}/${trigger.name}': ${payloadCheck.reason}`);
      continue;
    }

    const result = await scope.system.cronTrigger.fireWorkflow({
      namespace: def.namespace,
      definitionName: def.name,
      definitionVersion: def.version,
      triggerName: trigger.name,
      triggeredBy: 'cron-heartbeat',
      // The row's static input (ADR-0012) — trigger-agnostic, so a step reads it
      // as `${triggerPayload.<field>}` like any other firing. The tick's own
      // `schedule`/`firedAt` are transport and ride on `context` instead.
      payload: payloadCheck.payload,
      context: { schedule: trigger.config.schedule, firedAt: now.toISOString() },
    });

    // Advance the fire cursor AFTER a successful fire (at-least-once semantics).
    await scope.system.triggers.recordTriggered(
      trigger.namespace,
      trigger.workflowName,
      trigger.name,
      now.toISOString(),
    );

    await scope.system.audit.append({
      actorId: 'cron-heartbeat',
      actorType: 'system',
      actorRole: 'scheduler',
      action: 'cron.trigger.fired',
      description: `Cron trigger '${trigger.name}' fired for '${def.name}' v${def.version}`,
      timestamp: now.toISOString(),
      inputSnapshot: { ...entryHead, namespace: trigger.namespace, schedule: trigger.config.schedule },
      outputSnapshot: { instanceId: result.instanceId },
      basis: 'Cron trigger schedule due',
      entityType: 'processInstance',
      entityId: result.instanceId,
      processInstanceId: result.instanceId,
      processDefinitionVersion: String(def.version),
    });

    await scope.system.runKicker.kick(result.instanceId, { triggeredBy: 'cron-heartbeat' });
    triggered.push({ ...entryHead, instanceId: result.instanceId });
  }

  // Sweep: resume timer-paused instances whose deadline has passed
  const pausedInstances = await scope.runs.getByStatus('paused');
  const waitingInstances = pausedInstances.filter(
    (inst) => inst.pauseReason === 'waiting_for_timer',
  );

  for (const inst of waitingInstances) {
    try {
      await resumeWait({ runId: inst.id }, scope);
    } catch (err) {
      if (!(err instanceof PreconditionFailedError)) {
        console.error(`[cron-heartbeat] Unexpected error resuming '${inst.id}':`, err);
      }
    }
  }

  // Sweep: escalate runs that are paused with no recorded reason.
  // These are stranded — the heartbeat can never resume them and no UI
  // action clears them. Fail them so the user sees a retryable error
  // rather than a run stuck at "in progress" indefinitely.
  const orphanedInstances = pausedInstances.filter(
    (inst) => inst.pauseReason === null || inst.pauseReason === undefined,
  );

  for (const inst of orphanedInstances) {
    try {
      await scope.runs.update(inst.id, {
        status: 'failed',
        error:
          `Run paused without a recorded reason — the scheduler could not resume it automatically. ` +
          `Resume this run to restart from the current step.`,
        updatedAt: new Date().toISOString(),
      });
      await scope.system.audit.append({
        actorId: 'cron-heartbeat',
        actorType: 'system',
        actorRole: 'scheduler',
        action: 'instance.orphan_escalated',
        description: `Orphaned paused run '${inst.id}' escalated to failed (no pauseReason recorded)`,
        timestamp: new Date().toISOString(),
        inputSnapshot: { runId: inst.id, currentStepId: inst.currentStepId },
        outputSnapshot: { status: 'failed' },
        basis: 'Heartbeat orphan sweep: paused run with null pauseReason',
        entityType: 'processInstance',
        entityId: inst.id,
        processInstanceId: inst.id,
        processDefinitionVersion: inst.definitionVersion,
      });
      console.log(`[cron-heartbeat] Escalated orphaned paused run '${inst.id}' (step: ${inst.currentStepId}) to failed`);
      await settleRunWaits(inst.id, scope);
    } catch (err) {
      console.error(`[cron-heartbeat] Failed to escalate orphaned run '${inst.id}':`, err);
    }
  }

  // Sweep: re-kick runs stranded in `running`. Their driving auto-runner
  // request died mid-step, leaving status=running with no process advancing
  // them — the paused sweeps above only query `paused`, so nothing else can
  // ever see them and they sit at their current step indefinitely. A re-kick
  // re-enters the /run loop from the current step. It is idempotent: /run
  // rejects the POST with 409 while a live driver still holds the per-process
  // lock, so this only advances runs whose driver is genuinely gone.
  // (Contrast the orphan sweep above, which *fails* paused/null runs — a
  // paused run cannot be re-kicked because /run requires status=running.)
  const runningInstances = await scope.runs.getByStatus('running');

  for (const inst of runningInstances) {
    const idleMs = now.getTime() - new Date(inst.updatedAt).getTime();
    // Derive the bound from the current step's own timeout so a step that
    // legitimately runs longer than the default is never mistaken for stranded.
    const budgetMs = await strandedBudgetMs(inst, scope);
    if (idleMs < budgetMs) continue;

    const idleMinutes = Math.round(idleMs / 60000);
    try {
      await scope.system.audit.append({
        actorId: 'cron-heartbeat',
        actorType: 'system',
        actorRole: 'scheduler',
        action: 'instance.stranded_rekicked',
        // "attempted", not "re-kicked": runKicker.kick is fire-and-forget and
        // gives no completion signal, so this records the sweep's action, not
        // that the run necessarily advanced (a still-live driver 409s the POST).
        description: `Stranded running run '${inst.id}' re-kick attempted (idle ${idleMinutes}m at step '${inst.currentStepId}')`,
        timestamp: now.toISOString(),
        inputSnapshot: { runId: inst.id, currentStepId: inst.currentStepId, idleMinutes },
        outputSnapshot: {},
        basis: 'Heartbeat stranded sweep: running run with no live auto-runner',
        entityType: 'processInstance',
        entityId: inst.id,
        processInstanceId: inst.id,
        processDefinitionVersion: inst.definitionVersion,
      });
      await scope.system.runKicker.kick(inst.id, { triggeredBy: 'cron-heartbeat-stranded' });
      console.log(`[cron-heartbeat] Re-kick attempted for stranded running run '${inst.id}' (step: ${inst.currentStepId}, idle ${idleMinutes}m)`);
    } catch (err) {
      console.error(`[cron-heartbeat] Failed to re-kick stranded run '${inst.id}':`, err);
    }
  }

  // Sweep: move on every Eval Run with work left (ADR-0023 D4). A trial's run
  // ending drives it too; this catches the one whose driver died.
  await driveOpenEvalRuns(scope);

  // Outbound event webhooks (ADR-0033): send every delivery still due — the
  // ones whose immediate send failed or never ran, and the retries whose
  // backoff has passed. Runs after the sweeps above so their events go out on
  // this beat.
  try {
    const sent = await drainWebhookDeliveries(scope.webhooks);
    if (sent.delivered + sent.retrying + sent.dead > 0) {
      console.log(`[cron-heartbeat] Webhook deliveries: ${String(sent.delivered)} delivered, ${String(sent.retrying)} to retry, ${String(sent.dead)} dead`);
    }
  } catch (err) {
    console.error('[cron-heartbeat] Webhook delivery sweep failed:', err);
  }
  try {
    const pruned = await scope.webhooks.deleteFinishedDeliveries(new Date(Date.now() - WEBHOOK_DELIVERY_RETENTION_MS));
    if (pruned > 0) console.log(`[cron-heartbeat] Deleted ${String(pruned)} webhook deliveries older than the retention window`);
  } catch (err) {
    console.error('[cron-heartbeat] Webhook delivery prune failed:', err);
  }

  // Sweep: refresh the model registry once it has gone a day without a sync.
  // The heartbeat is the only scheduler every deployment is guaranteed to run,
  // so hanging the daily refresh here keeps model pricing and popularity
  // rankings current on a server that has not been redeployed in weeks — no
  // per-server cron entry, no script anyone has to remember to run.
  try {
    await syncRegistryIfStale(scope.models, { auditRepo: scope.system.audit });
  } catch (err) {
    console.error('[cron-heartbeat] Model registry sweep failed:', err);
  }

  // Sweep: delete workflow images nothing needs any more, once a day.
  try {
    await pruneImagesIfDue(scope, now);
  } catch (err) {
    console.error('[cron-heartbeat] Image prune sweep failed:', err);
  }

  try {
    await sweepRunWorktrees(scope, now);
  } catch (err) {
    console.error('[cron-heartbeat] Run worktree sweep failed:', err);
  }

  return { triggered, skipped };
}
