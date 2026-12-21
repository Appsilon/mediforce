import { z } from 'zod';
import { ProcessInstanceSchema } from '@mediforce/platform-core';
import { ConversationIdSchema } from './assistant-conversations';

/**
 * Contract for `GET /api/workflow-monitoring/stats` — per-step run count,
 * first-time acceptance rate and mean duration for a workflow's Monitoring
 * tab, within an optional version and date window.
 */
export const GetWorkflowMonitoringStatsInputSchema = z.object({
  namespace: z.string().min(1),
  workflowName: z.string().min(1),
  /** Specific definition version; omit for every version. Coerced since it arrives as a query string. */
  version: z.coerce.number().int().positive().optional(),
  since: z.string().optional(),
  until: z.string().optional(),
});

export const StepMonitoringStatsSchema = z.object({
  stepId: z.string(),
  runCount: z.number().int().nonnegative(),
  decisions: z.number().int().nonnegative(),
  acceptanceRate: z.number().min(0).max(1).nullable(),
  meanDurationMs: z.number().nonnegative().nullable(),
});

export const GetWorkflowMonitoringStatsOutputSchema = z.object({
  steps: z.array(StepMonitoringStatsSchema),
});

export type GetWorkflowMonitoringStatsInput = z.infer<typeof GetWorkflowMonitoringStatsInputSchema>;
export type GetWorkflowMonitoringStatsOutput = z.infer<typeof GetWorkflowMonitoringStatsOutputSchema>;
export type StepMonitoringStatsView = z.infer<typeof StepMonitoringStatsSchema>;

/**
 * Contract for `GET /api/workflow-monitoring/timeline` — one step's history
 * for the Monitoring tab's timeline chart: run count, first-time acceptance
 * rate and mean duration per time bucket, within the same version/date window.
 */
export const GetWorkflowMonitoringTimelineInputSchema = z.object({
  namespace: z.string().min(1),
  workflowName: z.string().min(1),
  stepId: z.string().min(1),
  version: z.coerce.number().int().positive().optional(),
  since: z.string().optional(),
  until: z.string().optional(),
  bucketUnit: z.enum(['week', 'month']),
});

export const StepMonitoringTimelineBucketSchema = z.object({
  bucketStart: z.string(),
  runCount: z.number().int().nonnegative(),
  acceptanceRate: z.number().min(0).max(1).nullable(),
  meanDurationMs: z.number().nonnegative().nullable(),
});

export const GetWorkflowMonitoringTimelineOutputSchema = z.object({
  buckets: z.array(StepMonitoringTimelineBucketSchema),
});

export type GetWorkflowMonitoringTimelineInput = z.infer<typeof GetWorkflowMonitoringTimelineInputSchema>;
export type GetWorkflowMonitoringTimelineOutput = z.infer<typeof GetWorkflowMonitoringTimelineOutputSchema>;
export type StepMonitoringTimelineBucketView = z.infer<typeof StepMonitoringTimelineBucketSchema>;

/**
 * Contract for `GET /api/workflow-monitoring/runs` — the runs behind one
 * step's Monitoring numbers, newest first, within the same version/date
 * window. Backs the Monitoring tab's run list and its CSV export.
 */
export const GetWorkflowMonitoringRunsInputSchema = z.object({
  namespace: z.string().min(1),
  workflowName: z.string().min(1),
  stepId: z.string().min(1),
  version: z.coerce.number().int().positive().optional(),
  since: z.string().optional(),
  until: z.string().optional(),
});

export const StepMonitoringRunSchema = z.object({
  instance: ProcessInstanceSchema,
  verdict: z.string().nullable(),
  decidedAt: z.string().nullable(),
  /** The step's own Agent Run in this instance, newest iteration — what "Add
   *  to Eval Cases" (issue #1782) turns into a case. Null for a step that
   *  never ran as an Agent (e.g. a plain human review step). */
  agentRunId: z.string().nullable(),
});

export const GetWorkflowMonitoringRunsOutputSchema = z.object({
  runs: z.array(StepMonitoringRunSchema),
});

export type GetWorkflowMonitoringRunsInput = z.infer<typeof GetWorkflowMonitoringRunsInputSchema>;
export type GetWorkflowMonitoringRunsOutput = z.infer<typeof GetWorkflowMonitoringRunsOutputSchema>;
export type StepMonitoringRunView = z.infer<typeof StepMonitoringRunSchema>;

/**
 * Contract for `POST /api/workflow-monitoring/assistant` — one turn with a
 * step's Monitoring Assistant: read-only, scoped to that step's stats within
 * the same version/date window the tab shows. No proposals — it only answers.
 */
export const AskWorkflowMonitoringAssistantInputSchema = z.object({
  namespace: z.string().min(1),
  workflowName: z.string().min(1),
  stepId: z.string().min(1),
  version: z.number().int().positive().optional(),
  since: z.string().optional(),
  until: z.string().optional(),
  messages: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string().max(20_000),
  })).min(1).max(100),
  model: z.string().min(1).optional(),
  conversationId: ConversationIdSchema.optional(),
});

export const AskWorkflowMonitoringAssistantOutputSchema = z.object({
  reply: z.string(),
  /** The saved conversation this turn went into; absent for an apiKey caller. */
  conversationId: z.string().optional(),
});

/** One step of a turn in progress, streamed while the assistant works. */
export const WorkflowMonitoringAssistantProgressSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('thinking'), round: z.number().int().positive() }),
  z.object({
    type: z.literal('tool'),
    round: z.number().int().positive(),
    callId: z.string(),
    tool: z.string(),
    status: z.enum(['running', 'done', 'failed']),
    error: z.string().optional(),
  }),
]);

export type AskWorkflowMonitoringAssistantInput = z.infer<typeof AskWorkflowMonitoringAssistantInputSchema>;
export type AskWorkflowMonitoringAssistantOutput = z.infer<typeof AskWorkflowMonitoringAssistantOutputSchema>;
export type WorkflowMonitoringAssistantProgress = z.infer<typeof WorkflowMonitoringAssistantProgressSchema>;
