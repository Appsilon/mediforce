import {
  OUTPUT_TOKEN_DEFAULTS,
  EVALUATION_ASSISTANT_PLATFORM_TOOLS,
  EVALUATION_ASSISTANT_PROPOSAL_TOOLS,
  EVALUATION_ASSISTANT_TOOLSETS,
  pickTools,
  type EvaluationAssistantPlatformToolName,
  type EvaluationSubject,
  type EvaluatorCheck,
} from '@mediforce/platform-core';
import {
  ProposalViewSchema,
  type AskEvaluationAssistantInput,
  type AskEvaluationAssistantOutput,
  type EvaluationAssistantProgress,
  type PreparedEvalRun,
} from '../../contract/evaluation-assistant';
import type { PreviewEvaluatorOutput } from '../../contract/evaluation';
import type { CallerScope } from '../../repositories/index';
import { recordAssistantPrompt, runProposalToolLoop, saveAssistantConversation } from '../../assistant-core';
import { requireOpenRouterApiKey } from '../../services/openrouter-key';
import { loadEvaluationSubject, subjectRef, subjectKey, subjectName } from '../evaluation/_lib/evaluation-subject';
import { EVALUATION_ASSISTANT_SYSTEM_PROMPTS, briefMessage, unattendedBudgetMessage } from './_lib/system-prompt';
import { executeEvaluationTool, type UnattendedGrant } from './_lib/run-evaluation-tool';
import { reviewEvaluationProposal, type PreviewedCheck } from './_lib/review-proposal';
import { callerUserId } from '../../auth';
import { loadModelSettings, resolveDefaultModel, resolveOutputTokens } from '../../services/model-settings';

// Leave room for paged trajectory reads and preview/repair cycles for several checks.
const MAX_TOOL_LOOP_ITERATIONS = 32;
const ASSISTANT_MAX_OUTPUT_TOKENS = OUTPUT_TOKEN_DEFAULTS.assistant;
const TRUNCATED_RESPONSE_NOTICE = 'Your last response was cut off at the output-token limit before it finished, and no tool call in it ran. Work one check at a time: a single tool call per response, for one check, and short prose, then the next check once it is done. If you were writing your final answer, give it again more briefly.';

/** Who the assistant is evaluating: a Step of a workflow version, or an Agent on its own (ADR-0029). */
function subjectContext(step: EvaluationSubject, name: string, version: number): string {
  if (step.kind === 'step') {
    return `You are evaluating step '${step.stepId}' ("${name}") of workflow '${step.workflowName}' v${version} in workspace '${step.namespace}'.`;
  }
  return `You are evaluating ${subjectName(step, false)} ("${name}") on its own, outside any workflow, in workspace '${step.namespace}'. `
    + 'Each Eval Case\'s triggerPayload is its whole input. Its production runs are those of the steps that use it: write cases from what they were given.';
}

function preparedRun(result: unknown): PreparedEvalRun | null {
  if (result === null || typeof result !== 'object' || !('prepared' in result)) return null;
  const prepared = (result as { prepared: { evalRunId: string; budgetUsd: number; estimate: { totalUsd: number | null }; trials: number } }).prepared;
  return { evalRunId: prepared.evalRunId, budgetUsd: prepared.budgetUsd, estimatedUsd: prepared.estimate.totalUsd, trials: prepared.trials };
}

/**
 * One turn with a Step's Evaluation Assistant (ADR-0023 D14–D16), on the
 * shared assistant core, about the Step as `definitionVersion` has it — its
 * runnable version when absent. Reads and `preview_evaluator` run as the caller;
 * plans, Evaluators and their new versions, cases (harvested or synthesized),
 * outputs to label and Brief drafts come back as proposals, each reviewed
 * against the platform first — a proposed check carries its self-test on
 * real outputs; a prepared Eval Run comes back for the person to confirm — or
 * is started by the assistant itself, within `unattendedBudgetUsd` when the
 * person granted one for the request (D15). Failures are diagnosed and fixes
 * proposed as cards; nothing is applied to the step. The
 * Step's Evaluation Brief is sent every turn. `onProgress` hears each model
 * round and tool call as it runs. Saved to the caller's conversation about
 * its subject.
 */
export async function askEvaluationAssistant(
  input: AskEvaluationAssistantInput,
  scope: CallerScope,
  onProgress?: (event: EvaluationAssistantProgress) => void,
): Promise<AskEvaluationAssistantOutput> {
  const step = subjectRef(input);
  const links = step.kind === 'step' ? { workflowName: step.workflowName, stepId: step.stepId } : { agentId: step.agentId };
  return saveAssistantConversation(
    scope,
    { namespace: step.namespace, kind: 'evaluation', conversationId: input.conversationId, messages: input.messages, ...links },
    () => runEvaluationAssistant(input, step, scope, onProgress),
  );
}

async function runEvaluationAssistant(
  input: AskEvaluationAssistantInput,
  step: EvaluationSubject,
  scope: CallerScope,
  onProgress?: (event: EvaluationAssistantProgress) => void,
): Promise<AskEvaluationAssistantOutput> {
  const { definition, step: workflowStep, agent } = await loadEvaluationSubject(scope, step, 'read', step.kind === 'step' ? input.definitionVersion : undefined);
  const apiKey = await requireOpenRouterApiKey(scope, step.namespace);
  const modelSettings = await loadModelSettings(scope.workspaces, { namespace: step.namespace, userId: callerUserId(scope.caller) });
  const model = input.model ?? (await resolveDefaultModel(scope.models, modelSettings));

  await recordAssistantPrompt(scope, {
    namespace: step.namespace,
    model,
    messages: input.messages,
    ...(input.unattendedBudgetUsd === undefined ? {} : { extraInput: { unattendedBudgetUsd: input.unattendedBudgetUsd } }),
    action: 'evaluation_assistant.prompt',
    description: `Evaluation Assistant prompt for ${subjectName(step, false)} (model: ${model})`,
    basis: 'Evaluation Assistant request (ADR-0023 D14)',
    entityType: 'evaluation_assistant',
    entityId: subjectKey(step),
    logTag: 'evaluation-assistant',
  });

  const [brief] = await scope.evaluation.listBriefs(step);
  const toolset = EVALUATION_ASSISTANT_TOOLSETS[step.kind];
  const unattended: UnattendedGrant | undefined = input.unattendedBudgetUsd === undefined
    ? undefined
    : { remainingUsd: input.unattendedBudgetUsd, started: [] };
  const previewed: PreviewedCheck[] = [];
  const executePlatformTool = async (toolName: EvaluationAssistantPlatformToolName, args: unknown) => {
    const toolResult = await executeEvaluationTool(toolName, args, scope, { step, definition, workflowStep, agent, ...(unattended === undefined ? {} : { unattended }) });
    // A preview on runs the assistant chose skips the Eval Cases, so it cannot stand in for the card's self-test.
    const { check, agentRunIds } = args as { check: EvaluatorCheck; agentRunIds?: string[] };
    if (toolName === 'preview_evaluator' && agentRunIds === undefined) {
      previewed.push({ check, preview: toolResult as PreviewEvaluatorOutput });
    }
    return toolResult;
  };
  const maxTokens = await resolveOutputTokens(scope.models, modelSettings, { model, defaultTokens: ASSISTANT_MAX_OUTPUT_TOKENS });
  const result = await runProposalToolLoop({
    model,
    apiKey,
    messages: [
      { role: 'system', content: EVALUATION_ASSISTANT_SYSTEM_PROMPTS[step.kind] },
      { role: 'system', content: subjectContext(step, workflowStep.name, definition.version) },
      { role: 'system', content: briefMessage(brief ?? null, step.kind) },
      { role: 'system', content: unattendedBudgetMessage(input.unattendedBudgetUsd, step.kind) },
      ...input.messages.map((message) => ({ role: message.role, content: message.content })),
    ],
    proposalTools: pickTools(EVALUATION_ASSISTANT_PROPOSAL_TOOLS, toolset.proposals),
    platformTools: pickTools(EVALUATION_ASSISTANT_PLATFORM_TOOLS, toolset.platform),
    executePlatformTool,
    reviewProposal: (toolName, args) => reviewEvaluationProposal(toolName, args, scope, step, previewed),
    maxIterations: MAX_TOOL_LOOP_ITERATIONS,
    maxTokens,
    reasoningEffort: modelSettings.reasoningEffort,
    truncatedResponseNotice: TRUNCATED_RESPONSE_NOTICE,
    onProgress,
  });

  return {
    reply: result.reply,
    proposals: result.proposals.map(({ tool, arguments: proposed, evidence }) =>
      ProposalViewSchema.parse({ tool, arguments: proposed, ...evidence })),
    preparedEvalRuns: result.platformCalls
      .filter((call) => call.tool === 'prepare_eval_run')
      .flatMap((call) => {
        const prepared = preparedRun(call.result);
        return prepared === null ? [] : [prepared];
      }),
    startedEvalRuns: unattended?.started ?? [],
  };
}
