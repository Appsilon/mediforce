// Workflow-native agent step orchestrator.
// Builds the execution context (plugin, MCP, OAuth, secrets, identity) from the
// WorkflowStep, then dispatches to the right StepExecutor strategy:
// AgentStepExecutor (autonomy, review, escalation) or ScriptStepExecutor (direct).

import { randomUUID } from 'node:crypto';
import { getPlatformServices } from './platform-services';
import {
  resolveMcpForStep,
  resolveSkillsForStep,
  resolveOAuthToken,
  OAuthTokenUnavailableError,
  PluginNotFoundError,
  MockAgentPlugin,
  ensureStepImageBuilt,
  withMaxTokens,
  DEFAULT_LLM_MAX_OUTPUT_TOKENS,
  type McpTapeContext,
  type ResolveSkillsForStepDeps,
  type StepExecutorPlugin,
  type ResolvedOAuthBinding,
  type WorkflowAgentContext,
  type StepExecutorServices,
} from '@mediforce/agent-runtime';
import {
  applyAgentModel,
  applyAgentOutputSchema,
  evaluationOwnerOf,
  evaluationSubjectOf,
  inlineMcpServerNames,
  mcpEvalRestrictions,
  mergeMcpTapes,
  MCP_REPLAY_RECORDINGS,
  resolveStepParams,
  UnresolvedStepParamError,
  withAgentVariant,
  type AgentDefinitionRepository,
  type AgentOAuthTokenRepository,
  type EvaluationRepository,
  type OAuthProviderRepository,
  type ResolvedMcpConfig,
  type ResolvedStepParams,
  type ToolCatalogRepository,
  type WorkflowDefinition,
  type WorkflowStep,
} from '@mediforce/platform-core';
import { buildProductionOutputGate } from './production-output-gate';
import { changedFingerprintComponents, computeStepFingerprint, loadModelSettings, resolveOutputTokens } from '@mediforce/platform-api/services';
import { getWorkflowSecretsForRuntime } from '../app/actions/workflow-secrets';
import { getNamespaceSecretsForRuntime } from '../app/actions/namespace-secrets';
import { resolveAgentDefaults } from './resolve-agent-defaults';

export interface WorkflowAgentStepResult {
  instanceId: string;
  status: string;
  currentStepId: string | null;
  agentRunStatus: string;
}

/**
 * Execute a single agent/script step for a WorkflowDefinition instance.
 *
 * All configuration (executor, plugin, autonomyLevel, params, env) comes from
 * the WorkflowStep embedded in the WorkflowDefinition — no ProcessConfig needed.
 */
export async function executeAgentStep(
  instanceId: string,
  stepId: string,
  workflowStep: WorkflowStep,
  appContext: Record<string, unknown>,
  triggeredBy: string,
  options: { stepExecutionId?: string; reapTimedOut?: boolean; budgetUserId?: string | null } = {},
): Promise<WorkflowAgentStepResult> {
  const { stepExecutionId } = options;
  // Reap mode (ADR-0010): the prior driver died with this step stranded past
  // its timeout. We route the existing execution through the timeout fallback
  // without launching the plugin, so the plugin/MCP/OAuth resolution below is
  // skipped entirely.
  const reapTimedOut = options.reapTimedOut === true;
  const {
    engine,
    agentRunner,
    scriptStepExecutor,
    agentStepExecutor,
    pluginRegistry,
    instanceRepo,
    processRepo,
    auditRepo,
    humanTaskRepo,
    llmClient,
    namespaceRepo,
    agentDefinitionRepo,
    toolCatalogRepo,
    oauthProviderRepo,
    agentOAuthTokenRepo,
    modelRegistryRepo,
    evaluationRepo,
    skillRepo,
    resourceShareRepo,
    userDirectory,
  } = getPlatformServices();
  // The runtime reads every Skill; which ones an agent may reach is
  // resolveSkillsForStep's rule (ADR-0025 decision 3).
  const runtimeSkillRepo: ResolveSkillsForStepDeps['skillRepo'] = {
    getById: (namespace, id) => skillRepo.getById(namespace, id, { publicOnly: false }),
  };

  const instance = await instanceRepo.getById(instanceId);
  if (!instance) {
    throw new Error(`Instance not found: ${instanceId}`);
  }

  // Load the full WorkflowDefinition for WorkflowAgentContext
  // An eval trial may carry the Definition it runs: an Agent's single step (ADR-0029), or a Step's Variant (ADR-0024 D3).
  const workflowDefinition: WorkflowDefinition | null = instance.evalDefinition ?? await processRepo.getWorkflowDefinition(
    instance.namespace ?? '',
    instance.definitionName,
    Number(instance.definitionVersion),
  );
  if (!workflowDefinition) {
    throw new Error(
      `WorkflowDefinition not found: ${instance.definitionName} v${instance.definitionVersion}`,
    );
  }

  // Literal stepParams are defaults the step's input overrides; a `${…}` mapping
  // the author wrote out wins, so a step can hand its Agent a flat input. A reap
  // launches nothing, so it renders nothing.
  let stepParams: ResolvedStepParams = { defaults: workflowStep.stepParams ?? {}, mappings: {} };
  if (reapTimedOut === false) {
    try {
      stepParams = resolveStepParams(workflowStep.stepParams ?? {}, instance);
    } catch (err) {
      if (err instanceof UnresolvedStepParamError && stepExecutionId !== undefined) {
        await instanceRepo.updateStepExecution(instanceId, stepExecutionId, {
          status: 'failed',
          completedAt: new Date().toISOString(),
          error: err.message,
        });
      }
      throw err;
    }
  }

  // An eval trial runs the step its Eval Run froze — with its Variant, if it
  // has one — and its MCP servers under the run's policy (ADR-0023 D5, D6, ADR-0024 D3).
  const evalTrial = reapTimedOut || instance.evalRunId === undefined
    ? null
    : await evalTrialConfig(workflowDefinition, workflowStep, instanceId, instance.evalRunId, evaluationRepo, agentDefinitionRepo, toolCatalogRepo, runtimeSkillRepo, resourceShareRepo);

  // Resolve plugin: use workflowStep.plugin when set, fall back to stepId
  const pluginId = workflowStep.plugin ?? stepId;
  let plugin: StepExecutorPlugin;
  if (instance.dryRun) {
    // Dry run: mock every agent/script step so testing a workflow never runs a
    // real agent, spawns a container, or calls an external service — regardless
    // of the step's plugin (claude / opencode / script-container / databricks-job).
    //
    // The image is built for real first, when the step has one to build. It is
    // the one part of a container step a mock can say nothing about, and the
    // part that takes minutes and fails, so a dry run that skipped it would
    // report a workflow as fine that cannot start. A build failure fails the
    // step, which is the answer the person asked for by running this.
    await ensureStepImageBuilt(workflowStep, workflowDefinition);
    plugin = new MockAgentPlugin();
  } else {
    try {
      plugin = pluginRegistry.get(pluginId);
    } catch (err) {
      if (
        process.env.MOCK_AGENT !== 'true'
        || workflowStep.executor !== 'agent'
        || !(err instanceof PluginNotFoundError)
      ) {
        throw err;
      }
      console.warn(
        `[mock-agent] Plugin "${pluginId}" is not registered; using claude-code-agent mock runtime.`,
      );
      plugin = pluginRegistry.get('claude-code-agent');
    }
  }

  // Resolve autonomy level from step (script steps are always L4)
  const autonomyLevel = workflowStep.executor === 'script'
    ? 'L4'
    : (workflowStep.autonomyLevel ?? 'L2');

  const mergedInput: Record<string, unknown> = {
    ...stepParams.defaults,
    ...appContext,
    ...stepParams.mappings,
  };

  // Pre-fetch secrets for {{TEMPLATE}} resolution.
  // Namespace secrets provide org-wide defaults; workflow secrets override per-workflow.
  const [namespaceSecrets, perWorkflowSecrets] = await Promise.all([
    getNamespaceSecretsForRuntime(workflowDefinition.namespace),
    getWorkflowSecretsForRuntime(workflowDefinition.namespace, workflowDefinition.name),
  ]);
  const workflowSecrets = { ...namespaceSecrets, ...perWorkflowSecrets };

  // The version this run resolves the Agent's identity/model/MCP/Skills from
  // (ADR-0029 epic #1673): the step's own pin, kept as-is by a later Agent
  // edit. An eval trial tests the Agent (or a Variant of it) as it is
  // configured now, never a past pin — ADR-0024's "Agent as it is now" and
  // ADR-0029's "step keeps what it pinned" apply to different runs.
  const pinnedVersion = evalTrial === null ? workflowStep.agentVersion : undefined;

  // Pre-resolve MCP configuration from the agent definition + step restrictions
  // + tool catalog. undefined when step.agentId is unset. Namespace-scoped
  // catalog lookups use the workflow's namespace.
  const mcpStep = evalTrial?.mcpStep ?? workflowStep;
  const mcpTapes = evalTrial?.mcpTapes;
  const resolvedMcpConfig = reapTimedOut
    ? undefined
    : (await resolveMcpForStep(mcpStep, {
        agentDefinitionRepo,
        toolCatalogRepo,
        namespace: workflowDefinition.namespace,
      }, pinnedVersion)) ?? undefined;

  // Load and (lazily) refresh OAuth tokens for every HTTP binding that
  // requested OAuth auth. Done here, not in the runtime, so the runtime
  // stays decoupled from Firestore — queued-docker-spawn can serialize
  // the context over BullMQ once this is populated. Refresh failures
  // bubble up with actionable errors ("Reconnect via UI"). A replayed server
  // is never reached, so it needs no token.
  const oauthTokens = !reapTimedOut && workflowStep.agentId !== undefined && resolvedMcpConfig !== undefined
    ? await loadOAuthTokens({
        namespace: workflowDefinition.namespace,
        agentId: workflowStep.agentId,
        resolvedMcpConfig: mcpTapes === undefined ? resolvedMcpConfig : {
          ...resolvedMcpConfig,
          servers: Object.fromEntries(Object.entries(resolvedMcpConfig.servers).filter(([name]) => (name in mcpTapes.replay) === false)),
        },
        oauthProviderRepo,
        agentOAuthTokenRepo,
      })
    : undefined;

  // Resolve what the step inherits from its AgentDefinition: the identity
  // prompt (systemPrompt), the model and the output schema. Empty when the
  // step has no agentId.
  const agentDefaults = !reapTimedOut && workflowStep.agentId !== undefined
    ? await resolveAgentDefaults(workflowStep.agentId, evalTrial?.agents ?? agentDefinitionRepo, pinnedVersion)
    : {};
  const agentIdentityPrompt = agentDefaults.identityPrompt;

  // The version this run actually used: the pin resolved above; falls back
  // to the Agent's current version for a step saved before it had a pin, and
  // for an eval trial, which always runs the Agent as it is configured now.
  const agentVersion = !reapTimedOut && workflowStep.agentId !== undefined
    ? pinnedVersion ?? (await agentDefinitionRepo.listVersions(workflowStep.agentId))[0]?.version ?? null
    : null;

  // The Skills offered to the step: its agent's and the ones it adds, each
  // from the namespace its reference names (ADR-0025 §4, ADR-0027).
  // undefined when there are none to resolve; a reference to a Skill that is
  // gone fails the step.
  const agentSkills = reapTimedOut
    ? undefined
    : (await resolveSkillsForStep(workflowStep, { agentDefinitionRepo, skillRepo: runtimeSkillRepo, shareRepo: resourceShareRepo }, workflowDefinition, pinnedVersion)) ?? undefined;

  // Picking an agent picks its model and output schema unless the step deliberately overrides them.
  const resolvedStep = applyAgentOutputSchema(applyAgentModel(workflowStep, agentDefaults.model), agentDefaults.outputSchema);

  // The signed-in caller's own model settings, never `triggeredBy`'s: that comes
  // from the request body, and a member budget can raise the limit. Loaded once
  // for the step, not on every LLM call it makes.
  const modelSettings = await loadModelSettings(namespaceRepo, { namespace: instance.namespace, userId: options.budgetUserId ?? null });
  const workflowAgentContext: WorkflowAgentContext = {
    stepId,
    processInstanceId: instanceId,
    runNamespace: instance.namespace ?? '',
    definitionVersion: instance.definitionVersion,
    stepInput: mergedInput,
    autonomyLevel,
    workflowDefinition,
    step: resolvedStep,
    llm: withMaxTokens(llmClient, (model) => resolveOutputTokens(modelRegistryRepo, modelSettings, { model, defaultTokens: DEFAULT_LLM_MAX_OUTPUT_TOKENS })),
    workflowSecrets,
    namespaceSecretKeys: new Set(Object.keys(namespaceSecrets)),
    resolvedMcpConfig,
    ...(instance.previousRun !== undefined
      ? { previousRun: instance.previousRun }
      : {}),
    ...(instance.workspaceStartCommit !== undefined
      ? { workspaceStartCommit: instance.workspaceStartCommit }
      : {}),
    oauthTokens,
    agentIdentityPrompt,
    agentVersion,
    ...(agentSkills === undefined ? {} : { agentSkills }),
    ...(mcpTapes === undefined ? {} : { mcpTapes }),
    getPreviousStepOutputs: async () => {
      const executions = await instanceRepo.getStepExecutions(instanceId);
      const result: Record<string, unknown> = {};
      for (const exec of executions) {
        if (exec.output !== null) {
          result[exec.stepId] = exec.output;
        }
      }
      return result;
    },
  };

  // Production Evaluators (ADR-0023 D13) gate only a real agent run: never a dry run, never an eval trial.
  const gatesOnProductionEvaluators = workflowStep.executor === 'agent'
    && reapTimedOut === false
    && instance.dryRun !== true
    && instance.evalRunId === undefined;
  if (gatesOnProductionEvaluators) {
    const outputGate = await buildProductionOutputGate({
      namespace: workflowDefinition.namespace,
      workflowName: workflowDefinition.name,
      stepId,
    }, (error) => {
      console.error(`[execute-agent-step] production Evaluators lookup failed for ${instanceId}/${stepId}; running ungated:`, error);
    });
    if (outputGate !== undefined) workflowAgentContext.outputGate = outputGate;
  }

  const services: StepExecutorServices = {
    auditRepo,
    instanceRepo,
    engine,
    humanTaskRepo,
    modelRegistryRepo,
    userDirectory,
  };

  const meta = {
    instanceId,
    stepId,
    pluginId,
    triggeredBy,
    stepExecutionId,
    definitionVersion: instance.definitionVersion,
    reapTimedOut,
  };

  // Dispatch to the right executor based on step type
  const executor = workflowStep.executor === 'script'
    ? scriptStepExecutor
    : agentStepExecutor;

  const executionResult = await executor.execute(plugin, workflowAgentContext, services, meta);

  // Use the executor's authoritative instance state when available (avoids a
  // redundant getById — the executor already updated the instance and knows
  // its final state from engine responses). Fall back to a fresh read when
  // the executor didn't track the instance state (e.g. fallback/unknown paths).
  const instState = executionResult.instanceState;
  if (instState) {
    return {
      instanceId,
      status: instState.status,
      currentStepId: instState.currentStepId,
      agentRunStatus: executionResult.status,
    };
  }

  const currentInstance = await instanceRepo.getById(instanceId);
  return {
    instanceId,
    status: currentInstance?.status ?? executionResult.status,
    currentStepId: currentInstance?.currentStepId ?? null,
    agentRunStatus: executionResult.status,
  };
}

/**
 * An eval trial's step for MCP resolution (ADR-0023 D4–D6): every server of the
 * step's agent under the Eval Run's frozen policy, denied unless the author
 * declared it live or replayed, on top of the step's own restrictions. A live
 * server's answers are recorded for the trial's Eval Case; a replayed one is
 * answered from the newest recordings of that case, and runs live and records
 * when there is none, so the case's next trial replays it. Inline servers
 * bypass the agent's bindings, so no policy can deny them: the trial fails
 * closed rather than run them. So does a trial whose step no longer matches
 * the Fingerprint its run was prepared with — its agent's model, prompt or
 * tools edited since — as its Scores would describe a step no one froze. A
 * Step's Variant is already in the Definition its trial carries; an Agent's
 * (ADR-0024 D3) comes back as the `agents` to read its Agent through, which a
 * saved Workflow has no way to set.
 */
async function evalTrialConfig(
  definition: WorkflowDefinition,
  step: WorkflowStep,
  instanceId: string,
  evalRunId: string,
  evaluationRepo: EvaluationRepository,
  agentDefinitionRepo: Pick<AgentDefinitionRepository, 'getById'>,
  toolCatalogRepo: Pick<ToolCatalogRepository, 'getById'>,
  skillRepo: ResolveSkillsForStepDeps['skillRepo'],
  shareRepo: ResolveSkillsForStepDeps['shareRepo'],
): Promise<{ agents: Pick<AgentDefinitionRepository, 'getById'>; mcpStep: WorkflowStep; mcpTapes?: McpTapeContext }> {
  const inlineServers = inlineMcpServerNames(step);
  if (inlineServers.length > 0) {
    throw new Error(
      `Step '${step.id}' declares MCP servers inline (${inlineServers.join(', ')}); `
      + 'an eval trial cannot run them under its MCP eval policy',
    );
  }
  const [evalRun, trial] = await Promise.all([
    evaluationRepo.getEvalRun(evalRunId),
    evaluationRepo.getTrialByInstanceId(instanceId),
  ]);
  if (evalRun === null) throw new Error(`Eval Run '${evalRunId}' of this trial not found`);
  if (trial === null) throw new Error(`Eval Run '${evalRunId}' has no trial for run '${instanceId}'`);
  const evaluated = evaluationSubjectOf(evalRun);
  if (evaluated === null) throw new Error(`Eval Run '${evalRunId}' names neither a step nor an agent`);
  const agents = evaluated.kind === 'agent' && step.agentId !== undefined
    ? withAgentVariant(agentDefinitionRepo, step.agentId, evalRun.variant)
    : agentDefinitionRepo;
  if (evalRun.fingerprint !== null) {
    const current = await computeStepFingerprint(
      { agentDefinitions: agents, toolCatalog: toolCatalogRepo, skills: skillRepo, shares: shareRepo },
      definition,
      step,
    );
    const changed = changedFingerprintComponents(evalRun.fingerprint, current);
    if (changed.length > 0) {
      throw new Error(
        `Step '${step.id}' changed since Eval Run '${evalRunId}' was prepared (${changed.join(', ')}); `
        + 'prepare a new Eval Run to evaluate it as it is now',
      );
    }
  }
  if (step.agentId === undefined) return { agents, mcpStep: step };
  const agent = await agentDefinitionRepo.getById(step.agentId);
  const servers = Object.keys(agent?.mcpServers ?? {});
  const mcpStep = {
    ...step,
    mcpRestrictions: mcpEvalRestrictions(servers, evalRun.mcpPolicy, step.mcpRestrictions),
  };
  const record = servers.filter((server) => evalRun.mcpPolicy[server]?.mode === 'live');
  const replayed = servers.filter((server) => evalRun.mcpPolicy[server]?.mode === 'replay');
  if (record.length === 0 && replayed.length === 0) return { agents, mcpStep };

  const replay: McpTapeContext['replay'] = {};
  for (const server of replayed) {
    const recordings = await evaluationRepo.listMcpRecordings(evaluated, { caseId: trial.caseId, server, limit: MCP_REPLAY_RECORDINGS });
    if (recordings.length === 0) record.push(server);
    else replay[server] = mergeMcpTapes(recordings.map((recording) => recording.tape));
  }
  return {
    agents,
    mcpStep,
    mcpTapes: {
      replay,
      record,
      onRecorded: (server, tape) => evaluationRepo.appendMcpRecording({
        ...evaluationOwnerOf(evaluated),
        id: randomUUID(),
        caseId: trial.caseId,
        server,
        tape,
        evalRunId,
        trialId: trial.id,
        recordedAt: new Date().toISOString(),
      }),
    },
  };
}

interface LoadOAuthTokensDeps {
  namespace: string;
  agentId: string;
  resolvedMcpConfig: ResolvedMcpConfig;
  oauthProviderRepo: OAuthProviderRepository;
  agentOAuthTokenRepo: AgentOAuthTokenRepository;
}

/** Load and lazy-refresh OAuth tokens for every HTTP binding in the
 *  resolved MCP config whose auth is `type: 'oauth'`. Each token is
 *  refreshed in place (Firestore write) when near expiry before its
 *  accessToken flows into the runtime context. Callers forward refresh
 *  errors up — the workflow then fails with an actionable "Reconnect"
 *  message surfaced in the UI. Returns undefined when no OAuth bindings
 *  are present (so the context field stays absent, not an empty object). */
async function loadOAuthTokens(
  deps: LoadOAuthTokensDeps,
): Promise<Record<string, ResolvedOAuthBinding> | undefined> {
  const { namespace, agentId, resolvedMcpConfig, oauthProviderRepo, agentOAuthTokenRepo } = deps;
  const result: Record<string, ResolvedOAuthBinding> = {};

  for (const [serverName, server] of Object.entries(resolvedMcpConfig.servers)) {
    if (server.type !== 'http' || server.auth?.type !== 'oauth') continue;
    const auth = server.auth;

    const providerId = auth.provider;
    const [token, provider] = await Promise.all([
      agentOAuthTokenRepo.get(namespace, agentId, serverName),
      oauthProviderRepo.get(namespace, providerId),
    ]);

    if (token === null) {
      throw new OAuthTokenUnavailableError(serverName, providerId);
    }
    if (provider === null) {
      throw new Error(
        `OAuth provider "${providerId}" (referenced by MCP server "${serverName}") not found in ` +
        `namespace "${namespace}". Recreate the provider in the admin OAuth Providers page, ` +
        `or switch the binding to a different provider.`,
      );
    }

    const { token: fresh, wasRefreshed } = await resolveOAuthToken({ token, provider });
    if (wasRefreshed) {
      await agentOAuthTokenRepo.put(namespace, agentId, serverName, fresh);
    }

    result[serverName] = {
      accessToken: fresh.accessToken,
      headerName: auth.headerName,
      headerValueTemplate: auth.headerValueTemplate,
    };
  }

  return Object.keys(result).length > 0 ? result : undefined;
}
