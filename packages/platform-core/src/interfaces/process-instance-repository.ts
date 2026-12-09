import type {
  ProcessInstance,
  RunDefinitionPin,
  RunLifecycle,
  RunNameEntry,
  WorkflowDisplayStatus,
} from '../schemas/process-instance';
import type { StepExecution } from '../schemas/step-execution';
import type { InstanceStatus } from '../schemas/process-instance';

export interface ListInstancesOptions {
  definitionName?: string;
  status?: InstanceStatus;
  /**
   * Workspace filter pushed into the storage layer. Set by handlers that
   * already know which workspace they're aggregating for (e.g. the
   * monitoring summary). Replaces a JS-side `r.namespace === handle`
   * pass over an over-fetched cross-workspace page — the Firestore
   * impl rewrites to a `where('namespace','==',ns)` so the wire payload
   * shrinks to the keep-set. Composed with `listInNamespaces`'s
   * `allowed` set under intersection semantics: a user caller asking
   * for a namespace they don't belong to gets an empty list back, not
   * an error.
   */
  namespace?: string;
  limit?: number;
  dryRun?: boolean;
}

/**
 * Options for the keyset-paginated `listPage`/`listPageInNamespaces` pair —
 * separate from `ListInstancesOptions` (which backs the unbounded
 * `listAll`/`listInNamespaces` other consumers like
 * `summarizeRunsByWorkflow` still rely on) so this feature's filters don't
 * ripple into every existing caller of the older methods.
 */
export interface ListInstancesPageOptions {
  definitionName?: string;
  namespace?: string;
  dryRun?: boolean;
  /** `false` (default) excludes archived runs; omit/`true` to include them —
   *  mirrors the Monitoring "Show archived" toggle, pushed server-side so a
   *  paginated page isn't silently emptied by client-side over-filtering. */
  archived?: boolean;
  /** Bucket derived from `{status, pauseReason, error}` — see
   *  `WorkflowDisplayStatusSchema`'s docstring. The repository translates
   *  this into the same branching `getWorkflowStatus` implements in JS. */
  displayStatus?: WorkflowDisplayStatus;
  /** Opaque keyset cursor from a previous page's `nextCursor` — omit for
   *  page 1. Malformed/unknown cursors are treated as "no cursor" (page 1),
   *  same robustness rule as `getById` returning `null` on missing. */
  cursor?: string;
  /** `createdAt` preserves the default newest-first order; `cost` orders
   *  known costs first and leaves unknown costs last. */
  sort?: 'createdAt' | 'cost';
  direction?: 'asc' | 'desc';
  limit: number;
}

export interface ListInstancesPage {
  readonly items: readonly ProcessInstance[];
  readonly nextCursor?: string;
}

export interface RunStatusQueryOptions {
  /** Only runs updated strictly after this instant. */
  readonly updatedSince?: Date;
}

/** Per-`WorkflowDisplayStatus` counts for the Workflows tab's KPI cards —
 *  computed as a single grouped COUNT in Postgres, not by fetching rows and
 *  tallying in JS. Respects the same `namespace`/`dryRun`/`archived` filters
 *  as `listPage`/`listPageInNamespaces` (everything except `displayStatus`
 *  and `cursor`/`limit`, since the whole point is to report every bucket's
 *  count regardless of which one — if any — is the active table filter). */
export type WorkflowDisplayStatusCounts = Record<WorkflowDisplayStatus, number>;

/** Per-step aggregate for the workflow Monitoring tab. `acceptanceRate` and
 *  `meanDurationMs` are `null` when the step has no decisions / no completed
 *  executions yet in the window. */
export interface StepMonitoringStats {
  stepId: string;
  runCount: number;
  decisions: number;
  acceptanceRate: number | null;
  meanDurationMs: number | null;
}

export interface StepMonitoringStatsOptions {
  namespace?: string;
  definitionName: string;
  /** Specific version as `ProcessInstance.definitionVersion` stores it; omit for every version. */
  definitionVersion?: string;
  since?: Date;
  until?: Date;
}

/** One time bucket of `StepMonitoringStats` for the Monitoring tab's timeline chart. */
export interface StepMonitoringTimelineBucket {
  /** Bucket start, UTC, ISO — Monday 00:00 for `week`, the 1st for `month`. */
  bucketStart: string;
  runCount: number;
  acceptanceRate: number | null;
  meanDurationMs: number | null;
}

export interface StepMonitoringTimelineOptions {
  namespace?: string;
  definitionName: string;
  stepId: string;
  definitionVersion?: string;
  since?: Date;
  until?: Date;
  bucketUnit: 'week' | 'month';
}

/** One run behind a step's Monitoring numbers — the run itself plus that
 *  step's own latest verdict/decision time within it, for the Monitoring
 *  tab's run list and CSV export. `verdict`/`decidedAt` are `null` when the
 *  step hasn't been decided on yet in this run. */
export interface StepMonitoringRun {
  instance: ProcessInstance;
  verdict: string | null;
  decidedAt: string | null;
}

export interface StepMonitoringRunsOptions {
  namespace?: string;
  definitionName: string;
  stepId: string;
  definitionVersion?: string;
  since?: Date;
  until?: Date;
  limit: number;
}

/**
 * Per-workflow run aggregate for the workspace home cards. Computed without
 * shipping the whole run collection: `total` / `active` come from Firestore
 * count() aggregations (no document reads), `latest` from a bounded
 * `orderBy(createdAt desc).limit(3)` query.
 *
 * Always excludes soft-deleted (`deleted`) and user-archived (`archived`)
 * runs — the home cards never show either. `active` counts runs in
 * {running, created, paused} and is unaffected by `includeCompleted`. When
 * `includeCompleted` is false, `total` and `latest` exclude terminal
 * (completed / failed) runs.
 */
export interface WorkflowRunSummaryResult {
  total: number;
  active: number;
  latest: ProcessInstance[];
}

/** Why a run update changes its status, where the status alone cannot say (see `update`). */
export interface UpdateRunOptions {
  readonly cause?: 'cancel';
}

/**
 * Storage-layer authorization (ADR-0004): read methods come in pairs. The
 * unscoped variant (`listAll`, `getByStatusAll`, …) is for system actors —
 * Firestore implementations issue a single query with no namespace filter.
 * The namespace-scoped variant (`listInNamespaces`, …) takes the caller's
 * allowed namespaces and filters at the storage layer (in-memory under
 * Firestore today, `WHERE namespace = ANY($)` under Postgres tomorrow).
 *
 * `getById` stays unsplit — it returns the row or null; the
 * `getByIdInNamespaces` variant returns null when the row's namespace isn't
 * in `allowed`. Writes / step-execution sub-collection methods are not
 * namespace-aware; the wrapper layer guards them via `assertNamespaceWrite`.
 */
export interface ProcessInstanceRepository {
  create(instance: ProcessInstance): Promise<ProcessInstance>;

  // Read methods, paired (All = system actor; InNamespaces = namespace-scoped caller)
  getById(instanceId: string): Promise<ProcessInstance | null>;
  getByIdInNamespaces(instanceId: string, allowed: readonly string[]): Promise<ProcessInstance | null>;

  /**
   * Cheap namespace lookup for gate-only callers (e.g. the human-task
   * wrapper resolving "which workspace does this task belong to?"). Reads
   * only the `namespace` field — no per-row schema parse — so one legacy
   * corrupt doc cannot 400 a fan-out call. Returns `null` if the doc is
   * missing or has no namespace.
   */
  getNamespaceById(instanceId: string): Promise<string | null>;

  listAll(options: ListInstancesOptions): Promise<ProcessInstance[]>;
  listInNamespaces(allowed: readonly string[], options: ListInstancesOptions): Promise<ProcessInstance[]>;

  /** System-actor keyset-paginated list — newest first by default, with
   *  selectable Started/Cost ordering. See `ListInstancesPageOptions`. */
  listPage(options: ListInstancesPageOptions): Promise<ListInstancesPage>;
  /** Namespace-scoped keyset-paginated list — items whose workspace is in
   *  `allowed`, further narrowed by `options.namespace` under intersection
   *  semantics (same convention as `listInNamespaces`). */
  listPageInNamespaces(
    allowed: readonly string[],
    options: ListInstancesPageOptions,
  ): Promise<ListInstancesPage>;

  /** Grouped counts per `WorkflowDisplayStatus`, system-actor (no workspace
   *  filter beyond `options.namespace`/`options.dryRun`/`options.archived`
   *  if set). See `WorkflowDisplayStatusCounts`. */
  countByDisplayStatus(
    options: Pick<ListInstancesPageOptions, 'namespace' | 'definitionName' | 'dryRun' | 'archived'>,
  ): Promise<WorkflowDisplayStatusCounts>;
  /** Namespace-scoped variant — counts only runs whose workspace is in
   *  `allowed`, further narrowed by `options.namespace`. */
  countByDisplayStatusInNamespaces(
    allowed: readonly string[],
    options: Pick<ListInstancesPageOptions, 'namespace' | 'definitionName' | 'dryRun' | 'archived'>,
  ): Promise<WorkflowDisplayStatusCounts>;

  /** Per-step run count / first-time acceptance rate / mean duration for the
   *  Monitoring tab, system-actor (no workspace filter beyond `options.namespace`
   *  if set). See `StepMonitoringStats`. */
  getStepMonitoringStats(options: StepMonitoringStatsOptions): Promise<StepMonitoringStats[]>;
  /** Namespace-scoped variant — stats only over runs whose workspace is in `allowed`. */
  getStepMonitoringStatsInNamespaces(
    allowed: readonly string[],
    options: StepMonitoringStatsOptions,
  ): Promise<StepMonitoringStats[]>;

  /** One step's run count / first-time acceptance rate / mean duration per
   *  time bucket, for the Monitoring tab's timeline chart. */
  getStepMonitoringTimeline(options: StepMonitoringTimelineOptions): Promise<StepMonitoringTimelineBucket[]>;
  /** Namespace-scoped variant — stats only over runs whose workspace is in `allowed`. */
  getStepMonitoringTimelineInNamespaces(
    allowed: readonly string[],
    options: StepMonitoringTimelineOptions,
  ): Promise<StepMonitoringTimelineBucket[]>;

  /** The runs behind one step's Monitoring numbers, newest first — backs the
   *  Monitoring tab's run list and its CSV export. See `StepMonitoringRun`. */
  getStepMonitoringRuns(options: StepMonitoringRunsOptions): Promise<StepMonitoringRun[]>;
  /** Namespace-scoped variant — runs only over workspaces in `allowed`. */
  getStepMonitoringRunsInNamespaces(
    allowed: readonly string[],
    options: StepMonitoringRunsOptions,
  ): Promise<StepMonitoringRun[]>;

  /**
   * Projected `{ id, definitionName }` view of every non-deleted run in a
   * namespace. Backs the workspace label map (`useProcessNameMap`), which only
   * reads those two fields — the full-document `listAll` path was 24 s/request
   * in dev for a 10k-run workspace (issue #588). Projects only those two
   * columns instead of `SELECT *`, so it never pulls the large
   * `variables`/`trigger_payload`/`previous_run` jsonb blobs that `runs.list`
   * returns by contract.
   *
   * Deliberately UNBOUNDED (no limit) to mirror `listAll`'s
   * `deleted_at IS NULL` filter — returns one entry per non-deleted run in the
   * namespace. The legacy `runs.list({ limit: 10000 })` workaround was a cap on
   * the full-document path; this projection drops it to restore the "read all"
   * parity the map depends on. Fails loud on a row missing `definitionName`
   * rather than defaulting.
   */
  listDefinitionNames(namespace: string): Promise<RunNameEntry[]>;

  /**
   * Projected `RunDefinitionPin` view of the named runs — which Workflow
   * Definition version each is pinned to, and when it started.
   *
   * Backs the process-role gate when it has to answer for many tasks at once
   * (the actionable inbox, issue #1251): thirty tasks across three workflows
   * resolve in one read instead of thirty. Projects five columns rather than
   * `SELECT *` so the gate never pulls the large `variables` /
   * `trigger_payload` / `previous_run` jsonb blobs it has no use for.
   *
   * Missing ids are simply absent from the result — callers decide what an
   * unresolved run means (the gate treats it as unreadable, and refuses).
   */
  getDefinitionPinsAll(instanceIds: readonly string[]): Promise<RunDefinitionPin[]>;
  /** Namespace-scoped variant — pins only for runs whose workspace is in
   *  `allowed`; out-of-scope ids come back absent, same as missing ones. */
  getDefinitionPinsInNamespaces(
    instanceIds: readonly string[],
    allowed: readonly string[],
  ): Promise<RunDefinitionPin[]>;

  /**
   * Projected `RunLifecycle` view of the named runs, system actor only: the
   * heartbeat's worktree sweep reads the status of every run with a worktree
   * on disk in one query. Missing ids are absent from the result.
   */
  getLifecyclesAll(instanceIds: readonly string[]): Promise<RunLifecycle[]>;

  /** Runs in `status` across workspaces, except those of a deleted workspace —
   *  its delete ends them, and no heartbeat sweep may pick one up again.
   *  `updatedSince` keeps only runs updated after that instant, filtered in
   *  storage — for a status like `failed` whose history only grows. */
  getByStatusAll(status: InstanceStatus, options?: RunStatusQueryOptions): Promise<ProcessInstance[]>;
  getByStatusInNamespaces(
    status: InstanceStatus,
    allowed: readonly string[],
    options?: RunStatusQueryOptions,
  ): Promise<ProcessInstance[]>;

  /**
   * Every non-deleted run a `spawn` step fired from `parentInstanceId`,
   * oldest first. Backs the join half of spawn: the `children.*` root of a
   * `wait` condition and the `collect` action both read the children on
   * demand, so a child never writes back into its parent.
   */
  getChildrenAll(parentInstanceId: string): Promise<ProcessInstance[]>;
  getChildrenInNamespaces(
    parentInstanceId: string,
    allowed: readonly string[],
  ): Promise<ProcessInstance[]>;

  /**
   * `options.cause` says why a status changes when the status alone cannot:
   * a cancelled run is stored as `failed`, and the outbound `run.cancelled`
   * event (ADR-0033) needs to tell the two apart. Storage ignores it.
   */
  update(instanceId: string, updates: Partial<ProcessInstance>, options?: UpdateRunOptions): Promise<void>;

  /**
   * Whole-tree cost per run: each run's own `totalCostUsd` plus that of every
   * non-deleted descendant down the `parentInstanceId` chain, however deep.
   * Derived on read in one batched query, so it holds for runs that finished
   * before this existed. Runs with no cost anywhere in their tree are absent.
   * Callers pass ids they already resolved through a scoped read: a run's tree
   * cost is its own spend, so descendants are not namespace-filtered.
   */
  getTreeCosts(instanceIds: readonly string[]): Promise<Map<string, number>>;

  /**
   * Compare-and-set: applies `updates` only while the run is still paused for
   * `pauseReason`, and returns whether this call was the one that did. Lets
   * several callers race to resume the same run (a child finishing, the
   * heartbeat, a manual call) with exactly one of them winning.
   */
  updateIfPaused(
    instanceId: string,
    pauseReason: string,
    updates: Partial<ProcessInstance>,
  ): Promise<boolean>;
  getByDefinition(name: string, version: string): Promise<ProcessInstance[]>;

  /**
   * Most recently completed run of a workflow (by name, across versions),
   * ordered by updatedAt desc. Used by the previous-run-outputs resolver to
   * find the predecessor whose outputs feed `ProcessInstance.previousRun`.
   */
  getLastCompletedByDefinitionName(name: string): Promise<ProcessInstance | null>;

  // Step execution subcollection
  addStepExecution(
    instanceId: string,
    execution: StepExecution,
  ): Promise<StepExecution>;
  getStepExecutions(instanceId: string): Promise<StepExecution[]>;
  getLatestStepExecution(
    instanceId: string,
    stepId: string,
  ): Promise<StepExecution | null>;
  updateStepExecution(
    instanceId: string,
    executionId: string,
    updates: Partial<StepExecution>,
  ): Promise<void>;

  /**
   * Cascade companions for workflow-definition soft-delete. Scoped by
   * (`namespace`, `definitionName`): workflow names are unique per workspace,
   * not globally, so a name-only match would tombstone a stranger's runs.
   * `excludeDryRuns` leaves out runs whose output never reached production.
   */
  getIdsByDefinitionName(namespace: string, name: string, options?: { excludeDryRuns?: boolean }): Promise<string[]>;
  setDeletedByDefinitionName(
    namespace: string,
    name: string,
    deleted: boolean,
  ): Promise<void>;

  /**
   * Per-workflow run aggregate for the workspace home cards. Scoped by
   * (`namespace`, `definitionName` == `name`). Uses count aggregations for
   * `total` / `active` (no document reads) plus a bounded latest-3 query — so
   * the home page never re-reads the whole run collection on every poll.
   */
  summarizeRunsByWorkflow(
    namespace: string,
    name: string,
    includeCompleted: boolean,
  ): Promise<WorkflowRunSummaryResult>;
}
