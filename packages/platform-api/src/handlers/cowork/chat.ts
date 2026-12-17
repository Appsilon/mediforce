import {
  McpClientManager,
  type McpToolDefinition,
} from '@mediforce/mcp-client';
import { OUTPUT_TOKEN_DEFAULTS, type ConversationTurn, type CoworkSession, type OutputSchemaShape } from '@mediforce/platform-core';
import {
  HandlerError,
  PreconditionFailedError,
} from '../../errors';
import { loadOr404 } from '../_helpers';
import { OPENROUTER_KEY_MISSING_MESSAGE } from '../../services/openrouter-key';
import type { CallerScope } from '../../repositories/index';
import type {
  ChatCoworkSessionInput,
  ChatCoworkSessionOutput,
  ChatCoworkToolCall,
} from '../../contract/cowork';
import {
  buildMessages,
  buildToolsArray,
  buildMcpSystemPromptSection,
  type ChatMessage,
} from './_lib/build-messages';
import {
  callOpenRouter,
  type OpenRouterToolCall,
} from '../../services/openrouter-client';
import { validateOutputSchema } from '@mediforce/agent-runtime';
import { callerUserId } from '../../auth';
import { loadModelSettings, resolveDefaultModel, resolveOutputTokens, type ModelSettings } from '../../services/model-settings';

const MAX_TOOL_LOOP_ITERATIONS = 10;
/**
 * Output budget per turn. A full WorkflowDefinition artifact (many steps,
 * transitions, descriptions) is emitted as `update_artifact` tool-call
 * arguments and routinely exceeds the client's 4096 default — truncation
 * there yields invalid JSON and a silently dropped artifact. 16k gives the
 * model room to emit a complete definition in one turn.
 */
const CHAT_MAX_TOKENS = OUTPUT_TOKEN_DEFAULTS.coworkChat;
const COWORK_DEBUG = process.env.COWORK_DEBUG === 'true';

function artifactTruncatedMessage(maxTokens: number): string {
  return (
    `Artifact update failed: model response truncated at the ${maxTokens}-token limit ` +
    '(the artifact is too large to emit in one turn). Emit a smaller artifact and build it up ' +
    'across several update_artifact calls.'
  );
}
const ARTIFACT_PARSE_ERROR_MESSAGE = 'Artifact update skipped (parse error).';

/**
 * Chat turn — orchestrates the MCP tool loop server-side. Intermediate tool
 * turns are persisted to the session as they execute so the UI can observe
 * them live via its Firestore subscription. Parity migration of the existing
 * route: no audit emission, no streaming.
 */
export async function chatCoworkSession(
  input: ChatCoworkSessionInput,
  scope: CallerScope,
): Promise<ChatCoworkSessionOutput> {
  const ctx = await loadChatContext(input.sessionId, scope);
  const mcp = await connectMcp(ctx.session, ctx.namespace, ctx.secrets);
  try {
    await addTurn(scope, input.sessionId, humanTurn(input.message));
    const reloaded = await loadOr404(
      scope.coworkSessions.getById(input.sessionId),
      'Session disappeared after saving human turn',
    );
    const result = await runToolLoop({ scope, ctx, reloaded, mcp });
    const agentTurnId = await addTurn(
      scope,
      input.sessionId,
      agentTurn(result.agentText, result.artifact ?? null),
    );
    const finalSession = await loadOr404(
      scope.coworkSessions.getById(input.sessionId),
      'Session disappeared after saving agent turn',
    );
    return {
      turnId: agentTurnId,
      ...result,
      session: finalSession,
      turns: finalSession.turns,
    };
  } finally {
    if (mcp !== null) await mcp.manager.disconnect().catch(() => {});
  }
}

interface ChatContext {
  readonly session: CoworkSession;
  readonly openRouterKey: string;
  readonly secrets: Record<string, string>;
  readonly stepContext: Record<string, unknown> | undefined;
  readonly model: string;
  readonly namespace: string;
  readonly modelSettings: ModelSettings;
}

async function loadChatContext(
  sessionId: string,
  scope: CallerScope,
): Promise<ChatContext> {
  const session = await loadOr404(
    scope.coworkSessions.getById(sessionId),
    `Cowork session '${sessionId}' not found`,
  );

  if (session.status !== 'active') {
    throw new PreconditionFailedError(
      `Cannot message a ${session.status} session`,
      { sessionId, status: session.status },
    );
  }

  const instance = await loadOr404(
    scope.runs.getById(session.processInstanceId),
    `Process instance '${session.processInstanceId}' not found`,
  );

  const namespace = instance.namespace;
  const workflowName = instance.definitionName;
  if (typeof namespace !== 'string' || namespace.length === 0 || !workflowName) {
    throw new HandlerError('validation', 'Cannot resolve workspace for this session');
  }

  const secrets = await scope.workspaceSecrets.getRuntimeSecrets(namespace, workflowName);
  const openRouterKey = secrets['OPENROUTER_API_KEY'];
  if (!openRouterKey) {
    throw new HandlerError('validation', OPENROUTER_KEY_MISSING_MESSAGE);
  }

  const modelSettings = await loadModelSettings(scope.workspaces, { namespace, userId: callerUserId(scope.caller) });
  return {
    session,
    openRouterKey,
    secrets,
    stepContext: instance.variables as Record<string, unknown> | undefined,
    model: session.model ?? (await resolveDefaultModel(scope.models, modelSettings)),
    namespace,
    modelSettings,
  };
}

interface McpHandle {
  readonly manager: McpClientManager;
  readonly tools: McpToolDefinition[];
}

async function connectMcp(
  session: CoworkSession,
  namespace: string,
  workflowSecrets?: Record<string, string>,
): Promise<McpHandle | null> {
  if (!session.mcpServers || session.mcpServers.length === 0) return null;
  const serversWithNamespace = session.mcpServers.map((s) => ({
    ...s,
    env: { ...s.env, MEDIFORCE_NAMESPACE: namespace },
  }));
  const manager = new McpClientManager(serversWithNamespace, {
    workflowSecrets,
  });
  try {
    const tools = await manager.connect();
    return { manager, tools };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[cowork-chat] MCP connection failed (continuing without MCP tools): ${message}`);
    await manager.disconnect().catch(() => {});
    return null;
  }
}

function humanTurn(content: string): ConversationTurn {
  return {
    id: crypto.randomUUID(),
    role: 'human',
    content,
    timestamp: new Date().toISOString(),
    artifactDelta: null,
  };
}

function agentTurn(
  content: string,
  artifactDelta: Record<string, unknown> | null,
): ConversationTurn {
  return {
    id: crypto.randomUUID(),
    role: 'agent',
    content,
    timestamp: new Date().toISOString(),
    artifactDelta,
  };
}

function toolRunningTurn(
  toolName: string,
  serverName: string,
  toolArgs: Record<string, unknown>,
  toolCallId?: string,
): ConversationTurn {
  return {
    id: crypto.randomUUID(),
    role: 'tool',
    content: '',
    timestamp: new Date().toISOString(),
    artifactDelta: null,
    toolName,
    toolArgs,
    toolStatus: 'running',
    serverName,
    ...(toolCallId !== undefined ? { toolCallId } : {}),
  };
}

async function addTurn(
  scope: CallerScope,
  sessionId: string,
  turn: ConversationTurn,
): Promise<string> {
  await scope.coworkSessions.addTurn(sessionId, turn);
  return turn.id;
}

interface ToolLoopArgs {
  readonly scope: CallerScope;
  readonly ctx: ChatContext;
  readonly reloaded: CoworkSession;
  readonly mcp: McpHandle | null;
}

interface ToolLoopResult {
  agentText: string;
  artifact: Record<string, unknown> | undefined;
  toolCalls: ChatCoworkToolCall[];
}

async function runToolLoop(args: ToolLoopArgs): Promise<ToolLoopResult> {
  const { scope, ctx, reloaded, mcp } = args;
  const messages = buildMessages(reloaded, ctx.stepContext);
  if (mcp !== null && mcp.tools.length > 0 && ctx.session.mcpServers) {
    const serverNames = ctx.session.mcpServers.map((s) => s.name);
    messages[0].content += buildMcpSystemPromptSection(serverNames);
  }

  const tools = buildToolsArray(mcp?.tools ?? []);
  if (COWORK_DEBUG) console.log(`[cowork-chat] Tools sent to LLM: ${tools.map(t => t.function.name).join(', ')} (${tools.length} total)`);
  const toolCallSummaries: ChatCoworkToolCall[] = [];
  let artifact: Record<string, unknown> | undefined;
  let agentText = '';
  const maxTokens = await resolveOutputTokens(scope.models, ctx.modelSettings, {
    model: ctx.model,
    defaultTokens: CHAT_MAX_TOKENS,
  });

  for (let iteration = 0; iteration < MAX_TOOL_LOOP_ITERATIONS; iteration++) {
    const response = await callOpenRouter({
      model: ctx.model,
      messages,
      tools,
      apiKey: ctx.openRouterKey,
      maxTokens,
      reasoningEffort: ctx.modelSettings.reasoningEffort,
    });
    agentText = response.content;
    if (COWORK_DEBUG) console.log(`[cowork-chat] LLM response: text=${agentText.length}chars toolCalls=[${response.toolCalls.map(tc => tc.function.name).join(', ')}]`);

    const artifactCalls = response.toolCalls.filter(
      (tc) => tc.function.name === 'update_artifact',
    );
    const presentationCalls = response.toolCalls.filter(
      (tc) => tc.function.name === 'update_presentation',
    );
    const mcpCalls = response.toolCalls.filter(
      (tc) => tc.function.name !== 'update_artifact' && tc.function.name !== 'update_presentation',
    );

    for (const call of artifactCalls) {
      const turn = toolRunningTurn('update_artifact', '_builtin', {}, call.id);
      await addTurn(scope, ctx.session.id, turn);

      const parsed = applyArtifactUpdate(call);
      if (parsed !== null) {
        artifact = parsed;
        await scope.coworkSessions.updateArtifact(ctx.session.id, parsed);

        let resultMsg = 'Artifact updated.';
        if (ctx.session.outputSchema) {
          const error = validateOutputSchema(
            parsed,
            ctx.session.outputSchema as OutputSchemaShape,
          );
          const validationResult = error === null
            ? { valid: true, errors: [] as string[] }
            : { valid: false, errors: [error] };
          await scope.coworkSessions.updateValidationResult(ctx.session.id, validationResult);
          resultMsg = error === null
            ? 'Artifact updated and validated.'
            : `Artifact updated. Validation: ${error}`;
        }
        await scope.coworkSessions.updateTurn(ctx.session.id, turn.id, {
          toolResult: resultMsg,
          toolStatus: 'success',
        });
      } else {
        const toolResult = response.finishReason === 'length'
          ? artifactTruncatedMessage(maxTokens)
          : ARTIFACT_PARSE_ERROR_MESSAGE;
        await scope.coworkSessions.updateTurn(ctx.session.id, turn.id, {
          toolResult,
          toolStatus: 'error',
        });
      }
    }

    for (const call of presentationCalls) {
      const turn = toolRunningTurn('update_presentation', '_builtin', {}, call.id);
      await addTurn(scope, ctx.session.id, turn);

      const html = applyPresentationUpdate(call);
      if (html !== null) {
        await scope.coworkSessions.updatePresentation(ctx.session.id, html);
        await scope.coworkSessions.updateTurn(ctx.session.id, turn.id, {
          toolResult: 'Presentation updated.',
          toolStatus: 'success',
        });
      } else {
        await scope.coworkSessions.updateTurn(ctx.session.id, turn.id, {
          toolResult: 'Presentation update skipped (parse error).',
          toolStatus: 'error',
        });
      }
    }

    // No tool calls at all → LLM is done, break.
    if (response.toolCalls.length === 0) break;

    // Built-in tools (artifact, presentation) are handled above and don't
    // produce tool_result messages. If the LLM called ONLY built-in tools,
    // we still need to feed back tool results so it can continue. Push
    // synthetic "ok" results for built-in calls.
    messages.push(assistantMessage(agentText, response.toolCalls));

    for (const call of artifactCalls) {
      let validationMsg: string;
      if (artifact) {
        validationMsg = ctx.session.outputSchema
          ? 'Artifact updated and validated.'
          : 'Artifact updated.';
      } else if (response.finishReason === 'length') {
        validationMsg = artifactTruncatedMessage(maxTokens);
      } else {
        validationMsg = ARTIFACT_PARSE_ERROR_MESSAGE;
      }
      messages.push({ role: 'tool', content: validationMsg, tool_call_id: call.id });
    }
    for (const call of presentationCalls) {
      messages.push({ role: 'tool', content: 'Presentation updated.', tool_call_id: call.id });
    }

    if (mcpCalls.length > 0) {
      if (mcp === null) break;
      for (const call of mcpCalls) {
        const summary = await executeMcpTool(scope, ctx.session.id, mcp, call, messages);
        toolCallSummaries.push(summary);
      }
    }
  }

  return { agentText, artifact, toolCalls: toolCallSummaries };
}

function assistantMessage(
  content: string,
  toolCalls: OpenRouterToolCall[],
): ChatMessage {
  return {
    role: 'assistant',
    content,
    tool_calls: toolCalls.map((tc) => ({
      id: tc.id,
      type: 'function' as const,
      function: { name: tc.function.name, arguments: tc.function.arguments },
    })),
  };
}

async function executeMcpTool(
  scope: CallerScope,
  sessionId: string,
  mcp: McpHandle,
  call: OpenRouterToolCall,
  messages: ChatMessage[],
): Promise<ChatCoworkToolCall> {
  const toolName = call.function.name;
  const sep = toolName.indexOf('__');
  const serverName = sep > 0 ? toolName.slice(0, sep) : 'unknown';
  const toolArgs = parseToolArgs(call.function.arguments);

  const turn = toolRunningTurn(toolName, serverName, toolArgs, call.id);
  await scope.coworkSessions.addTurn(sessionId, turn);

  const result = await mcp.manager.callTool(toolName, toolArgs);
  const status = result.isError ? 'error' : 'success';

  await scope.coworkSessions.updateTurn(sessionId, turn.id, {
    toolResult: result.content,
    toolStatus: status,
  });

  messages.push({
    role: 'tool',
    content: result.content,
    tool_call_id: call.id,
  });

  return { name: toolName, serverName, status };
}

function parseToolArgs(raw: string): Record<string, unknown> {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

// Malformed `update_artifact` payloads are skipped (parity with the
// pre-migration route — `null` here means "ignore, keep going").
function applyArtifactUpdate(
  call: OpenRouterToolCall,
): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(call.function.arguments) as Record<string, unknown>;
    if (parsed === null || typeof parsed !== 'object') return null;
    // Wrapped form { artifact: {...} }: once the wrapper key is present, the
    // inner value IS the artifact. A null/non-object inner is a malformed
    // wrapper, not a cue to fall through and persist the wrapper `{ artifact:
    // null }` itself as the artifact — return null so it's skipped.
    if ('artifact' in parsed) {
      const inner = parsed['artifact'];
      return inner !== null && typeof inner === 'object'
        ? (inner as Record<string, unknown>)
        : null;
    }
    // No wrapper key — models that pass the artifact directly. Treat a
    // non-empty top-level object as the artifact.
    if (Object.keys(parsed).length > 0) return parsed;
    return null;
  } catch {
    return null;
  }
}

function applyPresentationUpdate(
  call: OpenRouterToolCall,
): string | null {
  try {
    const parsed = JSON.parse(call.function.arguments) as { html: string };
    return typeof parsed.html === 'string' ? parsed.html : null;
  } catch {
    return null;
  }
}
