// Expressions
export { evaluateExpression, ExpressionError } from './expressions/expression-evaluator';
export type { ExpressionContext } from './expressions/expression-evaluator';

// Transition resolver
export {
  resolveTransitions,
  TransitionValidationError,
  NoMatchingTransitionError,
} from './engine/transition-resolver';
export type { ResolvedTransition, TransitionContext } from './engine/transition-resolver';

// Graph — validation gate now lives in platform-core (no engine dependency at
// design time, per ADR-0011); re-exported here so the engine's public surface
// is unchanged.
export {
  validateStepGraph,
  validateWorkflowGraphAndReferences,
  type ValidationResult,
  type WorkflowGraphValidation,
} from '@mediforce/platform-core';

// Engine
export { WorkflowEngine } from './engine/workflow-engine';
export type { AgentRunResult } from './engine/workflow-engine';
export { StepExecutor } from './engine/step-executor';
export type { StepActor } from './engine/step-executor';
export {
  StepFailureError,
  RoutingError,
  InvalidTransitionError,
  MaxIterationsExceededError,
  CompleteHumanTaskValidationError,
  ParentInstanceNotFoundError,
} from './engine/errors';

export {
  resolveTaskKind,
  shapeCompletion,
  type TaskKind,
  type CompletionShape,
} from './engine/complete-human-task';
export { buildCompletionPayloadSchema } from './engine/completion-schema';

// Review
export { ReviewTracker } from './review/review-tracker';
export type { ReviewState } from './review/review-types';

// Triggers
export { ManualTrigger } from './triggers/manual-trigger';
export { CronTrigger } from './triggers/cron-trigger';
export { WebhookRouter } from './triggers/webhook-router';
export type {
  WebhookRouteInput,
  WebhookRouteResult,
} from './triggers/webhook-router';
export type { TriggerResult, WorkflowFiring } from './triggers/trigger-types';
export {
  TriggerNotFoundError,
  ManualTriggerNotDeclaredError,
} from './triggers/trigger-errors';
export { validateCronSchedule, isDue } from './triggers/cron-utils';
