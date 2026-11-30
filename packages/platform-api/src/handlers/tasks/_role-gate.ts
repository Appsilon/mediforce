import { withBuiltinStepFloor, type HumanTask, type WorkflowDefinition } from '@mediforce/platform-core';
import { assertCallerHoldsRole } from '../../auth';
import { ForbiddenError, PreconditionFailedError } from '../../errors';
import type { CallerScope } from '../../repositories/index';
import { loadPinnedDefinition } from '../_helpers';

function unreadableDefinitionMessage(subject: string): string {
  return (
    `Cannot check who may act on this ${subject}: the workflow version this run is ` +
    'pinned to is not readable in this workspace. It was deleted, moved to ' +
    'another workspace, or replaced by a workflow registered under the same ' +
    'name after this run started.'
  );
}

/** The step of a run a human action targets — a Human Task or a cowork session. */
export interface StepRef {
  readonly processInstanceId: string;
  readonly stepId: string;
}

/**
 * Enforce the step's `allowedRoles` on the human action a caller is taking —
 * claiming or completing a task, changing its attachments (ADR-0019).
 */
export async function assertCallerMayActOnTask(
  scope: CallerScope,
  task: HumanTask,
): Promise<void> {
  await assertCallerMayActOnStep(scope, task, 'task', { taskId: task.id });
}

/**
 * Enforce the step's `allowedRoles` on any human action against a step of a
 * run — a task or a cowork session finalize alike (ADR-0019).
 *
 * `allowedRoles` comes off the run's pinned Workflow Definition; see
 * `assertCallerHoldsRole` for why not off `HumanTask.assignedRole`.
 *
 * Two unresolved cases, decided differently on purpose:
 *
 * - **The definition does not resolve** — the pinned version was deleted, or
 *   the workflow was transferred to another workspace and left the run's
 *   `namespace` on the source. Refuse: we cannot read what the author wrote,
 *   and un-gating a step by making its definition unreachable is a bypass
 *   anyone who can delete or transfer a workflow could take today. A version
 *   that resolves but postdates the run is the same case wearing the pin's
 *   name: version numbering restarts at 1 once the last version leaves a
 *   workspace, so re-registering the name after a delete or a transfer plants
 *   a definition an in-flight run's `v1` pin would otherwise resolve to.
 * - **The definition resolves but does not describe this step.** That is not an
 *   unknown — it is a definite "no restriction declared", so the step stays
 *   open exactly as before the gate existed.
 *
 * A restricted step also admits `workflow-manager` (ADR-0020), which is why
 * the roles this returns are not always the roles the author wrote. See
 * `withBuiltinStepFloor` for why that floor is applied here rather than
 * written into the definition.
 */
export async function assertCallerMayActOnStep(
  scope: CallerScope,
  step: StepRef,
  subject: string,
  refusalDetails: Record<string, unknown>,
): Promise<void> {
  // System actors bypass the gate anyway; returning here spares them the reads.
  if (scope.caller.isSystemActor) return;

  const run = await scope.runs.getById(step.processInstanceId);
  const definition = run === null ? null : await loadPinnedDefinition(scope, run);
  const gate = resolveStepGate(step, run, definition);

  if (gate.kind === 'unreadable') {
    throw new ForbiddenError(unreadableDefinitionMessage(subject), {
      ...refusalDetails,
      processInstanceId: step.processInstanceId,
    });
  }
  if (gate.kind === 'open') return;

  await assertCallerHoldsRole(
    scope.caller,
    gate.namespace,
    gate.workflow,
    gate.allowedRoles,
    scope.system.userDirectory,
  );
}

/**
 * A task the caller is not the claimant of is refused to them — the claim is
 * what makes a task one person's. System actors act for whoever claimed it.
 */
export function assertNotClaimedByAnother(scope: CallerScope, task: HumanTask): void {
  if (
    scope.caller.kind === 'user' &&
    task.assignedUserId !== null &&
    task.assignedUserId !== scope.caller.uid
  ) {
    throw new ForbiddenError('Task is claimed by another user');
  }
}

/**
 * Gate for changing a task's files (upload, delete): the task must still be
 * open, not claimed by someone else, and the caller must be allowed to act on
 * its step — the same people who may complete it.
 */
export async function assertCallerMayChangeTaskFiles(
  scope: CallerScope,
  task: HumanTask,
): Promise<void> {
  if (task.status !== 'pending' && task.status !== 'claimed') {
    throw new PreconditionFailedError(
      `Cannot change the files of a ${task.status} task`,
      { taskId: task.id, currentStatus: task.status },
    );
  }
  assertNotClaimedByAnother(scope, task);
  await assertCallerMayActOnTask(scope, task);
}

/**
 * What the task's step restricts action to, given the run it belongs to and
 * the definition that answered the run's pin.
 *
 * Pure, and shared by both consumers of the rule: the gate above, which turns
 * it into a refusal, and the actionable inbox (issue #1251), which turns it
 * into "is this the caller's to do?". One reading of the step, two verbs
 * (ADR-0019) — an inbox with its own copy of the rule is how a list ends up
 * offering tasks the server then refuses.
 */
export type StepGate =
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'open' }
  | {
      readonly kind: 'restricted';
      readonly namespace: string;
      readonly workflow: string;
      readonly allowedRoles: readonly string[];
    };

export function resolveStepGate(
  step: Pick<StepRef, 'stepId'>,
  run: { readonly createdAt: string } | null,
  definition: WorkflowDefinition | null,
): StepGate {
  if (run === null || definition === null || postdatesRun(definition, run)) {
    return { kind: 'unreadable' };
  }

  const definedStep = definition.steps.find((candidate) => candidate.id === step.stepId);
  if (definedStep === undefined) return { kind: 'open' };
  const allowedRoles = withBuiltinStepFloor(definedStep.allowedRoles ?? []);
  if (allowedRoles.length === 0) return { kind: 'open' };

  return {
    kind: 'restricted',
    namespace: definition.namespace,
    workflow: definition.name,
    allowedRoles,
  };
}

/**
 * Whether the definition that answered the run's pin was registered after the
 * run began — which the one the run pinned cannot have been.
 *
 * `createdAt` is optional on the schema (definitions written before it existed
 * carry none), and an absent one is not evidence of a replacement, so it reads
 * as the original.
 */
function postdatesRun(
  definition: { readonly createdAt?: string },
  run: { readonly createdAt: string },
): boolean {
  if (definition.createdAt === undefined) return false;
  return Date.parse(definition.createdAt) > Date.parse(run.createdAt);
}
