import type { AgentRunner, PluginRegistry, WorkspaceManager } from '@mediforce/agent-runtime';
import type {
  AuditRepository,
  AutoJoinRule,
  DriftSettings,
  BlobStore,
  CredentialsRepository,
  EmailProviderInfo,
  ImageCatalogRepository,
  ModelRegistryRepository,
  NamespaceRepository,
  PersonalAccessTokenRepository,
  PlatformSettingsRepository,
  TriggerRepository,
  UserDirectoryService,
  UserProfileRepository,
  WebhookRepository,
} from '@mediforce/platform-core';
import type {
  CronTrigger,
  ManualTrigger,
  WebhookRouter,
  WorkflowEngine,
} from '@mediforce/workflow-engine';
import type { CallerIdentity } from '../auth';
import type { RepoFileReader } from '../runtime/repo-file-reader';
import type { RunKicker } from '../runtime/run-kicker';
import type { DockerImagesService } from '../services/docker-images-service';
import type { InviteNotificationService, InviteService } from '../services/invite-notification';
import type { JoinLinkService } from '../services/join-link';
import type { AuthorizedAgentDefinitionRepository } from './authorized-agent-definition-repository';
import type { AuthorizedAgentEventRepository } from './authorized-agent-event-repository';
import type { AuthorizedAgentOAuthTokenRepository } from './authorized-agent-oauth-token-repository';
import type { AuthorizedAgentRunRepository } from './authorized-agent-run-repository';
import type { AuthorizedAgentTrajectoryRepository } from './authorized-agent-trajectory-repository';
import type { AuthorizedAuditEventRepository } from './authorized-audit-event-repository';
import type { AuthorizedCoworkSessionRepository } from './authorized-cowork-session-repository';
import type { AuthorizedHandoffRepository } from './authorized-handoff-repository';
import type { AuthorizedHumanTaskRepository } from './authorized-human-task-repository';
import type { AuthorizedImageCatalogRepository } from './authorized-image-catalog-repository';
import type { AuthorizedOAuthProviderRepository } from './authorized-oauth-provider-repository';
import type { AuthorizedResourceShareRepository } from './authorized-resource-share-repository';
import type { AuthorizedScoreRepository } from './authorized-score-repository';
import type { AuthorizedEvaluationRepository } from './authorized-evaluation-repository';
import type { AuthorizedTaskAttachmentRepository } from './authorized-task-attachment-repository';
import type { AuthorizedToolCatalogRepository } from './authorized-tool-catalog-repository';
import type { AuthorizedSkillRepository } from './authorized-skill-repository';
import type { AuthorizedTriggerRepository } from './authorized-trigger-repository';
import type { AuthorizedWorkflowDefinitionRepository } from './authorized-workflow-definition-repository';
import type { AuthorizedWorkflowRunRepository } from './authorized-workflow-run-repository';
import type { AuthorizedWorkflowSecretRepository } from './authorized-workflow-secret-repository';
import type { AuthorizedWorkflowAssistantInstructionsRepository } from './authorized-workflow-assistant-instructions-repository';
import type { AuthorizedAssistantConversationRepository } from './authorized-assistant-conversation-repository';
import type { AuthorizedWorkspaceSecretRepository } from './authorized-workspace-secret-repository';

/**
 * Per-request data-access surface for an API handler.
 *
 * Built once by the route adapter (`createCallerScope(services, caller)`),
 * threaded into every handler as the second positional argument. Handlers
 * never receive raw repositories — `CallerScope` is the only path. This is
 * how ADR-0004's "authorization in the data layer" promise becomes
 * compile-time enforced: a handler that wants to bypass the workspace gate
 * has to import from `@mediforce/platform-infra` directly, which fails the
 * `no-raw-repo-imports` static guard.
 *
 * `models`, `plugins`, and `workspaces` are deployment-global (no per-tenant
 * view), so they're pass-through reads of the raw repos.
 *
 * `caller` is exposed for handlers that need it (audit attribution,
 * personalisation, cron heartbeat's apiKey-only gate). The wrapper layer
 * absorbs every workspace-membership decision below it; reaching for
 * `caller` directly should be the exception.
 */
export interface CallerScope {
  readonly caller: CallerIdentity;

  // Workspace-scoped wrappers
  readonly tasks: AuthorizedHumanTaskRepository;
  readonly attachments: AuthorizedTaskAttachmentRepository;
  readonly runs: AuthorizedWorkflowRunRepository;
  readonly workflowDefinitions: AuthorizedWorkflowDefinitionRepository;
  readonly agentDefinitions: AuthorizedAgentDefinitionRepository;
  readonly coworkSessions: AuthorizedCoworkSessionRepository;
  readonly agentRuns: AuthorizedAgentRunRepository;
  readonly agentEvents: AuthorizedAgentEventRepository;
  readonly agentTrajectories: AuthorizedAgentTrajectoryRepository;
  readonly scores: AuthorizedScoreRepository;
  readonly evaluation: AuthorizedEvaluationRepository;
  readonly auditEvents: AuthorizedAuditEventRepository;
  readonly handoffs: AuthorizedHandoffRepository;
  readonly toolCatalog: AuthorizedToolCatalogRepository;
  readonly skills: AuthorizedSkillRepository;
  readonly shares: AuthorizedResourceShareRepository;
  readonly imageCatalog: AuthorizedImageCatalogRepository;
  readonly oauthProviders: AuthorizedOAuthProviderRepository;
  readonly agentOAuthTokens: AuthorizedAgentOAuthTokenRepository;
  readonly workspaceSecrets: AuthorizedWorkspaceSecretRepository;
  readonly workflowSecrets: AuthorizedWorkflowSecretRepository;
  /** The caller's own standing instructions for the workflow assistant, per workspace. Gated on `(workspace, uid)` — never another member's. */
  readonly assistantInstructions: AuthorizedWorkflowAssistantInstructionsRepository;
  /** The caller's own saved assistant conversations, per workspace. Gated on `(workspace, uid)`. */
  readonly assistantConversations: AuthorizedAssistantConversationRepository;
  readonly triggers: AuthorizedTriggerRepository;

  // Deployment-global pass-throughs
  readonly models: ModelRegistryRepository;
  readonly plugins: PluginsRegistryView;
  readonly workspaces: NamespaceRepository;
  readonly userProfiles: UserProfileRepository;
  readonly credentials: CredentialsRepository;
  /**
   * Personal access tokens (ADR-0032). Per-user, like `credentials`: the
   * token handlers decide whose tokens a caller may reach, not a workspace gate.
   */
  readonly personalAccessTokens: PersonalAccessTokenRepository;
  /**
   * Outbound event webhooks (ADR-0033). Raw, like `personalAccessTokens`: the
   * webhook handlers gate every call on workspace admin themselves.
   */
  readonly webhooks: WebhookRepository;

  // System services (engine, manual trigger, etc.) — handlers use these
  // when delegating to engine machinery (resume, advance, create-run).
  // Treated as god-mode-by-design; accountability via AuditEvent.
  readonly system: SystemServices;
}

/** Structural view of `agent-runtime`'s `PluginRegistry` (the same shape the
 *  pluginRegistry passes; declared structurally so handler tests don't have to
 *  spin up the real registry). */
export type PluginsRegistryView = Pick<PluginRegistry, 'list'>;

/** Structural view of `agent-runtime`'s `WorkspaceManager`, for the worktree sweep. */
export type RunWorktreeStore = Pick<WorkspaceManager, 'listRunWorktrees' | 'disposeRunWorkspace'>;

/**
 * System-actor handles exposed to handlers that genuinely need them. Use
 * sparingly: every reach into `scope.system` is a workspace-gate bypass and
 * MUST be paired with an explicit caller check (e.g. cron heartbeat's
 * `caller.isSystemActor` gate).
 */
export interface SystemServices {
  readonly engine: WorkflowEngine;
  readonly manualTrigger: ManualTrigger;
  readonly cronTrigger: CronTrigger;
  readonly webhookRouter: WebhookRouter;
  /**
   * Unwrapped {@link TriggerRepository} for the cron heartbeat's
   * cross-namespace `listEnabledByType('cron')` sweep (system-actor only,
   * ADR-0011). Workspace-scoped callers use `scope.triggers`.
   */
  readonly triggers: TriggerRepository;
  readonly agentRunner: AgentRunner;
  /**
   * Unscoped byte store for task attachments (ADR-0003). Reached only after a
   * workspace-gated `scope.attachments` read yields a `blobKey` — the metadata
   * layer is the authorization boundary, so the store itself needs no gate.
   */
  readonly blobStore: BlobStore;
  /**
   * Raw audit-write surface — Phase 2 bridge per ADR-0005 §7. Handler-emitted
   * audit events use this; persistence-layer emission (post-headless-migration
   * audit-wiring phase) deletes this entry. Lives on `scope.system` rather
   * than the `AuthorizedAuditEventRepository` because `Authorized*Repository`
   * semantics promise per-method workspace gating, and `append` doesn't gate
   * (the writer is a handler that already passed the read-side gate).
   */
  readonly audit: AuditRepository;
  /**
   * Ungated image-catalog write surface, for the one write that happens in a
   * workspace the caller is not yet a member of: seeding a workspace's catalog
   * at the moment it is created (#1376). The caller's membership set is a
   * request-time snapshot, so `scope.imageCatalog` would refuse a workspace
   * created microseconds earlier by that same caller. Every other write goes
   * through the wrapper.
   */
  readonly imageCatalog: ImageCatalogRepository;
  readonly runKicker: RunKicker;
  /** Reads named files out of a repository at a commit, for the file preview. */
  readonly repoFileReader: RepoFileReader;
  /**
   * Run worktrees on disk, for the heartbeat's sweep of finished runs. Only
   * the worktree goes; the run branch in the bare repo stays.
   */
  readonly runWorktrees: RunWorktreeStore;
  /**
   * Invite-flow surface (seed an `auth_users` row + workspace membership).
   * `null` when not wired; handlers throw `PreconditionFailedError` in that
   * case so tests can run without a database.
   */
  readonly inviteService: InviteService | null;
  /**
   * Join-link store (ADR-0021) — mint, list, revoke, and atomically consume a
   * workspace join link. `null` when not wired, same contract as
   * `inviteService`: the handler throws `PreconditionFailedError` rather than
   * 500ing on a deployment without a database.
   */
  readonly joinLinkService: JoinLinkService | null;
  /**
   * Invite/workspace email surface. `null` when Mailgun/SMTP env vars are
   * unset — handlers detect that and skip email delivery while still seeding
   * the invite.
   */
  readonly inviteNotificationService: InviteNotificationService | null;
  /**
   * Docker image deletion port — local-`docker rmi` or container-worker proxy,
   * picked at wiring time. `null` for handlers tests that don't exercise the
   * delete-image flow; the handler throws `PreconditionFailedError` in that
   * case.
   */
  readonly dockerImages: DockerImagesService | null;
  /**
   * Directory lookup for `auth_users` metadata (email, lastSignInTime).
   * `null` when not configured — handlers that consume it (e.g.
   * `listNamespaceMembers`) degrade gracefully by returning null fields per
   * member rather than failing the whole response.
   */
  readonly userDirectory: UserDirectoryService | null;
  readonly platformSettings: PlatformSettingsRepository;
  readonly emailProviderInfo: EmailProviderInfo | null;
  /**
   * Whether password authentication is enabled on this deployment (on by
   * default). Invite flows gate the create-password path on it, and
   * `setPassword` refuses outright when it is `false`.
   */
  readonly passwordAuthEnabled: boolean;
  /**
   * Domain -> workspace auto-join rules (`AUTO_JOIN_WORKSPACES`), resolved
   * at wiring time. Empty = off. Read only by `getMe`, which is the one
   * place a signed-in user's memberships are reconciled.
   */
  readonly autoJoinWorkspaces: readonly AutoJoinRule[];
  /**
   * The deployment's drift-alert window and threshold (`MEDIFORCE_DRIFT_WINDOW`,
   * `MEDIFORCE_DRIFT_THRESHOLD`), resolved at wiring time. A request may
   * override either.
   */
  readonly driftSettings: DriftSettings;
}
