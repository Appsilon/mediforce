import { z } from 'zod';
import { OUTPUT_TOKEN_DEFAULTS } from '@mediforce/platform-core';
import type {
  AskWorkflowMonitoringAssistantInput,
  AskWorkflowMonitoringAssistantOutput,
  WorkflowMonitoringAssistantProgress,
} from '../../contract/workflow-monitoring';
import type { CallerScope } from '../../repositories/index';
import { recordAssistantPrompt, runProposalToolLoop, saveAssistantConversation } from '../../assistant-core';
import { requireOpenRouterApiKey } from '../../services/openrouter-key';
import { callerUserId } from '../../auth';
import { loadModelSettings, resolveDefaultModel, resolveOutputTokens } from '../../services/model-settings';

const MAX_TOOL_LOOP_ITERATIONS = 8;
const MONITORING_ASSISTANT_SYSTEM_PROMPT = 'You help a person understand Monitoring stats for one workflow step: '
  + 'run count, first-time acceptance rate, and mean execution duration, within a version and date window. '
  + 'Call get_monitoring_stats to read the numbers before answering; never guess them. Be concise.';

type MonitoringPlatformTool = 'get_monitoring_stats';

/** One turn with a step's read-only Monitoring Assistant, on the shared
 *  assistant core: it may only read this step's own stats (no proposals, no
 *  writes), scoped to the same version/date window the Monitoring tab shows.
 *  Saved to the caller's conversation about that step. */
export async function askWorkflowMonitoringAssistant(
  input: AskWorkflowMonitoringAssistantInput,
  scope: CallerScope,
  onProgress?: (event: WorkflowMonitoringAssistantProgress) => void,
): Promise<AskWorkflowMonitoringAssistantOutput> {
  return saveAssistantConversation(
    scope,
    { namespace: input.namespace, kind: 'monitoring', conversationId: input.conversationId, messages: input.messages, workflowName: input.workflowName, stepId: input.stepId },
    () => runWorkflowMonitoringAssistant(input, scope, onProgress),
  );
}

async function runWorkflowMonitoringAssistant(
  input: AskWorkflowMonitoringAssistantInput,
  scope: CallerScope,
  onProgress?: (event: WorkflowMonitoringAssistantProgress) => void,
): Promise<AskWorkflowMonitoringAssistantOutput> {
  const apiKey = await requireOpenRouterApiKey(scope, input.namespace);
  const modelSettings = await loadModelSettings(scope.workspaces, { namespace: input.namespace, userId: callerUserId(scope.caller) });
  const model = input.model ?? (await resolveDefaultModel(scope.models, modelSettings));
  const maxTokens = await resolveOutputTokens(scope.models, modelSettings, { model, defaultTokens: OUTPUT_TOKEN_DEFAULTS.assistant });

  await recordAssistantPrompt(scope, {
    namespace: input.namespace,
    model,
    messages: input.messages,
    action: 'workflow_monitoring_assistant.prompt',
    description: `Monitoring Assistant prompt for ${input.workflowName}/${input.stepId} (model: ${model})`,
    basis: 'Monitoring Assistant request',
    entityType: 'workflow_monitoring_assistant',
    entityId: `${input.namespace}/${input.workflowName}/${input.stepId}`,
    logTag: 'workflow-monitoring-assistant',
  });

  const executePlatformTool = async (_tool: MonitoringPlatformTool) => {
    const steps = await scope.runs.getStepMonitoringStats({
      namespace: input.namespace,
      definitionName: input.workflowName,
      definitionVersion: input.version === undefined ? undefined : String(input.version),
      since: input.since === undefined ? undefined : new Date(input.since),
      until: input.until === undefined ? undefined : new Date(input.until),
    });
    return steps.find((step) => step.stepId === input.stepId) ?? { stepId: input.stepId, runCount: 0, decisions: 0, acceptanceRate: null, meanDurationMs: null };
  };

  const result = await runProposalToolLoop<MonitoringPlatformTool>({
    model,
    apiKey,
    messages: [
      { role: 'system', content: MONITORING_ASSISTANT_SYSTEM_PROMPT },
      { role: 'system', content: `Step '${input.stepId}' of workflow '${input.workflowName}' v${input.version === undefined ? 'all' : String(input.version)} in workspace '${input.namespace}'.` },
      ...input.messages.map((message) => ({ role: message.role, content: message.content })),
    ],
    proposalTools: {},
    platformTools: { get_monitoring_stats: z.object({}) },
    executePlatformTool,
    maxIterations: MAX_TOOL_LOOP_ITERATIONS,
    maxTokens,
    reasoningEffort: modelSettings.reasoningEffort,
    onProgress,
  });

  return { reply: result.reply };
}
