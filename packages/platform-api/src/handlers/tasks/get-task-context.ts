import { z } from 'zod';
import { WorkspaceReader, type OutputFileEntry } from '@mediforce/agent-runtime';
import { buildCompletionPayloadSchema, resolveTaskKind } from '@mediforce/workflow-engine';
import {
  resolveStepAgentOutput,
  type HumanTask,
  type ProcessInstance,
  type StepExecution,
  type TaskAttachment,
} from '@mediforce/platform-core';
import type {
  GetTaskContextInput,
  GetTaskContextOutput,
  TaskContextFile,
} from '../../contract/tasks';
import { runOutputFileUrlPath } from '../../contract/runs';
import type { CallerScope } from '../../repositories/index';
import { loadOr404, loadPinnedDefinition } from '../_helpers';
import type { OutputFileReader } from '../runs/list-output-files';
import { resolveStepGate } from './_role-gate';

/**
 * Everything a reviewer sees on the step page, for one task: the task and who
 * may act on it, its run, the previous step's output, the agent output under
 * review, the Output Files of those two steps and the task's attachments, and
 * the JSON Schema of the completion payload the task accepts.
 *
 * Files are evidence, not the decision: a git or attachment read that fails
 * leaves `files` without them instead of failing the whole context — the
 * step page lists nothing in that case too.
 *
 * Read-gated by `scope.tasks.getById` — a task outside the caller's
 * workspaces is a 404. Holding the step's role is not required to read; it is
 * required to act, which `completeTask` enforces.
 */
export async function getTaskContext(
  input: GetTaskContextInput,
  scope: CallerScope,
  outputFileReader: OutputFileReader = new WorkspaceReader(),
): Promise<GetTaskContextOutput> {
  const task = await loadOr404(scope.tasks.getById(input.taskId), 'Task not found');
  const run = await loadOr404(scope.runs.getById(task.processInstanceId), 'Task not found');

  const [definition, executions, agentRuns, runTasks, attachments, outputFiles] = await Promise.all([
    loadPinnedDefinition(scope, run),
    scope.runs.getStepExecutions(run.id),
    scope.agentRuns.listPage({ runId: run.id, stepId: task.stepId, limit: 1 }),
    scope.tasks.getByInstanceId(run.id),
    scope.attachments.list(task.id).catch((): TaskAttachment[] => []),
    outputFileReader
      .listOutputFiles({ name: run.definitionName, namespace: run.namespace }, run.id)
      .catch((): OutputFileEntry[] => []),
  ]);

  const previousStepOutput = selectPreviousStepOutput(executions, task.stepId, run);
  const shownSteps = new Set([task.stepId, previousStepOutput?.stepId]);

  const gate = resolveStepGate(task, run, definition);
  const allowedRoles = gate.kind === 'restricted'
    ? [...gate.allowedRoles]
    : gate.kind === 'open' ? null : [];

  return {
    task: { ...task, allowedRoles },
    run: {
      id: run.id,
      namespace: run.namespace,
      definitionName: run.definitionName,
      definitionVersion: run.definitionVersion,
      status: run.status,
      currentStepId: run.currentStepId,
      triggerPayload: run.triggerPayload,
    },
    previousStepOutput,
    agentOutput: resolveStepAgentOutput({
      agentRuns: agentRuns.items,
      tasks: runTasks.filter((candidate) => candidate.stepId === task.stepId),
    }),
    files: [
      ...outputFiles
        .filter((file) => shownSteps.has(file.stepId))
        .map((file) => outputFileEntry(run.id, file)),
      ...attachments.map(attachmentEntry),
    ],
    completion: completionFor(task),
  };
}

/**
 * The completed execution of another step that directly precedes the current
 * entry into this task's step. On L3 review loops one step is entered many
 * times; the reviewer wants what was produced just before *this* entry, so the
 * boundary is the most recent start of the step. A loop revisit has no
 * execution record for its new visit yet — every known one belongs to a past
 * pass — so there is no boundary and the latest preceding output wins.
 */
export function selectPreviousStepOutput(
  executions: readonly StepExecution[],
  stepId: string,
  run: Pick<ProcessInstance, 'currentStepId'>,
): GetTaskContextOutput['previousStepOutput'] {
  const startedAt = (execution: StepExecution): number => new Date(execution.startedAt).getTime();
  const byStart = (earlier: StepExecution, later: StepExecution): number =>
    startedAt(earlier) - startedAt(later);

  const stepExecutions = executions.filter((execution) => execution.stepId === stepId).sort(byStart);
  const isLoopRevisitWithNoRecord =
    run.currentStepId === stepId &&
    stepExecutions.every((execution) => execution.status === 'completed');
  const boundary = stepExecutions.length === 0 || isLoopRevisitWithNoRecord
    ? Infinity
    : startedAt(stepExecutions[stepExecutions.length - 1]);

  const preceding = executions
    .filter((execution) =>
      execution.stepId !== stepId &&
      execution.status === 'completed' &&
      execution.output !== null &&
      startedAt(execution) <= boundary)
    .sort(byStart);
  const previous = preceding[preceding.length - 1];
  if (previous === undefined || previous.output === null) return null;
  return { stepId: previous.stepId, executionId: previous.id, output: previous.output };
}

function outputFileEntry(runId: string, file: OutputFileEntry): TaskContextFile {
  return {
    source: 'output',
    stepId: file.stepId,
    name: file.name,
    path: file.path,
    size: file.size,
    downloadPath: runOutputFileUrlPath(runId, file.path),
  };
}

function attachmentEntry(attachment: TaskAttachment): TaskContextFile {
  return {
    source: 'attachment',
    attachmentId: attachment.id,
    name: attachment.name,
    contentType: attachment.contentType,
    size: attachment.sizeBytes,
    downloadPath: `/api/attachments/${encodeURIComponent(attachment.id)}/blob`,
  };
}

function completionFor(task: HumanTask): GetTaskContextOutput['completion'] {
  if (task.status !== 'pending' && task.status !== 'claimed') return null;
  return {
    kind: resolveTaskKind(task),
    schema: z.toJSONSchema(buildCompletionPayloadSchema(task)) as Record<string, unknown>,
  };
}
