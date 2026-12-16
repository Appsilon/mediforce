import { z } from 'zod';
import {
  AddStepToolSchema,
  UpdateStepToolSchema,
  RemoveStepToolSchema,
  ListModelsToolSchema,
  WORKFLOW_ASSISTANT_TOOLS,
  WORKFLOW_ASSISTANT_PLATFORM_TOOLS,
  isPlatformToolName,
  toProcessDefinition,
  mergeVerdictTransitions,
  ensureEntryStepFirst,
  validateStepReferences,
  OUTPUT_TOKEN_DEFAULTS,
  parseWorkflowTemplate,
  applyWorkflowAssistantToolCalls,
  type WorkflowAssistantToolName,
  type WorkflowSettings,
  type WorkflowStep,
  type WorkflowDefinition,
  type ReasoningEffort,
} from '@mediforce/platform-core';
import { validateStepGraph } from '@mediforce/workflow-engine';
import type {
  AskWorkflowAssistantInput,
  AskWorkflowAssistantOutput,
  WorkflowAssistantToolCall,
  WorkflowAssistantProgress,
} from '../../contract/workflow-assistant';
import type { CallerScope } from '../../repositories/index';
import { HandlerError, ValidationError } from '../../errors';
import { callOpenRouter, type OpenRouterChatMessage, type OpenRouterToolDefinition } from '../../services/openrouter-client';
import { PlanQuestionSchema } from '../../contract/workflow-assistant';
import { buildWorkflowAssistantSystemPrompt } from './_lib/system-prompt';
import { callerInstructionMessages } from './_lib/caller-instructions';
import { runWorkflowPlatformTool } from './_lib/run-platform-tool';
import { LIST_MODELS_TOOL_NAME, runListModelsTool } from './_lib/list-models-tool';
import { requireOpenRouterApiKey } from '../../services/openrouter-key';
import { parseModelJson } from './_lib/parse-model-json';
import {
  parseToolArguments,
  recordAssistantPrompt,
  toolDefinitions,
  type ToolIssueHint,
} from '../../assistant-core';
import { callerUserId } from '../../auth';
import { loadModelSettings, resolveDefaultModel, resolveOutputTokens } from '../../services/model-settings';

interface AskScopedInput extends AskWorkflowAssistantInput {
  namespace: string;
}

// A large build spans several turns: each turn produces as many steps as fit in
// the output budget, then a length-cutoff is treated as a chunk boundary and the
// model continues (see the loop below). The cap bounds a genuinely runaway loop;
// every turn must apply at least one step to keep going, so it can't spin.
const MAX_TOOL_LOOP_ITERATIONS = 12;

// Per-turn output budget. Kept comfortably under the 32k-context floor the model
// picker enforces, so a large embedded system prompt still leaves room. Bigger
// means fewer chunks (each chunk re-sends the prompt), but truncation is
// recoverable, so this is a throughput knob, not a correctness one.
const ASSISTANT_MAX_OUTPUT_TOKENS = OUTPUT_TOKEN_DEFAULTS.assistant;
const STUCK_REPLY_MAX_OUTPUT_TOKENS = 500;

function buildToolDefinitions(options: { canSchedule: boolean }): OpenRouterToolDefinition[] {
  // Platform tools run here, as the caller, and their results come back into
  // this same conversation — unlike the canvas tools, which the browser applies.
  // A schedule attaches to a saved workflow, so on a canvas that has never been saved the tool is not offered at all.
  const platformTools = Object.fromEntries(
    Object.entries(WORKFLOW_ASSISTANT_PLATFORM_TOOLS).filter(([name]) => name !== 'create_cron_trigger' || options.canSchedule),
  );
  return toolDefinitions({
    ...WORKFLOW_ASSISTANT_TOOLS,
    ...platformTools,
    [LIST_MODELS_TOOL_NAME]: ListModelsToolSchema,
  });
}

type ParsedMutationCall =
  | { ok: true; toolCall: WorkflowAssistantToolCall }
  | { ok: false; error: string };

const workflowIssueHint: ToolIssueHint = (issue, received) => {
  const field = issue.path[issue.path.length - 1];
  if (issue.code === 'invalid_type' && issue.expected === 'object' && field === 'action') {
    return ` — must be a nested object like { kind: "email", config: { ... } }, not a plain string`;
  }
  if (field === 'type' && received === 'terminal') {
    return ` — terminal steps are not added or edited through these tools; the canvas keeps exactly one terminal automatically. To end a path, point that step's transition (or a verdict target) at the existing terminal step's id from the current canvas state instead.`;
  }
  return '';
};

export function parseMutationToolCall(toolName: string, parsedArguments: unknown): ParsedMutationCall {
  // Driven off the registry that `buildToolDefinitions` advertises to the
  // model. A hand-written ladder here meant a tool could be offered and then
  // rejected on arrival — and because the completeness gate requires every
  // resolved call to be a mutation, a rejected one discarded the whole batch.
  const schema: z.ZodType | undefined = WORKFLOW_ASSISTANT_TOOLS[toolName as WorkflowAssistantToolName];
  if (schema === undefined) {
    const valid = [
      ...Object.keys(WORKFLOW_ASSISTANT_TOOLS),
      ...Object.keys(WORKFLOW_ASSISTANT_PLATFORM_TOOLS),
      LIST_MODELS_TOOL_NAME,
    ].join(', ');
    return { ok: false, error: `Unknown tool '${toolName}'. Valid tools: ${valid}.` };
  }
  const parsed = parseToolArguments(toolName, schema, parsedArguments, workflowIssueHint);
  return parsed.ok
    ? { ok: true, toolCall: { tool: toolName, arguments: parsed.data } as WorkflowAssistantToolCall }
    : parsed;
}

type Transitions = WorkflowDefinition['transitions'];

type ValidatedGraph =
  | { valid: true; steps: WorkflowStep[]; transitions: Transitions; inheritedErrors: string[] }
  | { valid: false; errors: string[]; steps: WorkflowStep[]; transitions: Transitions; inheritedErrors: string[] };

/**
 * The canvas as it stands after the calls so far, in the terms the model needs
 * to fix it: every step's real id, and every edge.
 *
 * Without this a retry was unanswerable. The canvas state in the conversation
 * is the one sent at the start; a step added this turn carries an id the
 * reducer assigned, which the model has never seen; and the `clientId` it used
 * is dead by the next response. So "reconnect the disconnected step" named
 * something it could not name, every guess came back as an unknown step, and
 * the loop ran to its cap.
 */
function describeGraph(steps: WorkflowStep[], transitions: Transitions): string {
  const stepList = steps.map((step) => `${step.id} (${step.name})`).join(', ');
  const edgeList = transitions.length > 0
    ? transitions.map((t) => `${t.from} → ${t.to}`).join(', ')
    : 'none';
  return `The canvas now holds these steps, by id: ${stepList}. Transitions: ${edgeList}.`;
}

// The graph and reference errors a definition already carries, so the gate can tell a defect this turn introduced from one it inherited.
function collectGraphErrors(
  steps: WorkflowStep[],
  transitions: Transitions,
  namespace: string,
): string[] {
  const merged = mergeVerdictTransitions(steps, transitions);
  const ordered = ensureEntryStepFirst(steps, merged);
  const graph = validateStepGraph(toProcessDefinition({
    name: 'simulated',
    version: 1,
    namespace,
    visibility: 'private',
    steps: ordered,
    transitions: merged,
  }));
  return [
    ...(graph.valid ? [] : graph.errors),
    ...validateStepReferences(steps, merged).filter((i) => i.severity === 'error').map((i) => i.message),
  ];
}

// What to tell the model about defects the canvas arrived with.
function inheritedNote(inheritedErrors: string[]): string {
  if (inheritedErrors.length === 0) return '';
  return `\n\nSeparately, this workflow already had ${inheritedErrors.length === 1 ? 'a problem' : 'problems'} before you touched it: ${inheritedErrors.join('; ')}. Do not silently fix ${inheritedErrors.length === 1 ? 'it' : 'them'} unless that is what was asked — mention ${inheritedErrors.length === 1 ? 'it' : 'them'} in your reply and offer to.`;
}

export function validateResultingGraph(
  currentDefinition: {
    steps: WorkflowStep[];
    transitions: Transitions;
    settings?: WorkflowSettings & { inputForNextRun?: WorkflowDefinition['inputForNextRun'] };
  },
  toolCalls: WorkflowAssistantToolCall[],
  namespace: string,
): ValidatedGraph {
  const applied = applyWorkflowAssistantToolCalls(
    currentDefinition.steps,
    currentDefinition.transitions,
    toolCalls,
    currentDefinition.settings ?? {},
    currentDefinition.settings?.inputForNextRun,
  );
  const mergedTransitions = mergeVerdictTransitions(applied.steps, applied.transitions);
  const orderedSteps = ensureEntryStepFirst(applied.steps, mergedTransitions);
  const result = validateStepGraph(toProcessDefinition({
    name: 'simulated',
    version: 1,
    namespace,
    visibility: 'private',
    steps: orderedSteps,
    transitions: mergedTransitions,
  }));
  const referenceErrors = validateStepReferences(applied.steps, mergedTransitions)
    .filter((i) => i.severity === 'error')
    .map((i) => i.message);
  const graphErrors = result.valid ? [] : result.errors;
  // Reducer-level errors (e.g. remove_step on an unknown id) must fail the gate
  // even when the *unchanged* graph is still valid — otherwise a rejected call
  // is reported to the UI as applied. Read outcomes before the early return.
  const outcomeErrors = applied.outcomes.flatMap((o) => (o.error ? [o.error] : []));
  // Canonical cross-field validation (same gate register uses): catches rules the
  // graph/reference checks don't — e.g. an `action` executor with no action config,
  // a wait action with neither duration nor deadline. Templates carry no namespace.
  // The workflow-level fields go through the same parse, so a model writing
  // `url: 'not-a-url'` is told at the gate rather than failing the whole save
  // later at register — which is what the guide promises this gate does.
  const templateParse = parseWorkflowTemplate({
    name: 'simulated',
    ...applied.settings,
    steps: orderedSteps,
    transitions: mergedTransitions,
    // An entry naming a step that does not exist is refused here, which is the
    // only check carry-over gets before a save.
    ...(applied.inputForNextRun === undefined ? {} : { inputForNextRun: applied.inputForNextRun }),
  });
  const schemaErrors = templateParse.success
    ? []
    : templateParse.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
  const applied_ = { steps: orderedSteps, transitions: mergedTransitions };

  // What the canvas was already wrong about before this turn touched it.
  const inheritedErrors = collectGraphErrors(
    currentDefinition.steps,
    currentDefinition.transitions,
    namespace,
  );
  const introduced = (error: string): boolean => inheritedErrors.includes(error) === false;
  const errors = [...graphErrors, ...referenceErrors, ...outcomeErrors, ...schemaErrors].filter(introduced);
  if (errors.length === 0) {
    return { valid: true, ...applied_, inheritedErrors };
  }
  return { valid: false, errors, ...applied_, inheritedErrors };
}

/** What the assistant says when it could not finish: the reply the person
 *  reads, and at most a few questions with the answer it would take. */
const StuckReplySchema = z.object({
  reply: z.string().min(1).max(1000),
  questions: z.array(PlanQuestionSchema).max(3),
});

/**
 * The turn after a build that could not finish.
 *
 * Throwing here is what the pane turned into an error toast: the person's turn
 * was gone and there was nothing to act on, while the model knew exactly what
 * it had been unable to resolve. One more short call turns that into a question
 * with a recommended answer, which is the same shape the planning turn returns
 * and the same card renders. Returns null when even this fails — then an error
 * is the honest answer.
 */
async function askWhatItCouldNotResolve(
  model: string,
  maxTokens: number,
  reasoningEffort: ReasoningEffort,
  apiKey: string,
  messages: OpenRouterChatMessage[],
  errors: string[],
): Promise<z.infer<typeof StuckReplySchema> | null> {
  try {
    const response = await callOpenRouter({
      model,
      apiKey,
      maxTokens,
      reasoningEffort,
      messages: [
        ...messages,
        {
          role: 'user',
          content: `You could not finish this build. What stopped you: ${errors.join('; ')}.\n\nDo not try again. Answer with a single JSON object and nothing else: {"reply": "one or two sentences saying plainly what you could not do", "questions": [{"id": "...", "question": "...", "recommended": "..."}]}. Ask at most two questions, only ones whose answer would let you finish, each with the answer you would take if the person simply agreed. If nothing they could tell you would help, return an empty questions array and say what is wrong instead.`,
        },
      ],
    });
    return parseModelJson(response.content, StuckReplySchema);
  } catch {
    return null;
  }
}

export async function askWorkflowAssistant(
  input: AskScopedInput,
  scope: CallerScope,
  onProgress?: (event: WorkflowAssistantProgress) => void,
): Promise<AskWorkflowAssistantOutput> {
  if (typeof input.namespace !== 'string' || input.namespace.length === 0) {
    throw new ValidationError('Missing required query parameter: namespace');
  }

  const apiKey = await requireOpenRouterApiKey(scope, input.namespace);
  const modelSettings = await loadModelSettings(scope.workspaces, { namespace: input.namespace, userId: callerUserId(scope.caller) });
  const model = input.model ?? (await resolveDefaultModel(scope.models, modelSettings));

  await recordAssistantPrompt(scope, {
    namespace: input.namespace,
    model,
    messages: input.messages,
    action: 'workflow_assistant.prompt',
    description: `AI Assistant prompt (model: ${model})`,
    basis: 'Workflow designer AI Assistant request',
    entityType: 'workflow_assistant',
    entityId: 'workflow-assistant',
    logTag: 'workflow-assistant',
  });

  const tools = buildToolDefinitions({ canSchedule: input.workflowName !== undefined });
  const messages: OpenRouterChatMessage[] = [
    { role: 'system', content: buildWorkflowAssistantSystemPrompt() },
    ...(await callerInstructionMessages(scope, input.namespace)),
    {
      role: 'system',
      content: `Current canvas state:\n${JSON.stringify(input.workflowDefinition, null, 2)}`,
    },
    ...input.messages.map((m) => ({ role: m.role, content: m.content }) satisfies OpenRouterChatMessage),
  ];

  let lastErrors: string[] = [];
  const accumulatedToolCalls: WorkflowAssistantToolCall[] = [];
  const maxTokens = await resolveOutputTokens(scope.models, modelSettings, { model, defaultTokens: ASSISTANT_MAX_OUTPUT_TOKENS });

  for (let iteration = 0; iteration < MAX_TOOL_LOOP_ITERATIONS; iteration++) {
    onProgress?.({ type: 'thinking', round: iteration + 1 });
    const response = await callOpenRouter({ model, messages, apiKey, tools, maxTokens, reasoningEffort: modelSettings.reasoningEffort });
    const truncated = response.finishReason === 'length';

    if (response.toolCalls.length === 0) {
      // The model stopped calling tools. If it was cut off mid-sentence with no
      // salvageable step, that's a genuine failure — surface it.
      if (truncated) {
        throw new HandlerError('validation', 'The assistant ran out of room before it finished its answer, so nothing was applied. Ask for a smaller part of the workflow first (for example one step), then build on it.', { reason: 'output_limit' });
      }
      // Terminal completeness gate: a build that spanned several turns ends here.
      // Never hand back a graph the user then can't save — re-prompt to finish it.
      if (accumulatedToolCalls.length > 0) {
        const finalCheck = validateResultingGraph(input.workflowDefinition, accumulatedToolCalls, input.namespace);
        if (!finalCheck.valid) {
          lastErrors = finalCheck.errors;
          messages.push({ role: 'assistant', content: response.content });
          messages.push({
            role: 'user',
            content: `The workflow isn't finished — it's structurally incomplete: ${finalCheck.errors.join('; ')}. Connect the remaining steps with update_step's insertAfterId/insertBeforeId (referencing real ids from canvas state), then write your short reply.`,
          });
          continue;
        }
      }
      if (accumulatedToolCalls.length > 0 && response.content === '') {
        lastErrors = ['The model finished a structurally valid workflow but never wrote a text reply.'];
        console.error(`[workflow-assistant] model finished with a valid graph but empty content (iteration ${String(iteration + 1)}/${String(MAX_TOOL_LOOP_ITERATIONS)}) — requesting the missing reply`);
        messages.push({
          role: 'user',
          content: `Those changes were applied and the workflow is complete — but you didn't write a reply. Write one now: one or two sentences in plain language summarizing what you built, exactly as if you were saying it to the user for the first time (see "Conversational style").`,
        });
        continue;
      }
      return accumulatedToolCalls.length > 0
        ? { reply: response.content, toolCalls: accumulatedToolCalls }
        : { reply: response.content };
    }

    const resolved = response.toolCalls.map((call) => {
      if (call.function.name === LIST_MODELS_TOOL_NAME) {
        return { call, kind: 'list_models' as const };
      }
      let parsedArguments: unknown;
      try {
        parsedArguments = JSON.parse(call.function.arguments);
      } catch {
        return { call, kind: 'error' as const, error: `Malformed JSON arguments for '${call.function.name}'.` };
      }
      if (isPlatformToolName(call.function.name)) {
        return { call, kind: 'platform' as const, toolName: call.function.name, arguments: parsedArguments };
      }
      const parsed = parseMutationToolCall(call.function.name, parsedArguments);
      return parsed.ok
        ? { call, kind: 'mutation' as const, toolCall: parsed.toolCall }
        : { call, kind: 'error' as const, error: parsed.error };
    });

    if (truncated) {
      // Cut off mid-stream: apply the leading run of cleanly-parsed mutations,
      // drop the truncated tail, and ask the model to continue from the applied
      // state. The completeness gate runs only when it finally stops, so this
      // intermediate graph is allowed to be incomplete.
      const salvaged: WorkflowAssistantToolCall[] = [];
      for (const r of resolved) {
        if (r.kind === 'mutation') salvaged.push(r.toolCall);
        else break;
      }
      if (salvaged.length === 0) {
        throw new HandlerError('validation', 'The assistant ran out of room before it finished its answer, so nothing was applied. Ask for a smaller part of the workflow first (for example one step), then build on it.', { reason: 'output_limit' });
      }
      accumulatedToolCalls.push(...salvaged);
      const salvagedCalls = response.toolCalls.slice(0, salvaged.length);
      messages.push({ role: 'assistant', content: response.content, tool_calls: salvagedCalls });
      for (const call of salvagedCalls) {
        messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify({ applied: true }) });
      }
      messages.push({
        role: 'user',
        content: `Your previous turn was cut off before you finished — the ${String(salvaged.length)} step${salvaged.length === 1 ? '' : 's'} above ${salvaged.length === 1 ? 'was' : 'were'} applied. Continue building the rest of the workflow from the current state; do not repeat steps you already added.`,
      });
      continue;
    }

    if (resolved.every((r) => r.kind === 'mutation')) {
      accumulatedToolCalls.push(...resolved.map((r) => r.toolCall));

      const graphCheck = validateResultingGraph(input.workflowDefinition, accumulatedToolCalls, input.namespace);
      if (graphCheck.valid) {
        // A batch that leaves the graph valid is not evidence the request is done: a model that opens with `update_workflow` and a sentence announcing the build leaves the starter graph exactly as valid as it found it.
        lastErrors = [];
        messages.push({ role: 'assistant', content: response.content, tool_calls: response.toolCalls });
        for (const r of resolved) {
          messages.push({ role: 'tool', tool_call_id: r.call.id, content: JSON.stringify({ applied: true }) });
        }
        messages.push({
          role: 'user',
          content: `Those changes were applied.\n\n${describeGraph(graphCheck.steps, graphCheck.transitions)}\n\nIf anything the request asked for is still missing — a step, a file, a condition, a workflow-level field — continue with more tool calls, using the ids above (the clientIds from your previous response no longer resolve) and without repeating what is already applied. If it is all there, reply with no tool calls: one or two sentences in plain language summarizing what you built.${inheritedNote(graphCheck.inheritedErrors)}`,
        });
        continue;
      }

      lastErrors = graphCheck.errors;
      console.error(`[workflow-assistant] graph validation error after tool calls (iteration ${String(iteration + 1)}/${String(MAX_TOOL_LOOP_ITERATIONS)}):`, lastErrors);
      messages.push({ role: 'assistant', content: response.content, tool_calls: response.toolCalls });
      for (const r of resolved) {
        messages.push({ role: 'tool', tool_call_id: r.call.id, content: JSON.stringify({ applied: true }) });
      }
      messages.push({
        role: 'user',
        content: `Those changes were applied, but the resulting workflow graph is incomplete: ${graphCheck.errors.join('; ')}.\n\n${describeGraph(graphCheck.steps, graphCheck.transitions)}\n\nFix it with those ids — update_step's insertAfterId/insertBeforeId connects a step that exists, add_step adds one that is genuinely missing. The clientIds from your previous response no longer resolve; use the ids above. Then write a short reply summarizing what you built, same as any other turn.`,
      });
      continue;
    }

    lastErrors = resolved.filter((r) => r.kind === 'error').map((r) => r.error);
    if (lastErrors.length > 0) {
      console.error(`[workflow-assistant] tool call error (iteration ${String(iteration + 1)}/${String(MAX_TOOL_LOOP_ITERATIONS)}):`, lastErrors);
    }
    messages.push({ role: 'assistant', content: response.content, tool_calls: response.toolCalls });
    for (const r of resolved) {
      if (r.kind === 'list_models') {
        onProgress?.({ type: 'tool', round: iteration + 1, callId: r.call.id, tool: LIST_MODELS_TOOL_NAME, status: 'running' });
        let result: unknown;
        try {
          result = await runListModelsTool(scope);
        } catch (err) {
          onProgress?.({ type: 'tool', round: iteration + 1, callId: r.call.id, tool: LIST_MODELS_TOOL_NAME, status: 'failed', error: err instanceof Error ? err.message : String(err) });
          throw err;
        }
        messages.push({ role: 'tool', tool_call_id: r.call.id, content: JSON.stringify(result) });
        onProgress?.({ type: 'tool', round: iteration + 1, callId: r.call.id, tool: LIST_MODELS_TOOL_NAME, status: 'done' });
      } else if (r.kind === 'platform') {
        onProgress?.({ type: 'tool', round: iteration + 1, callId: r.call.id, tool: r.toolName, status: 'running', arguments: r.arguments });
        const result = await runWorkflowPlatformTool(r.toolName, r.arguments, scope, input.namespace, input.workflowName);
        messages.push({ role: 'tool', tool_call_id: r.call.id, content: JSON.stringify(result) });
        if (result !== null && typeof result === 'object' && 'error' in result) {
          onProgress?.({ type: 'tool', round: iteration + 1, callId: r.call.id, tool: r.toolName, status: 'failed', error: String(result.error) });
        } else {
          onProgress?.({ type: 'tool', round: iteration + 1, callId: r.call.id, tool: r.toolName, status: 'done' });
        }
      } else if (r.kind === 'error') {
        onProgress?.({ type: 'tool', round: iteration + 1, callId: r.call.id, tool: r.call.function.name, status: 'failed', error: r.error });
        messages.push({ role: 'tool', tool_call_id: r.call.id, content: JSON.stringify({ error: r.error }) });
      } else {
        messages.push({
          role: 'tool',
          tool_call_id: r.call.id,
          content: JSON.stringify({ deferred: true, reason: 'Another call in this turn needs fixing first — retry this one after.' }),
        });
      }
    }
  }

  const stuckMaxTokens = await resolveOutputTokens(scope.models, modelSettings, {
    model,
    defaultTokens: STUCK_REPLY_MAX_OUTPUT_TOKENS,
    raiseOnly: true,
  });
  const stuck = await askWhatItCouldNotResolve(model, stuckMaxTokens, modelSettings.reasoningEffort, apiKey, messages, lastErrors);
  if (stuck !== null) {
    return stuck.questions.length > 0
      ? { reply: stuck.reply, questions: stuck.questions }
      : { reply: stuck.reply };
  }

  throw new HandlerError(
    'internal',
    lastErrors.length > 0
      ? `The assistant could not complete this change after several attempts, so nothing was applied. Last problem it hit: ${lastErrors.join('; ')}. Try rephrasing, or ask for one step at a time.`
      : 'The assistant could not complete this change after several attempts, so nothing was applied. Try rephrasing, or ask for one step at a time.',
  );
}
