import { z } from 'zod';
import {
  AnnotationSchema,
  GitMetadataSchema,
  TokenUsageSchema,
  type AgentOutputEnvelope,
} from './agent-output-envelope';
import { AgentFallbackReasonSchema, type AgentRun } from './agent-run';
import type { HumanTask } from './human-task';

/** Why an agent step went to a person: an Agent Run fallback, or the L3
 *  review loop running out of iterations. */
const EscalationReasonSchema = z.union([
  AgentFallbackReasonSchema,
  z.literal('iterations_limit'),
]);

/**
 * What an agent step produced, as a reviewer sees it — one shape whether it
 * was read from the Agent Run envelope or from the copy an L3 review task
 * carries in `completionData.agentOutput`.
 */
export const StepAgentOutputSchema = z.object({
  agentRunId: z.string().nullable(),
  result: z.record(z.string(), z.unknown()).nullable(),
  reasoning: z.string().nullable(),
  confidence: z.number().nullable(),
  confidence_rationale: z.string().nullable(),
  annotations: z.array(AnnotationSchema),
  escalationReason: EscalationReasonSchema.nullable(),
  model: z.string().nullable(),
  duration_ms: z.number().nullable(),
  estimatedCostUsd: z.number().nullable(),
  tokenUsage: TokenUsageSchema.nullable(),
  gitMetadata: GitMetadataSchema.nullable(),
});

export type EscalationReason = z.infer<typeof EscalationReasonSchema>;
export type StepAgentOutput = z.infer<typeof StepAgentOutputSchema>;

/** The envelope carries neither cost (needs the server-side model registry)
 *  nor an escalation reason, so both come back null. */
export function agentOutputFromEnvelope(
  agentRunId: string,
  envelope: AgentOutputEnvelope,
): StepAgentOutput {
  return {
    agentRunId,
    result: envelope.result,
    reasoning: envelope.reasoning_summary,
    confidence: envelope.confidence,
    confidence_rationale: envelope.confidence_rationale ?? null,
    annotations: envelope.annotations,
    escalationReason: null,
    model: envelope.model,
    duration_ms: envelope.duration_ms,
    estimatedCostUsd: null,
    tokenUsage: envelope.tokenUsage ?? null,
    gitMetadata: envelope.gitMetadata ?? null,
  };
}

/** Read the agent output an L3 review task copied into its `completionData`.
 *  Tolerant field by field: tasks written by older engines carry fewer keys. */
export function agentOutputFromTask(task: HumanTask): StepAgentOutput | null {
  const agentOutput = task.completionData?.agentOutput;
  if (typeof agentOutput !== 'object' || agentOutput === null) return null;
  const raw = agentOutput as Record<string, unknown>;

  return {
    agentRunId: typeof raw.agentRunId === 'string' ? raw.agentRunId : null,
    result: (raw.result as Record<string, unknown> | null | undefined) ?? null,
    reasoning: typeof raw.reasoning === 'string' ? raw.reasoning : null,
    confidence: typeof raw.confidence === 'number' ? raw.confidence : null,
    confidence_rationale: typeof raw.confidence_rationale === 'string' ? raw.confidence_rationale : null,
    annotations: z.array(AnnotationSchema).safeParse(raw.annotations).data ?? [],
    escalationReason: EscalationReasonSchema.safeParse(raw.escalationReason).data ?? null,
    model: typeof raw.model === 'string' ? raw.model : null,
    duration_ms: typeof raw.duration_ms === 'number' ? raw.duration_ms : null,
    estimatedCostUsd: typeof raw.estimatedCostUsd === 'number' ? raw.estimatedCostUsd : null,
    tokenUsage: TokenUsageSchema.safeParse(raw.tokenUsage).data ?? null,
    gitMetadata: GitMetadataSchema.safeParse(raw.gitMetadata).data ?? null,
  };
}

/**
 * The agent output of one step. The latest Agent Run's envelope is the source
 * of truth; the newest task copy is the fallback for runs whose envelope is
 * not queryable. The envelope has no escalation reason, so that one comes
 * from the review task created for the same Agent Run.
 */
export function resolveStepAgentOutput(input: {
  agentRuns: readonly AgentRun[];
  tasks: readonly HumanTask[];
}): StepAgentOutput | null {
  const taskOutputs = [...input.tasks]
    .sort((older, newer) => new Date(newer.createdAt).getTime() - new Date(older.createdAt).getTime())
    .map(agentOutputFromTask)
    .filter((output): output is StepAgentOutput => output !== null);

  const latestRun = [...input.agentRuns]
    .sort((older, newer) => new Date(newer.startedAt).getTime() - new Date(older.startedAt).getTime())[0];
  if (latestRun?.envelope !== null && latestRun?.envelope !== undefined) {
    const fromEnvelope = agentOutputFromEnvelope(latestRun.id, latestRun.envelope);
    const sameRunTask = taskOutputs.find((output) => output.agentRunId === latestRun.id);
    return { ...fromEnvelope, escalationReason: sameRunTask?.escalationReason ?? null };
  }

  return taskOutputs[0] ?? null;
}
