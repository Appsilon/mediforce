/**
 * Test helper: build a `CallerScope` from in-memory repos so handler tests
 * exercise the real wrapper logic (workspace gating, parent lookups) without
 * spinning up Firestore. Used by L2 handler tests in `platform-api/`.
 */
import {
  InMemoryAgentDefinitionRepository,
  InMemoryAgentEventRepository,
  InMemoryAgentRunRepository,
  InMemoryAgentTrajectoryRepository,
  InMemoryScoreRepository,
  InMemoryEvaluationRepository,
  InMemoryAuditRepository,
  InMemoryCoworkSessionRepository,
  InMemoryHandoffRepository,
  InMemoryHumanTaskRepository,
  InMemoryOAuthProviderRepository,
  InMemoryPlatformSettingsRepository,
  InMemoryProcessInstanceRepository,
  InMemoryProcessRepository,
  InMemoryToolCatalogRepository,
  InMemorySkillRepository,
  InMemoryResourceShareRepository,
  InMemoryImageCatalogRepository,
  InMemoryTriggerRepository,
  InMemoryAgentOAuthTokenRepository,
  InMemoryCredentialsRepository,
  InMemoryPersonalAccessTokenRepository,
  InMemoryWebhookRepository,
  InMemoryUserProfileRepository,
  InMemoryWorkflowAssistantInstructionsRepository,
  InMemoryAssistantConversationRepository,
  InMemoryTaskAttachmentRepository,
  InMemoryBlobStore,
  buildProcessInstance,
  buildWorkflowDefinition,
} from '@mediforce/platform-core/testing';
import type {
  AgentRunRepository,
  AgentTrajectoryRepository,
  ScoreRepository,
  EvaluationRepository,
  AutoJoinRule,
  DriftSettings,
  BlobStore,
  EmailProviderInfo,
  HumanTaskRepository,
  ModelRegistryRepository,
  NamespaceRepository,
  NamespaceSecretsRepository,
  PlatformSettingsRepository,
  ProcessInstanceRepository,
  TaskAttachmentRepository,
  UserDirectoryService,
  UserProfileRepository,
  WorkflowAssistantInstructionsRepository,
  AssistantConversationRepository,
  CredentialsRepository,
  PersonalAccessTokenRepository,
  WebhookRepository,
  WorkflowSecretsRepository,
} from '@mediforce/platform-core';
import { DEFAULT_DRIFT_SETTINGS } from '@mediforce/platform-core';
import type { CallerIdentity } from '../../auth';
import type { CallerScope, RunWorktreeStore } from '../caller-scope';
import { createCallerScope, type CallerScopeServices } from '../create-caller-scope';
import { createStubRepoFileReader, type RepoFileReader } from '../../runtime/repo-file-reader';
import { noopRunKicker, type RunKicker } from '../../runtime/run-kicker';
import type { DockerImagesService } from '../../services/docker-images-service';
import type { InviteNotificationService, InviteService } from '../../services/invite-notification';
import type { JoinLinkService } from '../../services/join-link';

const stubNamespaceRepo: NamespaceRepository = {
  async getNamespace() {
    return null;
  },
  async createNamespace() {
    /* no-op */
  },
  async createNamespaceWithOwner() {
    /* no-op */
  },
  async updateNamespace() {
    /* no-op */
  },
  async getNamespacesByUser() {
    return [];
  },
  async addMember() {
    /* no-op */
  },
  async removeMember() {
    /* no-op */
  },
  async removeMemberWithOrganizations() {
    /* no-op */
  },
  async setMemberRole() {
    /* no-op */
  },
  async setMemberModelSettings() {
    /* no-op */
  },
  async isAutoJoinBlocked() {
    return false;
  },
  async deleteNamespaceCascade() {
    /* no-op */
  },
  async isHandleTaken() {
    return false;
  },
  async getMember() {
    return null;
  },
  async getMembers() {
    return [];
  },
  async getUserNamespaces() {
    return [];
  },
  async getMembershipsForUser() {
    return [];
  },
};

const stubPluginRegistry = { list: () => [] as ReadonlyArray<{ name: string; metadata?: unknown }> };

const stubModelRegistry: ModelRegistryRepository = {
  async getById() {
    return null;
  },
  async list() {
    return [];
  },
  async upsert(entry) {
    return entry as never;
  },
  async update(input) {
    return input as never;
  },
  async delete() {
    /* no-op */
  },
  async bulkUpsert() {
    return 0;
  },
  async updateRankings() {
    return 0;
  },
  async listIds() {
    return [];
  },
  async retireAbsentModels() {
    return { retired: 0, reinstated: 0 };
  },
  async getMeta() {
    return {} as never;
  },
};

const stubWorkflowSecrets: WorkflowSecretsRepository = {
  async getSecrets() {
    return {};
  },
  async getSecretKeys() {
    return [];
  },
  async setSecrets() {
    /* no-op */
  },
  async deleteSecrets() {
    /* no-op */
  },
  async deleteSecret() {
    /* no-op */
  },
  async upsertSecret() {
    /* no-op */
  },
};
const stubNamespaceSecrets: NamespaceSecretsRepository = {
  async getSecrets() {
    return {};
  },
  async getSecretKeys() {
    return [];
  },
  async setSecrets() {
    /* no-op */
  },
  async upsertSecret() {
    /* no-op */
  },
  async deleteSecret() {
    /* no-op */
  },
};

export interface TestScopeOverrides {
  readonly caller?: CallerIdentity;
  readonly instanceRepo?: ProcessInstanceRepository;
  readonly humanTaskRepo?: HumanTaskRepository;
  readonly taskAttachmentRepo?: TaskAttachmentRepository;
  readonly blobStore?: BlobStore;
  readonly processRepo?: InMemoryProcessRepository;
  readonly auditRepo?: InMemoryAuditRepository;
  readonly agentEventRepo?: InMemoryAgentEventRepository;
  readonly agentRunRepo?: AgentRunRepository;
  readonly agentTrajectoryRepo?: AgentTrajectoryRepository;
  readonly scoreRepo?: ScoreRepository;
  readonly evaluationRepo?: EvaluationRepository;
  readonly handoffRepo?: InMemoryHandoffRepository;
  readonly agentDefinitionRepo?: InMemoryAgentDefinitionRepository;
  readonly coworkSessionRepo?: InMemoryCoworkSessionRepository;
  readonly triggerRepo?: InMemoryTriggerRepository;
  readonly toolCatalogRepo?: InMemoryToolCatalogRepository;
  readonly skillRepo?: InMemorySkillRepository;
  readonly resourceShareRepo?: InMemoryResourceShareRepository;
  readonly imageCatalogRepo?: InMemoryImageCatalogRepository;
  readonly oauthProviderRepo?: InMemoryOAuthProviderRepository;
  readonly agentOAuthTokenRepo?: InMemoryAgentOAuthTokenRepository;
  readonly pluginRegistry?: { list: () => ReadonlyArray<{ name: string; metadata?: unknown }> };
  readonly modelRegistryRepo?: ModelRegistryRepository;
  readonly secretsRepo?: WorkflowSecretsRepository;
  readonly namespaceSecretsRepo?: NamespaceSecretsRepository;
  readonly runKicker?: RunKicker;
  readonly repoFileReader?: RepoFileReader;
  readonly runWorktrees?: RunWorktreeStore;
  readonly inviteService?: InviteService | null;
  readonly joinLinkService?: JoinLinkService | null;
  readonly inviteNotificationService?: InviteNotificationService | null;
  readonly dockerImages?: DockerImagesService | null;
  readonly namespaceRepo?: NamespaceRepository;
  readonly autoJoinWorkspaces?: readonly AutoJoinRule[];
  readonly driftSettings?: DriftSettings;
  readonly userProfileRepo?: UserProfileRepository;
  readonly assistantInstructionsRepo?: WorkflowAssistantInstructionsRepository;
  readonly assistantConversationRepo?: AssistantConversationRepository;
  readonly credentialsRepo?: CredentialsRepository;
  readonly personalAccessTokenRepo?: PersonalAccessTokenRepository;
  readonly webhookRepo?: WebhookRepository;
  readonly userDirectory?: UserDirectoryService | null;
  readonly platformSettingsRepo?: PlatformSettingsRepository;
  readonly emailProviderInfo?: EmailProviderInfo | null;
  readonly passwordAuthEnabled?: boolean;
}

const apiKeyCaller: CallerIdentity = { kind: 'apiKey', isSystemActor: true };

/**
 * Build a `CallerScope` backed entirely by in-memory repositories. Default
 * caller is `apiKey` (system actor — bypasses workspace gating); pass a user
 * caller to exercise the workspace filter.
 *
 * Fields not exercised by a given test get safe defaults: empty stub repos
 * for everything not provided, and `null as never` for engine/triggers
 * (handlers that touch `scope.system` need explicit injection by overriding
 * after the scope is built).
 *
 * Construction order matters — indirect-namespace repos (humanTask, handoff,
 * audit, agentRun, coworkSession) take the shared `instanceRepo` as a
 * constructor dep so they can resolve parent-run namespaces internally.
 */
export function createTestScope(overrides: TestScopeOverrides = {}): CallerScope {
  const caller = overrides.caller ?? apiKeyCaller;
  const instanceRepo = overrides.instanceRepo ?? new InMemoryProcessInstanceRepository();
  const agentRunRepo = overrides.agentRunRepo ?? new InMemoryAgentRunRepository(instanceRepo);
  const services: CallerScopeServices = {
    instanceRepo,
    processRepo: overrides.processRepo ?? new InMemoryProcessRepository(),
    auditRepo: overrides.auditRepo ?? new InMemoryAuditRepository(instanceRepo),
    agentEventRepo:
      overrides.agentEventRepo ?? new InMemoryAgentEventRepository(instanceRepo),
    agentRunRepo,
    agentTrajectoryRepo: overrides.agentTrajectoryRepo ?? new InMemoryAgentTrajectoryRepository(agentRunRepo),
    scoreRepo: overrides.scoreRepo ?? new InMemoryScoreRepository(),
    evaluationRepo: overrides.evaluationRepo ?? new InMemoryEvaluationRepository(),
    humanTaskRepo: overrides.humanTaskRepo ?? new InMemoryHumanTaskRepository(instanceRepo),
    taskAttachmentRepo: overrides.taskAttachmentRepo ?? new InMemoryTaskAttachmentRepository(),
    blobStore: overrides.blobStore ?? new InMemoryBlobStore(),
    handoffRepo: overrides.handoffRepo ?? new InMemoryHandoffRepository(instanceRepo),
    agentDefinitionRepo: overrides.agentDefinitionRepo ?? new InMemoryAgentDefinitionRepository(),
    coworkSessionRepo: overrides.coworkSessionRepo ?? new InMemoryCoworkSessionRepository(instanceRepo),
    triggerRepo: overrides.triggerRepo ?? new InMemoryTriggerRepository(),
    toolCatalogRepo: overrides.toolCatalogRepo ?? new InMemoryToolCatalogRepository(),
    skillRepo: overrides.skillRepo ?? new InMemorySkillRepository(),
    resourceShareRepo: overrides.resourceShareRepo ?? new InMemoryResourceShareRepository(),
    imageCatalogRepo: overrides.imageCatalogRepo ?? new InMemoryImageCatalogRepository(),
    namespaceRepo: overrides.namespaceRepo ?? stubNamespaceRepo,
    userProfileRepo: overrides.userProfileRepo ?? new InMemoryUserProfileRepository(),
    assistantInstructionsRepo:
      overrides.assistantInstructionsRepo ?? new InMemoryWorkflowAssistantInstructionsRepository(),
    assistantConversationRepo:
      overrides.assistantConversationRepo ?? new InMemoryAssistantConversationRepository(),
    credentialsRepo: overrides.credentialsRepo ?? new InMemoryCredentialsRepository(),
    personalAccessTokenRepo:
      overrides.personalAccessTokenRepo ?? new InMemoryPersonalAccessTokenRepository(),
    webhookRepo: overrides.webhookRepo ?? new InMemoryWebhookRepository(),
    oauthProviderRepo: overrides.oauthProviderRepo ?? new InMemoryOAuthProviderRepository(),
    agentOAuthTokenRepo: overrides.agentOAuthTokenRepo ?? new InMemoryAgentOAuthTokenRepository(),
    modelRegistryRepo: overrides.modelRegistryRepo ?? stubModelRegistry,
    secretsRepo: overrides.secretsRepo ?? stubWorkflowSecrets,
    namespaceSecretsRepo: overrides.namespaceSecretsRepo ?? stubNamespaceSecrets,
    platformSettingsRepo: overrides.platformSettingsRepo ?? new InMemoryPlatformSettingsRepository(),
    pluginRegistry: (overrides.pluginRegistry ?? stubPluginRegistry) as CallerScopeServices['pluginRegistry'],
    engine: null as unknown as CallerScopeServices['engine'],
    manualTrigger: null as unknown as CallerScopeServices['manualTrigger'],
    cronTrigger: null as unknown as CallerScopeServices['cronTrigger'],
    webhookRouter: null as unknown as CallerScopeServices['webhookRouter'],
    agentRunner: null as unknown as CallerScopeServices['agentRunner'],
    runKicker: overrides.runKicker ?? noopRunKicker(),
    repoFileReader: overrides.repoFileReader ?? createStubRepoFileReader(),
    runWorktrees: overrides.runWorktrees ?? { listRunWorktrees: async () => [], disposeRunWorkspace: async () => {} },
    inviteService: overrides.inviteService ?? null,
    joinLinkService: overrides.joinLinkService ?? null,
    inviteNotificationService: overrides.inviteNotificationService ?? null,
    dockerImages: overrides.dockerImages ?? null,
    userDirectory: overrides.userDirectory ?? null,
    emailProviderInfo: overrides.emailProviderInfo ?? null,
    autoJoinWorkspaces: overrides.autoJoinWorkspaces ?? [],
    driftSettings: overrides.driftSettings ?? DEFAULT_DRIFT_SETTINGS,
    passwordAuthEnabled: overrides.passwordAuthEnabled ?? true,
  };
  return createCallerScope(services, caller);
}

/**
 * Construct a user caller with the given namespace memberships.
 *
 * Roles default to `'member'` per namespace — callers that need owner/admin
 * pass an explicit `roles` map. This default keeps every pre-Phase-2.6 test
 * site (which never knew about roles) working without modification while
 * still producing a fully-shaped `CallerIdentity.namespaceRoles`.
 *
 * `processRoles` is the separate ADR-0019 dimension — the process-domain roles
 * (`reviewer`, `PI`) the caller holds per workspace. Empty by default: a
 * caller holds no process roles unless a test grants some.
 */
export function userCaller(
  uid: string,
  namespaces: readonly string[],
  roles?: ReadonlyMap<string, 'owner' | 'admin' | 'member'>,
  processRoles?: ReadonlyMap<string, ReadonlySet<string>>,
): CallerIdentity {
  const namespaceRoles = new Map<string, 'owner' | 'admin' | 'member'>();
  for (const handle of namespaces) {
    namespaceRoles.set(handle, roles?.get(handle) ?? 'member');
  }
  return {
    kind: 'user',
    uid,
    namespaces: new Set(namespaces),
    namespaceRoles,
    namespaceProcessRoles: processRoles ?? new Map(),
    isSystemActor: false,
  };
}

/**
 * A user caller flagged deployment admin (ADR-0036) — `userCaller` plus the
 * one flag that opens the deployment-wide surfaces.
 */
export function deploymentAdminCaller(
  uid: string,
  namespaces: readonly string[],
  roles?: ReadonlyMap<string, 'owner' | 'admin' | 'member'>,
): CallerIdentity {
  const namespaceRoles = new Map<string, 'owner' | 'admin' | 'member'>();
  for (const handle of namespaces) {
    namespaceRoles.set(handle, roles?.get(handle) ?? 'member');
  }
  return {
    kind: 'user',
    uid,
    namespaces: new Set(namespaces),
    namespaceRoles,
    namespaceProcessRoles: new Map(),
    deploymentAdmin: true,
    isSystemActor: false,
  };
}

/**
 * A user caller authenticated with a personal access token (ADR-0032): the
 * same identity as `userCaller`, plus the token id that audit attribution and
 * the token-management handlers read.
 */
export function tokenCaller(
  uid: string,
  namespaces: readonly string[],
  tokenId: string,
): CallerIdentity {
  const namespaceRoles = new Map<string, 'owner' | 'admin' | 'member'>(
    namespaces.map((handle) => [handle, 'member'] as const),
  );
  return {
    kind: 'user',
    uid,
    namespaces: new Set(namespaces),
    namespaceRoles,
    namespaceProcessRoles: new Map(),
    tokenId,
    isSystemActor: false,
  };
}

/**
 * A personal access token restricted to one workspace (ADR-0032 §2): its
 * caller sees that membership alone, and carries the restriction for handlers
 * that act on the user's own account.
 */
export function restrictedTokenCaller(uid: string, workspace: string, tokenId: string): CallerIdentity {
  return {
    kind: 'user',
    uid,
    namespaces: new Set([workspace]),
    namespaceRoles: new Map([[workspace, 'member']]),
    namespaceProcessRoles: new Map(),
    tokenId,
    restrictedTo: workspace,
    isSystemActor: false,
  };
}

/**
 * A `processRepo` carrying the Workflow Definition that `buildProcessInstance()`
 * runs are pinned to, in each of `namespaces`.
 *
 * Handler tests that act on a task need it. The step role gate resolves
 * `allowedRoles` from the run's pinned definition and refuses when that cannot
 * be read (ADR-0019), so a run built without one is a state production cannot
 * produce and the gate is right to reject.
 */
export async function processRepoForFixtureRuns(
  namespaces: readonly string[],
): Promise<InMemoryProcessRepository> {
  const repo = new InMemoryProcessRepository();
  const pinned = buildProcessInstance();
  for (const namespace of namespaces) {
    await repo.saveWorkflowDefinition(
      buildWorkflowDefinition({
        name: pinned.definitionName,
        version: Number.parseInt(pinned.definitionVersion, 10),
        namespace,
      }),
    );
  }
  return repo;
}
