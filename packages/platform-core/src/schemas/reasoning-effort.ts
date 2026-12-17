import { z } from 'zod';

/**
 * How hard the model thinks before it answers on a platform assistant call, sent
 * as OpenRouter's `reasoning.effort`. Reasoning tokens count against the call's
 * max output tokens, so a lower effort leaves more of them for the answer. A
 * workspace sets one; a member may override it for the calls they start.
 * `default` sends nothing and leaves the model at its own effort.
 */
export const ReasoningEffortSchema = z.enum(['default', 'low', 'medium', 'high']);
export type ReasoningEffort = z.infer<typeof ReasoningEffortSchema>;

export const REASONING_EFFORTS = ReasoningEffortSchema.options;

export const REASONING_EFFORT_LABELS: Record<ReasoningEffort, string> = {
  default: 'Model default',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};
