import { WorkspaceManager, type AgentRunner, type PluginRegistry } from '@mediforce/agent-runtime';
import type {
  AgentDefinitionRepository,
  AgentEventRepository,
  AgentOAuthTokenRepository,
  AgentRunRepository,
  AgentTrajectoryRepository,
  AuditRepository,
  BlobStore,
  CoworkSessionRepository,
  CredentialsRepository,
  PersonalAccessTokenRepository,
  WebhookRepository,
  EmailProviderInfo,
  HandoffRepository,
  HumanTaskRepository,
  ImageCatalogRepository,
  TaskAttachmentRepository,
  ModelRegistryRepository,
  NamespaceRepository,
  NamespaceSecretsRepository,
  OAuthProviderRepository,
  PlatformSettingsRepository,
  ProcessInstanceRepository,
  ProcessRepository,
  ScoreRepository,
  EvaluationRepository,
  ToolCatalogRepository,
  SkillRepository,
  ResourceShareRepository,
  TriggerRepository,
  UserDirectoryService,
  UserProfileRepository,
  WorkflowAssistantInstructionsRepository,
  AssistantConversationRepository,
  WorkflowSecretsRepository,
  AutoJoinRule,
  DriftSettings,
} from '@mediforce/platform-core';
import type {
  CronTrigger,
  ManualTrigger,
  WebhookRouter,
  WorkflowEngine,
} from '@mediforce/workflow-engine';
import type { CallerIdentity } from '../auth';
import { createGitRepoFileReader, type RepoFileReader } from '../runtime/repo-file-reader';
import type { RunKicker } from '../runtime/run-kicker';
import type { DockerImagesService } from '../services/docker-images-service';
import type { InviteNotificationService, InviteService } from '../services/invite-notification';
import type { JoinLinkService } from '../services/join-link';
import type { CallerScope, RunWorktreeStore } from './caller-scope';
import { AuthorizedAgentDefinitionRepository } from './authorized-agent-definition-repository';
import { AuthorizedAgentEventRepository } from './authorized-agent-event-repository';
import { AuthorizedAgentOAuthTokenRepository } from './authorized-agent-oauth-token-repository';
import { AuthorizedAgentRunRepository } from './authorized-agent-run-repository';
import { AuthorizedAgentTrajectoryRepository } from './authorized-agent-trajectory-repository';
import { AuthorizedAuditEventRepository } from './authorized-audit-event-repository';
import { AuthorizedCoworkSessionRepository } from './authorized-cowork-session-repository';
import { AuthorizedHandoffRepository } from './authorized-handoff-repository';
import { AuthorizedHumanTaskRepository } from './authorized-human-task-repository';
import { AuthorizedImageCatalogRepository } from './authorized-image-catalog-repository';
import { AuthorizedOAuthProviderRepository } from './authorized-oauth-provider-repository';
import { AuthorizedResourceShareRepository } from './authorized-resource-share-repository';
import { AuthorizedScoreRepository } from './authorized-score-repository';
import { AuthorizedEvaluationRepository } from './authorized-evaluation-repository';
import { AuthorizedTaskAttachmentRepository } from './authorized-task-attachment-repository';
import { AuthorizedToolCatalogRepository } from './authorized-tool-catalog-repository';
import { AuthorizedSkillRepository } from './authorized-skill-repository';
import { AuthorizedTriggerRepository } from './authorized-trigger-repository';
import { AuthorizedWorkflowDefinitionRepository } from './authorized-workflow-definition-repository';
import { AuthorizedWorkflowRunRepository } from './authorized-workflow-run-repository';
import { AuthorizedWorkflowSecretRepository } from './authorized-workflow-secret-repository';
import { AuthorizedWorkflowAssistantInstructionsRepository } from './authorized-workflow-assistant-instructions-repository';
import { AuthorizedAssistantConversationRepository } from './authorized-assistant-conversation-repository';
import { AuthorizedWorkspaceSecretRepository } from './authorized-workspace-secret-repository';

/**
 * Subset of `PlatformServices` (interface-typed) that `createCallerScope`
 * depends on. Tests build this from in-memory repos; production wires it
 * to the concrete services from `getPlatformServices()`.
 */
export interface CallerScopeServices {
  readonly instanceRepo: ProcessInstanceRepository;
  readonly processRepo: ProcessRepository;
  readonly auditRepo: AuditRepository;
  readonly agentEventRepo: AgentEventRepository;
  readonly agentRunRepo: AgentRunRepository;
  readonly agentTrajectoryRepo: AgentTrajectoryRepository;
  readonly scoreRepo: ScoreRepository;
  readonly evaluationRepo: EvaluationRepository;
  readonly humanTaskRepo: HumanTaskRepository;
  readonly taskAttachmentRepo: TaskAttachmentRepository;
  readonly blobStore: BlobStore;
  readonly handoffRepo: HandoffRepository;
  readonly agentDefinitionRepo: AgentDefinitionRepository;
  readonly coworkSessionRepo: CoworkSessionRepository;
  readonly triggerRepo: TriggerRepository;
  readonly toolCatalogRepo: ToolCatalogRepository;
  readonly skillRepo: SkillRepository;
  readonly resourceShareRepo: ResourceShareRepository;
  readonly imageCatalogRepo: ImageCatalogRepository;
  readonly namespaceRepo: NamespaceRepository;
  readonly userProfileRepo: UserProfileRepository;
  readonly assistantInstructionsRepo: WorkflowAssistantInstructionsRepository;
  readonly assistantConversationRepo: AssistantConversationRepository;
  readonly credentialsRepo: CredentialsRepository;
  readonly personalAccessTokenRepo: PersonalAccessTokenRepository;
  readonly webhookRepo: WebhookRepository;
  readonly oauthProviderRepo: OAuthProviderRepository;
  readonly agentOAuthTokenRepo: AgentOAuthTokenRepository;
  readonly modelRegistryRepo: ModelRegistryRepository;
  readonly secretsRepo: WorkflowSecretsRepository;
  readonly namespaceSecretsRepo: NamespaceSecretsRepository;
  readonly pluginRegistry: PluginRegistry;
  readonly engine: WorkflowEngine;
  readonly manualTrigger: ManualTrigger;
  readonly cronTrigger: CronTrigger;
  readonly webhookRouter: WebhookRouter;
  readonly agentRunner: AgentRunner;
  readonly runKicker: RunKicker;
  /** Optional so every existing caller keeps working; defaults to a real clone. */
  readonly repoFileReader?: RepoFileReader;
  /** Optional so every existing caller keeps working; defaults to the real data dir. */
  readonly runWorktrees?: RunWorktreeStore;
  readonly inviteService: InviteService | null;
  readonly joinLinkService: JoinLinkService | null;
  readonly inviteNotificationService: InviteNotificationService | null;
  readonly dockerImages: DockerImagesService | null;
  readonly userDirectory: UserDirectoryService | null;
  readonly platformSettingsRepo: PlatformSettingsRepository;
  readonly emailProviderInfo: EmailProviderInfo | null;
  readonly passwordAuthEnabled: boolean;
  readonly autoJoinWorkspaces: readonly AutoJoinRule[];
  readonly driftSettings: DriftSettings;
}

/**
 * Build a per-request `CallerScope` from the platform's services + the
 * request's resolved caller identity. The route adapter calls this once per
 * request; the resulting scope is the only data-access surface handlers see.
 */
export function createCallerScope(
  services: CallerScopeServices,
  caller: CallerIdentity,
): CallerScope {
  return {
    caller,

    tasks: new AuthorizedHumanTaskRepository(caller, services.humanTaskRepo),
    attachments: new AuthorizedTaskAttachmentRepository(caller, services.taskAttachmentRepo),
    runs: new AuthorizedWorkflowRunRepository(caller, services.instanceRepo),
    workflowDefinitions: new AuthorizedWorkflowDefinitionRepository(
      caller,
      services.processRepo,
    ),
    agentDefinitions: new AuthorizedAgentDefinitionRepository(
      caller,
      services.agentDefinitionRepo,
    ),
    coworkSessions: new AuthorizedCoworkSessionRepository(
      caller,
      services.coworkSessionRepo,
    ),
    agentRuns: new AuthorizedAgentRunRepository(caller, services.agentRunRepo),
    agentEvents: new AuthorizedAgentEventRepository(caller, services.agentEventRepo),
    agentTrajectories: new AuthorizedAgentTrajectoryRepository(caller, services.agentTrajectoryRepo),
    scores: new AuthorizedScoreRepository(caller, services.scoreRepo),
    evaluation: new AuthorizedEvaluationRepository(caller, services.evaluationRepo, services.agentDefinitionRepo),
    auditEvents: new AuthorizedAuditEventRepository(caller, services.auditRepo),
    handoffs: new AuthorizedHandoffRepository(caller, services.handoffRepo),
    toolCatalog: new AuthorizedToolCatalogRepository(caller, services.toolCatalogRepo),
    skills: new AuthorizedSkillRepository(caller, services.skillRepo),
    shares: new AuthorizedResourceShareRepository(caller, services.resourceShareRepo),
    imageCatalog: new AuthorizedImageCatalogRepository(caller, services.imageCatalogRepo),
    oauthProviders: new AuthorizedOAuthProviderRepository(
      caller,
      services.oauthProviderRepo,
    ),
    agentOAuthTokens: new AuthorizedAgentOAuthTokenRepository(
      caller,
      services.agentOAuthTokenRepo,
    ),
    workspaceSecrets: new AuthorizedWorkspaceSecretRepository(
      caller,
      services.namespaceSecretsRepo,
      services.secretsRepo,
    ),
    workflowSecrets: new AuthorizedWorkflowSecretRepository(caller, services.secretsRepo),
    assistantInstructions: new AuthorizedWorkflowAssistantInstructionsRepository(
      caller,
      services.assistantInstructionsRepo,
    ),
    assistantConversations: new AuthorizedAssistantConversationRepository(
      caller,
      services.assistantConversationRepo,
    ),
    triggers: new AuthorizedTriggerRepository(caller, services.triggerRepo),

    models: services.modelRegistryRepo,
    plugins: services.pluginRegistry,
    workspaces: services.namespaceRepo,
    userProfiles: services.userProfileRepo,
    credentials: services.credentialsRepo,
    personalAccessTokens: services.personalAccessTokenRepo,
    webhooks: services.webhookRepo,

    system: {
      engine: services.engine,
      manualTrigger: services.manualTrigger,
      cronTrigger: services.cronTrigger,
      triggers: services.triggerRepo,
      webhookRouter: services.webhookRouter,
      agentRunner: services.agentRunner,
      blobStore: services.blobStore,
      audit: services.auditRepo,
      imageCatalog: services.imageCatalogRepo,
      runKicker: services.runKicker,
      repoFileReader: services.repoFileReader ?? createGitRepoFileReader(),
      runWorktrees: services.runWorktrees ?? new WorkspaceManager(),
      inviteService: services.inviteService,
      joinLinkService: services.joinLinkService,
      inviteNotificationService: services.inviteNotificationService,
      dockerImages: services.dockerImages,
      userDirectory: services.userDirectory,
      platformSettings: services.platformSettingsRepo,
      emailProviderInfo: services.emailProviderInfo,
      passwordAuthEnabled: services.passwordAuthEnabled,
      autoJoinWorkspaces: services.autoJoinWorkspaces,
      driftSettings: services.driftSettings,
    },
  };
}
