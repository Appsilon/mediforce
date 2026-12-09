import type {
  ProcessInstance,
  ProcessInstanceRepository,
  RunDefinitionPin,
  RunLifecycle,
  RunNameEntry,
  StepExecution,
  InstanceStatus,
  WorkflowRunSummaryResult,
  ListInstancesPageOptions,
  ListInstancesPage,
  RunStatusQueryOptions,
  WorkflowDisplayStatusCounts,
  StepMonitoringStats,
  StepMonitoringStatsOptions,
  StepMonitoringTimelineBucket,
  StepMonitoringTimelineOptions,
  StepMonitoringRun,
  StepMonitoringRunsOptions,
} from '@mediforce/platform-core';
import type { ListInstancesOptions, UpdateRunOptions } from '@mediforce/platform-core';
import type { CallerIdentity } from '../auth';
import { ForbiddenError } from '../errors';
import { AuthorizedScope } from './authorized-repository';

/**
 * Workspace-scoped view of `ProcessInstanceRepository`.
 *
 * Canonical naming: the wrapper interface uses `WorkflowRun` per ADR-0001's
 * vocabulary; the raw repo retains `ProcessInstance*` until the storage-level
 * rename lands with the Postgres migration.
 *
 * The wrapper is a router. For each read it dispatches to either the
 * `*All` variant (system actor) or the `*InNamespaces` variant (user caller);
 * the storage layer enforces the namespace filter. Out-of-scope rows surface
 * as null (single) or absent (list).
 */
export class AuthorizedWorkflowRunRepository extends AuthorizedScope {
  constructor(
    caller: CallerIdentity,
    private readonly raw: ProcessInstanceRepository,
  ) {
    super(caller);
  }

  getById = async (id: string): Promise<ProcessInstance | null> =>
    this.caller.isSystemActor
      ? this.raw.getById(id)
      : this.raw.getByIdInNamespaces(id, [...this.caller.namespaces]);

  list = async (options: ListInstancesOptions): Promise<ProcessInstance[]> =>
    this.caller.isSystemActor
      ? this.raw.listAll(options)
      : this.raw.listInNamespaces([...this.caller.namespaces], options);

  /** Keyset-paginated list — see `ListInstancesPageOptions`. Same
   *  system-actor/namespace-scoped routing as `list`. */
  listPage = async (options: ListInstancesPageOptions): Promise<ListInstancesPage> =>
    this.caller.isSystemActor
      ? this.raw.listPage(options)
      : this.raw.listPageInNamespaces([...this.caller.namespaces], options);

  /** Grouped `WorkflowDisplayStatus` counts for the Workflows tab's KPI
   *  cards — same filters, same system-actor/namespace-scoped routing. */
  countByDisplayStatus = async (
    options: Pick<ListInstancesPageOptions, 'namespace' | 'definitionName' | 'dryRun' | 'archived'>,
  ): Promise<WorkflowDisplayStatusCounts> =>
    this.caller.isSystemActor
      ? this.raw.countByDisplayStatus(options)
      : this.raw.countByDisplayStatusInNamespaces([...this.caller.namespaces], options);

  /** Per-step run count / first-time acceptance rate / mean duration for the
   *  Monitoring tab — same system-actor/namespace-scoped routing as `countByDisplayStatus`. */
  getStepMonitoringStats = async (options: StepMonitoringStatsOptions): Promise<StepMonitoringStats[]> =>
    this.caller.isSystemActor
      ? this.raw.getStepMonitoringStats(options)
      : this.raw.getStepMonitoringStatsInNamespaces([...this.caller.namespaces], options);

  /** One step's run count / first-time acceptance rate / mean duration per
   *  time bucket — same system-actor/namespace-scoped routing as `getStepMonitoringStats`. */
  getStepMonitoringTimeline = async (options: StepMonitoringTimelineOptions): Promise<StepMonitoringTimelineBucket[]> =>
    this.caller.isSystemActor
      ? this.raw.getStepMonitoringTimeline(options)
      : this.raw.getStepMonitoringTimelineInNamespaces([...this.caller.namespaces], options);

  /** The runs behind one step's Monitoring numbers — same
   *  system-actor/namespace-scoped routing as `getStepMonitoringStats`. */
  getStepMonitoringRuns = async (options: StepMonitoringRunsOptions): Promise<StepMonitoringRun[]> =>
    this.caller.isSystemActor
      ? this.raw.getStepMonitoringRuns(options)
      : this.raw.getStepMonitoringRunsInNamespaces([...this.caller.namespaces], options);

  /**
   * Projected `id → definitionName` slice for the named workspace. Gated on
   * `namespace`: a user caller who isn't a member gets an empty list (same
   * "out-of-scope reads return absent" contract as `list` / `summarizeRuns`),
   * not an error — so the UI label map degrades to empty rather than failing.
   */
  listDefinitionNames = async (namespace: string): Promise<RunNameEntry[]> =>
    this.canSeeNamespace(namespace) ? this.raw.listDefinitionNames(namespace) : [];

  /**
   * Batched `RunDefinitionPin` read — which Workflow Definition version each
   * of `instanceIds` is pinned to. Same system-actor / namespace-scoped
   * routing as `getById`, and the same contract for a run the caller cannot
   * see: absent from the result rather than an error.
   *
   * The process-role gate resolves `allowedRoles` off the pinned definition,
   * so answering it for a whole inbox would otherwise be one `getById` per
   * task (issue #1251).
   */
  getDefinitionPins = async (
    instanceIds: readonly string[],
  ): Promise<RunDefinitionPin[]> =>
    this.caller.isSystemActor
      ? this.raw.getDefinitionPinsAll(instanceIds)
      : this.raw.getDefinitionPinsInNamespaces(instanceIds, [...this.caller.namespaces]);

  /** Batched `RunLifecycle` read for the heartbeat's worktree sweep. System actor only. */
  getLifecycles = async (instanceIds: readonly string[]): Promise<RunLifecycle[]> => {
    if (this.caller.isSystemActor === false) throw new ForbiddenError();
    return this.raw.getLifecyclesAll(instanceIds);
  };

  getByStatus = async (
    status: InstanceStatus,
    options?: RunStatusQueryOptions,
  ): Promise<ProcessInstance[]> =>
    this.caller.isSystemActor
      ? this.raw.getByStatusAll(status, options)
      : this.raw.getByStatusInNamespaces(status, [...this.caller.namespaces], options);

  /** Whole-tree cost per run, keyed by id. Pass only ids this wrapper
   *  already returned — the subtree under a visible run is that run's spend,
   *  so descendants are summed regardless of their workspace. */
  getTreeCosts = async (instanceIds: readonly string[]): Promise<Map<string, number>> =>
    this.raw.getTreeCosts(instanceIds);

  /** The runs a `spawn` step fired from `parentInstanceId`, oldest first. */
  getChildren = async (parentInstanceId: string): Promise<ProcessInstance[]> =>
    this.caller.isSystemActor
      ? this.raw.getChildrenAll(parentInstanceId)
      : this.raw.getChildrenInNamespaces(parentInstanceId, [...this.caller.namespaces]);

  getByDefinition = async (name: string, version: string): Promise<ProcessInstance[]> => {
    const all = await this.raw.getByDefinition(name, version);
    if (this.caller.isSystemActor) return all;
    const allowed = this.caller.namespaces;
    return all.filter(
      (run) => typeof run.namespace === 'string' && allowed.has(run.namespace),
    );
  };

  /** Step executions belong to the parent run; gating is on the parent. */
  getStepExecutions = async (id: string): Promise<StepExecution[]> => {
    const run = await this.getById(id);
    if (run === null) return [];
    return this.raw.getStepExecutions(id);
  };

  getLatestStepExecution = async (id: string, stepId: string): Promise<StepExecution | null> => {
    const run = await this.getById(id);
    if (run === null) return null;
    return this.raw.getLatestStepExecution(id, stepId);
  };

  updateStepExecution = async (
    id: string,
    executionId: string,
    updates: Partial<StepExecution>,
  ): Promise<void> => {
    const existing = await this.getById(id);
    if (existing === null) {
      throw new ForbiddenError();
    }
    if (updates.instanceId !== undefined && updates.instanceId !== id) {
      throw new ForbiddenError();
    }
    await this.raw.updateStepExecution(id, executionId, updates);
  };

  /**
   * Update is workspace-gated through `getById`. Callers must look up first.
   *
   * `namespace` is asserted immutable: the gate above checks the workspace
   * the run *currently* lives in, so allowing a patch to rewrite namespace
   * would let a member move a run into a workspace they don't belong to (or
   * out of one they do) under cover of a single check. Same reasoning for
   * `deleted` — soft-delete is a privileged tombstone, not a patch field.
   */
  /**
   * Cascade delete companion for workflow-definition soft-delete, scoped to
   * the workflow's own workspace — names are unique per workspace, so a
   * name-only cascade would tombstone a stranger's runs. The write is gated
   * like every other namespace write in this wrapper.
   */
  getIdsByDefinitionName = async (
    namespace: string,
    definitionName: string,
    options?: { excludeDryRuns?: boolean },
  ): Promise<string[]> => {
    if (!this.canSeeNamespace(namespace)) return [];
    return this.raw.getIdsByDefinitionName(namespace, definitionName, options);
  };

  softDeleteByDefinitionName = async (
    namespace: string,
    definitionName: string,
  ): Promise<void> => {
    this.assertNamespaceWrite(namespace);
    await this.raw.setDeletedByDefinitionName(namespace, definitionName, true);
  };

  /**
   * Per-workflow run aggregate for the workspace home cards. Gated on the
   * named `namespace`: a user caller who isn't a member gets a zeroed summary
   * (same "out-of-scope reads return absent" contract as the list methods)
   * rather than an error, so the home page degrades to empty cards instead of
   * failing the whole response.
   */
  summarizeRuns = async (
    namespace: string,
    name: string,
    includeCompleted: boolean,
  ): Promise<WorkflowRunSummaryResult> => {
    if (!this.canSeeNamespace(namespace)) {
      return { total: 0, active: 0, latest: [] };
    }
    return this.raw.summarizeRunsByWorkflow(namespace, name, includeCompleted);
  };

  update = async (id: string, updates: Partial<ProcessInstance>, options?: UpdateRunOptions): Promise<void> => {
    await this.assertMayUpdate(id, updates);
    await this.raw.update(id, updates, options);
  };

  /** Same gates as `update`; see `ProcessInstanceRepository.updateIfPaused`. */
  updateIfPaused = async (
    id: string,
    pauseReason: string,
    updates: Partial<ProcessInstance>,
  ): Promise<boolean> => {
    await this.assertMayUpdate(id, updates);
    return this.raw.updateIfPaused(id, pauseReason, updates);
  };

  private async assertMayUpdate(id: string, updates: Partial<ProcessInstance>): Promise<void> {
    const existing = await this.getById(id);
    if (existing === null) {
      throw new ForbiddenError();
    }
    if (updates.namespace !== undefined && updates.namespace !== existing.namespace) {
      throw new ForbiddenError();
    }
    if (updates.deleted !== undefined && !this.caller.isSystemActor) {
      throw new ForbiddenError();
    }
  }
}
