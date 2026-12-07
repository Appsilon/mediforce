// Interfaces
export type {
  AutonomyLevel,
  LlmMessage,
  LlmResponse,
  LlmClient,
  LlmAnswerSchema,
  AgentContext,
  WorkflowAgentContext,
  AgentOutputGate,
  AgentOutputGateVerdict,
  ResolvedOAuthBinding,
  McpTapeContext,
  EmitPayload,
  EmitFn,
  StepExecutorPlugin,
  ReviewPlugin,
  ReviewPluginContext,
  ReviewPluginResult,
  ReviewVerdict,
} from './interfaces/index';

// Plugins
export { BaseContainerAgentPlugin, isLocalExecutionAllowed, OAuthTokenUnavailableError } from './plugins/base-container-agent-plugin';
export { validateOutputSchema } from './runner/output-schema';
export type { AgentCommandSpec, SpawnCliOptions, SpawnDockerResult } from './plugins/base-container-agent-plugin';
export { ClaudeCodeAgentPlugin } from './plugins/claude-code-agent-plugin';
export { MockAgentPlugin } from './plugins/mock-agent-plugin';
export { ensureStepImageBuilt } from './plugins/dry-run-image';
export { OpenCodeAgentPlugin } from './plugins/opencode-agent-plugin';
export { ScriptContainerPlugin } from './plugins/script-container-plugin';
export { runCodeCheck, type CodeCheckRequest, type CodeCheckOutcome } from './plugins/code-check';
export { DatabricksJobPlugin } from './plugins/databricks/databricks-job-plugin';
export type { DatabricksJobPluginInit } from './plugins/databricks/databricks-job-plugin';
export { DatabricksSqlPlugin } from './plugins/databricks/databricks-sql-plugin';
export type { DatabricksSqlPluginInit } from './plugins/databricks/databricks-sql-plugin';
export { DatabricksClient } from './plugins/databricks/databricks-client';
export type { DatabricksClientInit, DatabricksRunStatus, DatabricksStatementStatus } from './plugins/databricks/databricks-client';
export type { DockerSpawnStrategy, DockerSpawnRequest, DockerSpawnResult } from './plugins/docker-spawn-strategy';
export { deriveBuildTag, resolveBuildSource, resolveCarriedBuild, resolveStepImage, type StepImageDefinition } from './plugins/container-plugin';
export type { BuildSource } from './plugins/container-plugin';

// Runner
export type { AgentEventLog } from './runner/agent-event-log';
export { PluginRegistry, PluginNotFoundError } from './runner/plugin-registry';
export { registerBuiltInPlugins, type BuiltInPluginOptions } from './runner/built-in-plugins';
export { OpenRouterLlmClient, withMaxTokens, DEFAULT_LLM_MAX_OUTPUT_TOKENS } from './runner/llm-client';
export {
  LlmJudgeReviewPlugin,
  judgeOutputAgreement,
  llmJudgeMessages,
  outputAgreementMessages,
  type LlmJudgeConfig,
  type LlmJudgeResult,
  type OutputAgreement,
  type OutputAgreementConfig,
} from './runner/llm-judge';
export { PluginRunner } from './runner/plugin-runner';
export type { PluginRunResult } from './runner/plugin-runner';
export { AgentRunner } from './runner/agent-runner';
export type { AgentRunResult } from './runner/agent-runner';
export { FallbackHandler } from './runner/fallback-handler';
export { ScriptStepExecutor } from './runner/script-step-executor';
export { AgentStepExecutor } from './runner/agent-step-executor';
export type {
  StepExecutor,
  StepExecutionResult,
  StepExecutionStatus,
  StepExecutorServices,
  StepExecutorMeta,
} from './runner/step-executor';

// Env validation
export { validateWorkflowEnv, validateWorkflowModels, validateRetiredModels, validatePluginRequiredEnv } from './plugins/resolve-env';
export type { MissingEnvVar, MissingPluginEnv, UnknownModel, RetiredModelRef } from './plugins/resolve-env';

// MCP resolution helpers
export { resolveMcpForStep, AgentDefinitionNotFoundError } from './mcp/resolve-mcp-for-step';
export type { ResolveMcpForStepDeps } from './mcp/resolve-mcp-for-step';
export { resolveSkillsForStep, RetiredFileSkillError, SkillNotFoundError } from './skills/resolve-skills-for-step';
export type { ResolveSkillsForStepDeps } from './skills/resolve-skills-for-step';
export { flattenResolvedMcpToLegacy } from './mcp/flatten-resolved-mcp';

// OAuth (Step 5)
export {
  signState,
  verifyState,
  generateNonce,
  generatePkcePair,
  type OAuthStatePayload,
  type PkcePair,
} from './oauth/state-hmac';
export {
  REFRESH_MARGIN_MS,
  RefreshTokenRejectedError,
  RefreshTokenUnavailableError,
  renderOAuthHeader,
  resolveOAuthToken,
  type ResolvedToken,
  type ResolveTokenOptions,
} from './oauth/resolve-oauth-token';
export {
  discoverMcpAuthServer,
  deriveProviderSlug,
  extractResourceMetadataUrl,
  McpDiscoveryError,
  type DiscoveredAuthServer,
  type ProtectedResourceMetadata,
  type AuthServerMetadata,
} from './oauth/mcp-oauth-discovery';
export {
  registerOAuthClient,
  pickAuthMethod,
  DcrError,
  type DcrRequest,
  type DcrResponse,
} from './oauth/dcr-client';

// Workspace
export { WorkspaceManager, SecretDetectedError } from './workspace/workspace-manager';
export type {
  WorkflowIdentity,
  WorkspaceManagerInit,
  BareRepoHandle,
  RunWorkspaceHandle,
  RunWorktree,
  CommitStepOptions,
  CommitStepResult,
} from './workspace/workspace-manager';
export { WorkspaceReader, isBinary, listCommitFiles, readCommitFile, readStepFiles } from './workspace/workspace-reader';
export type { CommitFileEntry, OutputFileEntry, StepFile, WorkspaceReaderInit } from './workspace/workspace-reader';
export { OUTPUT_FILES_REPO_ROOT } from './workspace/output-files';

// Testing utilities
export {
  InMemoryAgentEventLog,
  NoopLlmClient,
} from './testing/index';
export { cloneRepoAtCommit } from './plugins/git-clone';
