import {
  InvalidTransitionError,
  CompleteHumanTaskValidationError,
  ParentInstanceNotFoundError,
} from '@mediforce/workflow-engine';
import {
  attachmentBlobPath,
  uploadCompletionAttachment,
  type CompleteHumanTaskPayload,
  type HumanTask,
  type ProcessInstance,
} from '@mediforce/platform-core';
import type { CompleteTaskInput, CompleteTaskOutput } from '../../contract/tasks';
import type { CallerScope } from '../../repositories/index';
import {
  HandlerError,
  NotFoundError,
  PreconditionFailedError,
} from '../../errors';
import { actorFromCaller, engineTokenFields, loadOr404 } from '../_helpers';
import { assertCallerMayActOnTask, assertNotClaimedByAnother } from './_role-gate';
import { recordHumanVerdictScore } from '../scores/record-human-verdict';
import { settleRunWaits } from '../processes/settle-run-waits';

export async function completeTask(
  rawInput: CompleteTaskInput,
  scope: CallerScope,
): Promise<CompleteTaskOutput> {
  const ctx = await loadTaskContext(scope, rawInput.taskId);
  const input = { ...rawInput, payload: await resolveUploadedFiles(scope, rawInput) };
  const result = await runEngineCompletion(scope, input, ctx);
  await emitAuditEvents(scope, input, result, ctx);
  await recordReviewScore(scope, input, result, ctx);
  await scope.system.runKicker.kick(result.task.processInstanceId, {
    triggeredBy: ctx.actorId,
  });
  // Finishing the last step ends the run right here — the kick is a no-op for
  // a run that is no longer running, so the auto-runner never sees it end.
  await settleRunWaits(result.task.processInstanceId, scope);
  return { task: result.task, run: result.instance };
}

interface TaskContext {
  readonly task: HumanTask;
  readonly actor: ReturnType<typeof actorFromCaller>;
  readonly actorId: string;
}

async function loadTaskContext(
  scope: CallerScope,
  taskId: string,
): Promise<TaskContext> {
  const task = await loadOr404(scope.tasks.getById(taskId), 'Task not found');
  assertNotClaimedByAnother(scope, task);
  await assertCallerMayActOnTask(scope, task);
  const actor = actorFromCaller(scope);
  // Fall back to the task's prior assignee for apiKey callers so the audit
  // trail reflects the human who claimed the task, not 'api-user'.
  const actorId = scope.caller.kind === 'user'
    ? actor.actorId
    : task.assignedUserId ?? actor.actorId;
  return { task, actor, actorId };
}

/**
 * An upload completion names the task's attachments; it does not describe
 * them. Each descriptor is rebuilt from the stored attachment it names, so
 * the next step's `stepInput.files` only ever points at this task's own
 * uploads, whatever name, size or URL the caller sent.
 */
async function resolveUploadedFiles(
  scope: CallerScope,
  input: CompleteTaskInput,
): Promise<CompleteHumanTaskPayload> {
  const payload = input.payload;
  if (payload.kind !== 'upload') return payload;

  const stored = new Map(
    (await scope.attachments.list(input.taskId)).map((attachment) => [attachment.id, attachment]),
  );
  const attachments = payload.attachments.map((file) => {
    const attachment = file.storagePath === undefined ? undefined : stored.get(file.storagePath);
    if (attachment === undefined) {
      throw new HandlerError(
        'validation',
        `'${file.name}' is not an attachment of this task — upload it to the task first`,
        { taskId: input.taskId, storagePath: file.storagePath ?? null },
      );
    }
    return uploadCompletionAttachment(attachment, attachmentBlobPath(attachment.id));
  });
  return { ...payload, attachments };
}

interface EngineResult {
  readonly task: HumanTask;
  readonly instance: ProcessInstance;
  readonly resolvedStepId: string;
}

async function runEngineCompletion(
  scope: CallerScope,
  input: CompleteTaskInput,
  ctx: TaskContext,
): Promise<EngineResult> {
  try {
    return await scope.system.engine.completeHumanTask(
      input.taskId,
      input.payload,
      { id: ctx.actorId, ...engineTokenFields(ctx.actor) },
    );
  } catch (err) {
    if (err instanceof CompleteHumanTaskValidationError) {
      throw new HandlerError('validation', err.message, err.details);
    }
    if (err instanceof InvalidTransitionError) {
      throw new PreconditionFailedError(err.message, {
        fromStatus: err.fromStatus,
        operation: err.operation,
      });
    }
    if (err instanceof ParentInstanceNotFoundError) {
      throw new NotFoundError(err.message);
    }
    throw err;
  }
}

async function emitAuditEvents(
  scope: CallerScope,
  input: CompleteTaskInput,
  result: EngineResult,
  ctx: TaskContext,
): Promise<void> {
  const auditActor = { ...ctx.actor, actorId: ctx.actorId };
  const { task: updatedTask, resolvedStepId } = result;
  const now = new Date().toISOString();
  const completionData =
    (updatedTask.completionData as Record<string, unknown> | null) ?? {};
  const { description, inputSnapshot } = auditFieldsFor(
    input.payload,
    input.taskId,
    resolvedStepId,
  );

  await scope.system.audit.append({
    ...auditActor,
    action: 'task.completed',
    description,
    timestamp: now,
    inputSnapshot,
    outputSnapshot: { status: 'completed', completionData },
    basis: 'Task resolved via API',
    entityType: 'humanTask',
    entityId: input.taskId,
    processInstanceId: updatedTask.processInstanceId,
  });

  await scope.system.audit.append({
    ...auditActor,
    action: 'process.resumed_after_task',
    description: `Process '${updatedTask.processInstanceId}' resumed after resolving step '${resolvedStepId}'`,
    timestamp: new Date().toISOString(),
    inputSnapshot: {
      taskId: input.taskId,
      processInstanceId: updatedTask.processInstanceId,
      stepId: resolvedStepId,
    },
    outputSnapshot: {},
    basis: 'Task resolution triggered process advancement',
    entityType: 'processInstance',
    entityId: updatedTask.processInstanceId,
    processInstanceId: updatedTask.processInstanceId,
  });
}

/** A verdict on an Agent Run also becomes a `human_verdict` Score, best-effort: the engine
 *  has already committed the task and no transaction spans the two, so a failed
 *  Score write is logged, not surfaced. The verdict itself stays on the
 *  `task.completed` audit event. */
async function recordReviewScore(
  scope: CallerScope,
  input: CompleteTaskInput,
  result: EngineResult,
  ctx: TaskContext,
): Promise<void> {
  const namespace = result.instance.namespace;
  if (namespace === undefined) return;
  try {
    await recordHumanVerdictScore(
      { task: ctx.task, payload: input.payload, actorId: ctx.actorId, namespace },
      scope,
    );
  } catch (error) {
    console.error(`[complete-task] human_verdict Score not recorded for task '${input.taskId}':`, error);
  }
}

interface AuditFields {
  readonly description: string;
  readonly inputSnapshot: Record<string, unknown>;
}

function auditFieldsFor(
  payload: CompleteHumanTaskPayload,
  taskId: string,
  stepId: string,
): AuditFields {
  const head = `Task '${taskId}' resolved`;
  switch (payload.kind) {
    case 'upload':
      return {
        description: `${head} with ${payload.attachments.length} file(s) for step '${stepId}'`,
        inputSnapshot: { taskId, stepId, fileCount: payload.attachments.length },
      };
    case 'assignment':
      return {
        description: `${head} with ${payload.assignments.length} assignment(s) for step '${stepId}'`,
        inputSnapshot: { taskId, stepId, assignmentCount: payload.assignments.length },
      };
    case 'rows':
      return {
        description: `${head} with ${payload.rows.length} row(s) for step '${stepId}'`,
        inputSnapshot: { taskId, stepId, rowCount: payload.rows.length },
      };
    case 'params':
      return {
        description: `${head} with param values for step '${stepId}'`,
        inputSnapshot: { taskId, stepId, paramKeys: Object.keys(payload.paramValues) },
      };
    case 'verdict':
      return {
        description: `${head} with verdict '${payload.verdict}' for step '${stepId}'`,
        inputSnapshot: { taskId, stepId, verdict: payload.verdict },
      };
    case 'verdict-with-params':
      return {
        description: `${head} with verdict '${payload.verdict}' and param values for step '${stepId}'`,
        inputSnapshot: { taskId, stepId, verdict: payload.verdict, paramKeys: Object.keys(payload.paramValues) },
      };
  }
}
