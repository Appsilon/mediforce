import type { EvaluationSubject, HumanTaskStatus } from '@mediforce/platform-core';

/** The key prefix of one Evaluation subject's cache: a Step's or an Agent's. */
function evaluationSubjectKey(subject: EvaluationSubject) {
  return subject.kind === 'agent'
    ? ['evaluation', subject.namespace, 'agent', subject.agentId] as const
    : ['evaluation', subject.namespace, 'step', subject.workflowName, subject.stepId] as const;
}

/**
 * Cache key factories per ADR-0006 §2.
 *
 * Convention: `[domain, scopeKey?, ...filters]` — string-prefix-first arrays
 * so `qc.invalidateQueries({ queryKey: queryKeys.tasks.all() })` catches
 * every variant under the prefix. Plain values for top-level filters; object
 * literal at the tail when the filter set has multiple fields.
 *
 * Convention for the singular detail key: lives under a distinct domain
 * (`'task'`, `'run'`, `'agent-run'`) so list-prefix invalidation of
 * `['tasks']` / `['runs']` / `['agent-runs']` does not clobber the detail
 * cache. Detail and list are different surfaces.
 *
 * Currently covers tasks, runs / processes / audit, cowork, users (`me`),
 * namespace (detail), agent-runs, monitoring. Future work extends with
 * `workflows`.
 */

export const queryKeys = {
  tasks: {
    /** Prefix matcher — `['tasks']` invalidates every list slice. */
    all: () => ['tasks'] as const,
    /** All tasks for a process instance, optionally narrowed by stepId. */
    byInstance: (instanceId: string, filters?: { stepId?: string; status?: HumanTaskStatus[] }) =>
      ['tasks', { instanceId, ...filters }] as const,
    /** All tasks for a role, optionally narrowed by status. */
    byRole: (role: string, filters?: { status?: HumanTaskStatus[] }) =>
      ['tasks', { role, ...filters }] as const,
    /** Every task in a workspace, optionally narrowed by status. */
    byNamespace: (namespace: string, filters?: { status?: HumanTaskStatus[] }) =>
      ['tasks', { namespace, ...filters }] as const,
    /** Caller-scope axis: every task visible to the caller across roles +
     *  instances, or — with `actionable` — only the ones they may act on.
     *  `actionable` and `namespaces` are both part of the key: each names a
     *  different server answer, and sharing a cache entry across either would
     *  show one selection's inbox under another's label. */
    forCaller: (filters?: {
      status?: HumanTaskStatus[];
      actionable?: boolean;
      namespaces?: readonly string[];
    }) => ['tasks', { caller: 'me', ...filters }] as const,
    /** One task's decision context. Under the list prefix on purpose: it
     *  bundles task, run and execution state, so any task mutation that
     *  invalidates `['tasks']` must refresh it too. */
    context: (taskId: string) => ['tasks', { context: taskId }] as const,
  },
  task: (taskId: string) => ['task', taskId] as const,

  runs: {
    /** Prefix matcher — `['runs']` invalidates every list slice (including
     *  the name-map projection). Intentional: any run-set change should
     *  refresh display-name lookups in the next tick. */
    all: () => ['runs'] as const,
    /** Workspace-scoped `id → definitionName` map. Lives under the `runs`
     *  prefix so mutation-driven invalidations refresh labels without per-site
     *  wiring; keyed by handle so two workspaces don't share a cache entry. */
    nameMap: (handle: string) => ['runs', 'name-map', handle] as const,
    /** Keyset-paginated run list (Monitoring → Workflows, `/runs`). */
    page: (
      handle: string,
      filters: {
        workflow?: string;
        dryRun?: boolean;
        archived?: boolean;
        displayStatus?: string;
        sort?: 'started' | 'cost';
        direction?: 'asc' | 'desc';
      },
    ) => ['runs', 'page', handle, { ...filters }] as const,
    /** Grouped WorkflowDisplayStatus counts backing the Workflows tab's KPI
     *  cards — same filter shape as `page` minus `displayStatus` itself. */
    statusCounts: (
      handle: string,
      filters: { workflow?: string; dryRun?: boolean; archived?: boolean },
    ) => ['runs', 'status-counts', handle, { ...filters }] as const,
    /** The runs one run spawned (runs.list `parent`). */
    children: (parentRunId: string) => ['runs', 'children', parentRunId] as const,
  },
  run: (runId: string) => ['run', runId] as const,

  /** Audit-trail key, scoped per run. List domain so consumers can tag-prefix
   *  invalidate `['audit']` across every detail page if needed. */
  audit: (runId: string) => ['audit', runId] as const,

  /** Workflow definition lookup — scoped by workspace handle + definition
   *  name + version. Version `undefined` is the "latest" lookup. */
  workflow: (handle: string, name: string, version: number | undefined) =>
    ['workflow', handle, name, version ?? 'latest'] as const,

  /** Version metadata list for a workflow in a namespace (workflows.versions). */
  workflowVersions: (namespace: string, name: string) =>
    ['workflow-versions', namespace, name] as const,

  /** Per-step Monitoring tab stats, scoped by workspace + workflow + version + date window. */
  workflowMonitoringStats: (
    namespace: string,
    workflowName: string,
    filters: { version?: number; since?: string; until?: string },
  ) => ['workflow-monitoring', 'stats', namespace, workflowName, { ...filters }] as const,

  /** One step's Monitoring tab timeline, scoped by workspace + workflow + step + version + date window + bucket unit. */
  workflowMonitoringTimeline: (
    namespace: string,
    workflowName: string,
    stepId: string,
    filters: { version?: number; since?: string; until?: string; bucketUnit: 'week' | 'month' },
  ) => ['workflow-monitoring', 'timeline', namespace, workflowName, stepId, { ...filters }] as const,

  /** The runs behind one step's Monitoring numbers, scoped by workspace + workflow + step + version + date window. */
  workflowMonitoringRuns: (
    namespace: string,
    workflowName: string,
    stepId: string,
    filters: { version?: number; since?: string; until?: string },
  ) => ['workflow-monitoring', 'runs', namespace, workflowName, stepId, { ...filters }] as const,

  /** Who may run and who may edit a workflow, plus what that means for the
   *  caller (workflows.getAccess, ADR-0019). Keyed per workflow because the
   *  answer is per workflow — a grant narrowed to one does not carry. */
  workflowAccess: (namespace: string, name: string) =>
    ['workflow-access', namespace, name] as const,

  /** Live trigger rows for a workflow (triggers.list), reflecting the unified
   *  `triggers` table's enabled/schedule state (ADR-0011). */
  workflowTriggers: (namespace: string, name: string) =>
    ['workflow-triggers', namespace, name] as const,

  /** Workspace-home catalog (workflows.list), one slice per "completed runs"
   *  toggle. `workflowsListAll` is the prefix a workflow write invalidates. */
  workflowsList: (includeCompletedRuns: boolean) =>
    ['workflows', 'list', includeCompletedRuns] as const,
  workflowsListAll: () => ['workflows', 'list'] as const,

  /** Aggregate step-entry view for a process instance (processes.getSteps). */
  processSteps: (instanceId: string) => ['process-steps', instanceId] as const,

  /** Output Files listing for a run (runs.listOutputFiles). */
  runOutputFiles: (runId: string) => ['run-output-files', runId] as const,

  /** Agent event log slice. `stepId` undefined fetches every step's events
   *  on the instance. */
  agentEvents: (instanceId: string, stepId: string | null | undefined) =>
    ['agent-events', instanceId, stepId ?? null] as const,

  cowork: {
    /** Session metadata key (status, artifact, model, voice config). */
    session: (sessionId: string) => ['cowork', sessionId] as const,
    /** Conversation turns key — separate cache surface from session
     * metadata so chat-mutation optimistic prepends operate on a focused
     * scope without invalidating session metadata. */
    turns: (sessionId: string) => ['cowork', sessionId, 'turns'] as const,
    /** Lookup by parent process instance — at most one session per instance.
     * Object-discriminated so it doesn't collide with `['cowork', sessionId]`
     * under prefix invalidation. */
    byInstance: (instanceId: string) => ['cowork', { byInstance: instanceId }] as const,
  },
  /**
   * Identity + memberships bundle. ONE-SHOT, `refetchOnWindowFocus: false`
   * per ADR-0006 §4: role / membership changes are a deliberate backend-403
   * canary, not a silent UI mutation. Selectors (`useNamespaceRole`,
   * `usePersonalNamespace`, `useAllUserNamespaces`) read this cache directly.
   */
  users: {
    me: () => ['users', 'me'] as const,
  },
  /** Who the deployment admins are (ADR-0036) — read by the note that stands
   *  where an Infrastructure link would be for anyone who is not one. */
  deploymentAdmins: () => ['deployment-admins'] as const,
  /** Single-namespace detail (members + metadata). */
  namespace: (handle: string) => ['namespace', handle] as const,
  namespaceMembers: (handle: string) => ['namespace-members', handle] as const,
  /** Join links of a workspace (ADR-0021). Owner/admin-only read, so it lives
   *  under its own key rather than riding the members list. */
  namespaceJoinLinks: (handle: string) => ['namespace-join-links', handle] as const,
  /** Outbound event webhook subscriptions of a workspace (ADR-0033). Owner/admin-only read. */
  namespaceWebhookSubscriptions: (handle: string) => ['namespace-webhook-subscriptions', handle] as const,
  /** The workspace's recent outbound webhook deliveries (ADR-0033), newest first. Owner/admin-only read. */
  namespaceWebhookDeliveries: (handle: string) => ['namespace-webhook-deliveries', handle] as const,
  /** The signed-in user's own personal access tokens (ADR-0032). Keyed by uid so
   *  a session change in the same tab never shows the previous user's tokens. */
  personalAccessTokens: (uid: string) => ['personal-access-tokens', uid] as const,
  /** One person's standing instructions for the workflow assistant in a
   *  workspace. The authenticated uid partitions this private cache across
   *  session changes in the same browser tab. */
  assistantInstructions: (handle: string, uid: string) => ['assistant-instructions', handle, uid] as const,
  /** One person's saved assistant conversations in a workspace (#1940), one
   *  slice per uid, kind and link filter; `['assistant-conversations', handle]`
   *  invalidates every slice after an ask or a delete. */
  assistantConversations: (handle: string, uid?: string, filters?: { kind?: string; workflowName?: string; stepId?: string; agentId?: string }) =>
    uid === undefined ? ['assistant-conversations', handle] as const : ['assistant-conversations', handle, uid, filters ?? {}] as const,
  agentRuns: {
    /** Prefix matcher — `['agent-runs']` invalidates every list slice. */
    all: () => ['agent-runs'] as const,
    /** List slice — namespace + optional `runId`/`stepId` filters. */
    list: (
      handle: string | undefined,
      filters?: { runId?: string; stepId?: string; agentId?: string },
    ) => ['agent-runs', handle ?? null, { ...filters }] as const,
    /** Keyset-paginated list (Monitoring → Agents) — distinct from `list`
     *  (the unbounded legacy read) since the two coexist. */
    page: (
      handle: string,
      filters: { status?: string; cardStatus?: string; processInstanceIds?: readonly string[] },
    ) => ['agent-runs', 'page', handle, { ...filters }] as const,
    /** Grouped AgentRunCardStatus counts backing the Agents tab's KPI
     *  cards — same filter shape as `page` minus `cardStatus` itself. */
    cardStatusCounts: (
      handle: string,
      filters: { status?: string; processInstanceIds?: readonly string[] },
    ) => ['agent-runs', 'card-status-counts', handle, { ...filters }] as const,
  },
  /** Single agent-run detail key (singular `agent-run`). */
  agentRun: (agentRunId: string) => ['agent-run', agentRunId] as const,
  monitoring: {
    /** Per-workspace dashboard summary. */
    summary: (handle: string) => ['monitoring', handle] as const,
  },
  /** Platform-wide model registry list (not workspace-scoped). */
  modelRegistry: {
    list: () => ['model-registry'] as const,
  },
  capabilities: {
    get: () => ['capabilities'] as const,
  },
  /** Per-namespace Image Catalog (ADR-0022): entries with their versions and
   *  the capabilities probed for each. */
  imageCatalog: {
    list: (handle: string) => ['image-catalog', handle] as const,
  },
  /** One catalog entry, annotated against the rest of its namespace. Its own
   *  domain, not a slice of `image-catalog`, because the single-entry read
   *  carries the per-version layer summary the listing deliberately omits —
   *  list-prefix invalidation must not clobber it. */
  imageCatalogEntry: (handle: string, id: string) => ['image-catalog-entry', handle, id] as const,
  /** Per-namespace MCP Tool Catalog. */
  toolCatalog: (handle: string) => ['tool-catalog', handle] as const,
  /** A workspace's Skills followed by every other workspace's public ones
   *  (ADR-0025). Summaries only; one Skill's files live under `skill`. */
  skills: (handle: string) => ['skills', handle] as const,
  skill: (namespace: string, id: string) => ['skill', namespace, id] as const,
  skillShares: (namespace: string, id: string) => ['skill-shares', namespace, id] as const,
  /** Every agent definition the caller can see — what "used by" counts —
   *  or, with a namespace, only that workspace's. */
  agentDefinitions: (namespace?: string) =>
    namespace === undefined ? ['agent-definitions'] as const : ['agent-definitions', namespace] as const,
  /** One agent definition (singular `agent-definition`). */
  agentDefinition: (agentId: string) => ['agent-definition', agentId] as const,
  agentShares: (agentId: string) => ['agent-shares', agentId] as const,
  /** Whether one image resolves one command. Keyed by reference, which a deploy
   *  can rebuild (`:latest`), so an answer is refreshed on a live interval. */
  imageCommandCheck: (handle: string, image: string, command: string) =>
    ['image-command-check', handle, image, command] as const,
  /** Workflows whose steps pin any of the given images, keyed by the set asked
   *  for — two entries asking about different versions are two answers.
   *  `workflowsByImageAll` is the prefix, for the writes that change every
   *  answer at once (archiving a version changes which pins are live). */
  workflowsByImage: (images: readonly string[]) =>
    ['workflows-by-image', [...images].sort().join(' ')] as const,
  workflowsByImageAll: () => ['workflows-by-image'] as const,
  /** Skills and agents each live workflow runs with — "used in N workflows". */
  workflowSkillUsage: () => ['workflow-skill-usage'] as const,
  /** Workflows whose runnable version names one Agent — the Agent page's
   *  "Used by" answer. */
  workflowAgentUsage: (agentId: string) => ['workflow-agent-usage', agentId] as const,
  /** Workspace-wide audit trail (Monitoring → Users / Tasks tabs) —
   *  keyset-paginated, server-side filtered by action set + actor +
   *  date range. Each tab passes its own `actions` slice, so the two
   *  tabs' pages don't share a cache entry. */
  /**
   * A Step's Evaluation (ADR-0023), or an Agent's (ADR-0029). `subject` is the
   * prefix every write invalidates.
   */
  evaluation: {
    subject: evaluationSubjectKey,
    section: (subject: EvaluationSubject, section: string) =>
      [...evaluationSubjectKey(subject), section] as const,
  },
  /** Whether each version of a workflow is verified; every Evaluation write refreshes it. */
  workflowValidation: (namespace: string, workflowName: string) =>
    ['workflow-validation', namespace, workflowName] as const,
  /** Every evaluable agent's validation status in a namespace, one request instead of one per agent. */
  agentValidations: (namespace: string) => ['agent-validations', namespace] as const,
  /** An Agent's versions (ADR-0029); every save of the Agent and every Eval Run of it may add one. */
  agentVersions: (agentId: string) => ['agent-versions', agentId] as const,
  /** One Eval Run with its trials and report — its own domain so it polls alone while running. */
  evalRun: (evalRunId: string) => ['eval-run', evalRunId] as const,
  evalTrial: (evalRunId: string, trialId: string) => ['eval-run', evalRunId, 'trial', trialId] as const,
  /** What one Agent Run's step was given and returned; fixed once the run finished. */
  agentRunIo: (agentRunId: string) => ['agent-run-io', agentRunId] as const,
  /** The release version, SHA and branch the server runs; fixed for the life of the page. */
  releaseInfo: () => ['release-info'] as const,
  namespaceAuditEvents: (
    handle: string,
    filters: { actions: readonly string[]; actorId?: string; fromDate?: string; toDate?: string },
  ) => ['namespace-audit-events', handle, { ...filters }] as const,
} as const;
