import type {
  AgentEvent,
  AgentOutputEnvelope,
  AgentTrajectoryEntry,
  McpTape,
  ProcessConfig,
  PluginCapabilityMetadata,
  ResolvedMcpConfig,
  Skill,
  WorkflowDefinition,
  WorkflowStep,
} from '@mediforce/platform-core';

export type AutonomyLevel = 'L0' | 'L1' | 'L2' | 'L3' | 'L4';

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmResponse {
  content: string;
  model: string;
  /** `completionTokens` includes `reasoningTokens`, which is absent when the client or provider does not report it. */
  usage: { promptTokens: number; completionTokens: number; reasoningTokens?: number };
  /** Why the model stopped, as the provider says it; `'length'` means the answer was cut off at the output-token limit. */
  stopReason?: string | null;
}

export interface LlmCallOptions {
  /** Defaults to 0.7; a call that must not paraphrase, such as reshaping an output, asks for 0. */
  temperature?: number;
  /**
   * The JSON object the answer must be. A client on a model that can
   * constrain its decoding to it does, so the answer cannot come back as prose
   * or broken JSON; any other asks as the messages do and returns the text.
   */
  answerSchema?: LlmAnswerSchema;
  /** Max output tokens for this call; the client's default when absent. */
  maxTokens?: number;
}

export interface LlmAnswerSchema {
  name: string;
  /** JSON Schema of the answer object. */
  schema: Record<string, unknown>;
}

export interface LlmClient {
  complete(messages: LlmMessage[], model: string, options?: LlmCallOptions): Promise<LlmResponse>;
}

/**
 * @deprecated Use WorkflowAgentContext instead. AgentContext relies on the legacy
 * ProcessConfig / StepConfig model which is being replaced by WorkflowDefinition / WorkflowStep.
 */
export interface AgentContext {
  stepId: string;
  processInstanceId: string;
  definitionVersion: string;
  stepInput: Record<string, unknown>;
  autonomyLevel: AutonomyLevel;
  config: ProcessConfig;
  llm: LlmClient;
  getPreviousStepOutputs: () => Promise<Record<string, unknown>>;
}

/** OAuth token context passed into a workflow agent run, keyed by the MCP
 *  server name on the agent's binding map. Carries the already-loaded
 *  access token plus the binding's header injection settings so the
 *  runtime writer can synthesize a single header without reaching back
 *  into Firestore. Producing this map is the caller's job (platform-ui's
 *  `execute-agent-step`): load the token, refresh if close to expiry,
 *  persist the refresh, then hand the resolved bundle to the context.
 *  Keeping the runtime decoupled from repos is what lets queued-docker
 *  spawn serialize the context through BullMQ without a Firestore trip. */
export interface ResolvedOAuthBinding {
  /** Fresh OAuth access token, ready to render into the header value. */
  accessToken: string;
  /** Name of the HTTP header to emit (e.g. "Authorization"). */
  headerName: string;
  /** Template for the header value; `{token}` is replaced with
   *  `accessToken` via `renderOAuthHeader`. (e.g. "Bearer {token}"). */
  headerValueTemplate: string;
}

/**
 * MCP record/replay of an eval trial (ADR-0023 D6). A server named in
 * `replay` is answered from its tape instead of started; one named in `record`
 * runs live behind a proxy that records what it answers.
 */
export interface McpTapeContext {
  replay: Record<string, McpTape>;
  record: readonly string[];
  /** Receives each recorded server's tape once the agent has exited. */
  onRecorded(server: string, tape: McpTape): Promise<void>;
}

/**
 * Agent execution context built from the unified WorkflowDefinition model.
 * Replaces AgentContext — plugins read agent config from step.agent,
 * env from step.env merged with workflowDefinition.env.
 */
export interface WorkflowAgentContext {
  stepId: string;
  processInstanceId: string;
  /** Namespace the run operates in — the org that owns this process instance.
   *  Steps acting on the platform on the run's behalf (e.g. a script that
   *  registers a generated artifact) must target this namespace, not the WD's
   *  home namespace. Injected into script steps as `MEDIFORCE_RUN_NAMESPACE`. */
  runNamespace: string;
  definitionVersion: string;
  stepInput: Record<string, unknown>;
  autonomyLevel: AutonomyLevel;
  workflowDefinition: WorkflowDefinition;
  step: WorkflowStep;
  llm: LlmClient;
  getPreviousStepOutputs: () => Promise<Record<string, unknown>>;
  /** Pre-fetched workflow secrets for {{TEMPLATE}} resolution */
  workflowSecrets?: Record<string, string>;
  /** Keys that came from namespace-level secrets (vs workflow-level).
   *  Used by env resolution to tag source for audit visibility. */
  namespaceSecretKeys?: ReadonlySet<string>;
  /** Pre-resolved MCP configuration for this step. Produced by
   *  resolveMcpForStep at handoff time: AgentDefinition + step
   *  restrictions + tool catalog collapsed into a flat map of server
   *  name → launch spec. undefined when step.agentId is unset. */
  resolvedMcpConfig?: ResolvedMcpConfig;
  /**
   * Snapshot of outputs carried over from the last successfully completed run
   * of the same workflow name, per the WD's `inputForNextRun` declarations.
   * `{}` when carry-over is declared but no predecessor qualified (first run,
   * or all previous failed). Undefined when the WD declares no carry-over.
   */
  previousRun?: Record<string, unknown>;
  /** Commit the run branch starts from instead of the default branch (an eval trial's workspace seed). */
  workspaceStartCommit?: string;
  /** Pre-loaded OAuth tokens keyed by MCP server name. Populated by
   *  platform-ui's executeAgentStep for every HTTP binding whose auth
   *  config is `{ type: 'oauth', ... }`. Consumed by writeMcpConfig to
   *  synthesize the Authorization header at spawn time. */
  oauthTokens?: Record<string, ResolvedOAuthBinding>;
  /** The systemPrompt of the AgentDefinition referenced by step.agentId.
   *  Populated by platform-ui's executeAgentStep. Injected into
   *  buildPrompt() after the workflow preamble. Skills are resolved
   *  separately, into agentSkills. */
  agentIdentityPrompt?: string;
  /** The Skills the step offers: its agent's (ADR-0025) and its own
   *  `agent.skills` (ADR-0027), resolved by resolveSkillsForStep in
   *  platform-ui's executeAgentStep. Offered to Claude Code through the plugin
   *  folder, never pasted into the prompt. undefined when the step has neither
   *  an agentId nor skills of its own. */
  agentSkills?: Skill[];
  /** Where a plugin records its Agent Trajectory (ADR-0023 D8). Set by
   *  AgentRunner, keyed to its Agent Run; absent for script steps and in tests. */
  trajectory?: { record(entries: readonly AgentTrajectoryEntry[]): void };
  /** Checks a result that passed `step.agent.outputSchema`, before autonomy
   *  applies — production Evaluators (ADR-0023 D13). Set by platform-ui's
   *  executeAgentStep only for a production run of a step that has them. */
  outputGate?: AgentOutputGate;
  /** Reshapes a result that breaks `step.agent.outputSchema` before the plugin
   *  commits it, so the run branch holds the result later steps get
   *  (ADR-0030). Returns the result to commit and emit — the original when it
   *  conforms or cannot be reshaped. Set by AgentRunner when the step has an
   *  outputSchema. */
  conformResult?: (result: Record<string, unknown>) => Promise<Record<string, unknown>>;
  /** Set by platform-ui's executeAgentStep for an eval trial only. */
  mcpTapes?: McpTapeContext;
  /** The Agent's version this run pins (ADR-0029), read from its newest
   *  recorded AgentVersion at step start. Null when the Agent has none yet;
   *  undefined when the step names no Agent. Set by platform-ui's
   *  executeAgentStep. */
  agentVersion?: number | null;
}

/** What an output gate made of a result. */
export interface AgentOutputGateVerdict {
  /** Why the result is escalated to a person; null when it passes. */
  failure: string | null;
  /** Checks that could not run — recorded, never a failure. */
  errors: string[];
}

export type AgentOutputGate = (input: {
  agentRunId: string;
  context: WorkflowAgentContext;
  envelope: AgentOutputEnvelope;
}) => Promise<AgentOutputGateVerdict>;

// EmitFn: platform assigns id and sequence — plugin provides type, payload, timestamp
export type EmitPayload = Omit<AgentEvent, 'id' | 'sequence' | 'processInstanceId' | 'stepId'>;
export type EmitFn = (event: EmitPayload) => Promise<void>;

/** `metadata.name` of the mock agent plugin. The runner keys off it to tell a
 *  mocked attempt (Dry Run / `MOCK_AGENT`) from a real one: a mocked result
 *  that breaks `agent.outputSchema` escalates as-is, never reshaped by an LLM
 *  call a mock run must not pay for. */
export const MOCK_AGENT_PLUGIN_NAME = 'mock-agent';

export interface StepExecutorPlugin {
  metadata?: PluginCapabilityMetadata;
  initialize(context: AgentContext | WorkflowAgentContext): Promise<void>;
  run(emit: EmitFn): Promise<void>;
}
