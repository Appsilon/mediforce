import type { EscalationReason, HumanTask, ProcessInstance, StepAgentOutput } from '@mediforce/platform-core';
import { formatStepName } from '@/lib/format';

/** Check if a task is an agent output review (L3 approval).
 *  Checks multiple signals: completionData.reviewType, completionData.agentOutput,
 *  and the process instance's pauseReason.
 */
export function isAgentReviewTask(
  task: HumanTask,
  instance?: ProcessInstance | null,
): boolean {
  const data = task.completionData as Record<string, unknown> | null;
  // Direct marker from L3 task creation
  if (data?.reviewType === 'agent_output_review') return true;
  // completionData has agentOutput embedded (even without reviewType marker)
  if (data?.agentOutput !== undefined && data.agentOutput !== null) return true;
  // Instance is paused awaiting agent approval on this step
  if (
    instance?.status === 'paused' &&
    instance.pauseReason === 'awaiting_agent_approval' &&
    instance.currentStepId === task.stepId
  ) {
    return true;
  }
  return false;
}

/** Get a display-friendly title for a task. */
export function getTaskDisplayTitle(
  task: HumanTask,
  instance?: ProcessInstance | null,
): string {
  const stepName = formatStepName(task.stepId);
  if (isAgentReviewTask(task, instance)) {
    return `Review: ${stepName}`;
  }
  return stepName;
}

/** The agent output a reviewer sees — resolved by `resolveStepAgentOutput`. */
export type AgentOutputData = StepAgentOutput;
export type { EscalationReason };
