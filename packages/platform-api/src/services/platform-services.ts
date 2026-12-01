import {
  PostgresAgentEventRepository,
  PostgresUserProfileRepository,
  PostgresWorkflowAssistantInstructionsRepository,
  PostgresCredentialsRepository,
  PostgresPersonalAccessTokenRepository,
  PostgresWebhookRepository,
  PostgresHandoffRepository,
  PostgresAgentDefinitionRepository,
  PostgresModelRegistryRepository,
  PostgresNamespaceSecretsRepository,
  PostgresWorkflowSecretsRepository,
  PostgresToolCatalogRepository,
  PostgresSkillRepository,
  PostgresResourceShareRepository,
  PostgresImageCatalogRepository,
  PostgresNamespaceRepository,
  PostgresAuditRepository,
  PostgresOAuthProviderRepository,
  PostgresAgentOAuthTokenRepository,
  PostgresTriggerRepository,
  PostgresAgentRunRepository,
  PostgresAgentTrajectoryRepository,
  PostgresScoreRepository,
  PostgresEvaluationRepository,
  PostgresHumanTaskRepository,
  PostgresTaskAttachmentRepository,
  FilesystemBlobStore,
  PostgresCoworkSessionRepository,
  PostgresProcessInstanceRepository,
  PostgresProcessRepository,
  PostgresAgentEventLog,
  PostgresPlatformSettingsRepository,
  getSharedPostgresClient,
  PostgresInviteService,
  PostgresJoinLinkService,
  validateSecretsKey,
  resolveEmailSenderFromEnv,
  EmailNotificationService,
  PostgresUserDirectoryService,
  mintVerificationToken,
} from '@mediforce/platform-infra';
import type { Database } from '@mediforce/platform-infra';
import type {
  AgentDefinitionRepository,
  AgentEventRepository,
  AgentOAuthTokenRepository,
  AgentRunRepository,
  AgentTrajectoryRepository,
  ScoreRepository,
  EvaluationRepository,
  AuditRepository,
  BlobStore,
  CoworkSessionRepository,
  TriggerRepository,
  EmailProviderInfo,
  HandoffRepository,
  HumanTaskRepository,
  TaskAttachmentRepository,
  ModelRegistryRepository,
  NamespaceRepository,
  NamespaceSecretsRepository,
  OAuthProviderRepository,
  PlatformSettingsRepository,
  ProcessInstanceRepository,
  ProcessRepository,
  SendEmailFn,
  ImageCatalogRepository,
  ToolCatalogRepository,
  SkillRepository,
  ResourceShareRepository,
  UserDirectoryService,
  UserProfileRepository,
  CredentialsRepository,
  PersonalAccessTokenRepository,
  WebhookRepository,
  WorkflowAssistantInstructionsRepository,
  WorkflowSecretsRepository,
} from '@mediforce/platform-core';
import {
  ContainerWorkerDockerImagesService,
  LocalDockerImagesService,
  isLocalAgentMode,
  type DockerImagesService,
} from './docker-images-service';
import { isPasswordAuthEnabled, parseAutoJoinWorkspaces, parseDriftSettings } from '@mediforce/platform-core';
import type { AutoJoinRule, DriftSettings } from '@mediforce/platform-core';
import { sendWorkspaceNotificationEmail, sendInviteSetupEmail } from './invite-emails';
import { normalizeBaseUrl, readConfiguredBaseUrl, resolveInviteAppUrl } from '../contract/config';
import { WebhookEventRecorder, drainWebhookDeliveries, withWebhookEvents } from './webhook-events';
import type { JoinLinkService } from './join-link';
import type {
  InviteNotificationService,
  InviteService,
  SendActivationEmailInput,
  SendWorkspaceNotificationEmailInput,
} from './invite-notification';
import {
  WorkflowEngine,
  ManualTrigger,
  CronTrigger,
} from '@mediforce/workflow-engine';
import {
  AgentRunner,
  PluginRunner,
  PluginRegistry,
  OpenRouterLlmClient,
  ClaudeCodeAgentPlugin,
  MockAgentPlugin,
  OpenCodeAgentPlugin,
  ScriptContainerPlugin,
  DatabricksJobPlugin,
  DatabricksSqlPlugin,
  ScriptStepExecutor,
  AgentStepExecutor,
} from '@mediforce/agent-runtime';
import {
  ActionRegistry,
  httpActionHandler,
  reshapeActionHandler,
  createSpawnActionHandler,
  createCollectActionHandler,
  createRunWorkflowActionHandler,
  createEmailActionHandler,
  waitActionHandler,
} from '@mediforce/core-actions';
import { createHttpSelfFetchRunKicker } from '../runtime/run-kicker';
import { WebhookRouter } from '@mediforce/workflow-engine';
import { seedBuiltinAgentDefinitions } from './seed-agent-definitions';
import { seedBuiltinToolCatalog } from './seed-tool-catalog';
import { withScoreExport } from './score-export';
import { syncRegistryIfStale } from '@mediforce/platform-infra';

let services: PlatformServices | null = null;
let seedingStarted = false;

export interface PlatformServices {
  engine: WorkflowEngine;
  manualTrigger: ManualTrigger;
  cronTrigger: CronTrigger;
  webhookRouter: WebhookRouter;
  actionRegistry: ActionRegistry;
  agentRunner: AgentRunner;
  scriptStepExecutor: ScriptStepExecutor;
  agentStepExecutor: AgentStepExecutor;
  pluginRegistry: PluginRegistry;
  llmClient: OpenRouterLlmClient;
  processRepo: ProcessRepository;
  instanceRepo: ProcessInstanceRepository;
  auditRepo: AuditRepository;
  agentEventRepo: AgentEventRepository;
  agentRunRepo: AgentRunRepository;
  agentTrajectoryRepo: AgentTrajectoryRepository;
  scoreRepo: ScoreRepository;
  evaluationRepo: EvaluationRepository;
  humanTaskRepo: HumanTaskRepository;
  taskAttachmentRepo: TaskAttachmentRepository;
  blobStore: BlobStore;
  handoffRepo: HandoffRepository;
  agentDefinitionRepo: AgentDefinitionRepository;
  coworkSessionRepo: CoworkSessionRepository;
  triggerRepo: TriggerRepository;
  toolCatalogRepo: ToolCatalogRepository;
  skillRepo: SkillRepository;
  resourceShareRepo: ResourceShareRepository;
  imageCatalogRepo: ImageCatalogRepository;
  namespaceRepo: NamespaceRepository;
  userProfileRepo: UserProfileRepository;
  assistantInstructionsRepo: WorkflowAssistantInstructionsRepository;
  credentialsRepo: CredentialsRepository;
  personalAccessTokenRepo: PersonalAccessTokenRepository;
  /** Outbound event webhooks (ADR-0033): subscriptions and the delivery outbox. */
  webhookRepo: WebhookRepository;
  oauthProviderRepo: OAuthProviderRepository;
  agentOAuthTokenRepo: AgentOAuthTokenRepository;
  modelRegistryRepo: ModelRegistryRepository;
  platformSettingsRepo: PlatformSettingsRepository;
  secretsRepo: WorkflowSecretsRepository;
  namespaceSecretsRepo: NamespaceSecretsRepository;
  inviteService: InviteService;
  joinLinkService: JoinLinkService;
  /** `null` when email env vars are unset (email disabled). */
  inviteNotificationService: InviteNotificationService | null;
  emailProviderInfo: EmailProviderInfo | null;
  dockerImages: DockerImagesService;
  /**
   * User metadata lookup (uid → email, lastSignInTime) against `auth_users`.
   * Always wired in production (depends on Postgres, not Mailgun). Handlers
   * consume via `scope.system.userDirectory`.
   */
  userDirectory: UserDirectoryService;
  /** `isPasswordAuthEnabled(ENABLE_PASSWORD_AUTH)`, resolved once at wiring
   *  time so handlers never read `process.env`. */
  passwordAuthEnabled: boolean;
  /** `parseAutoJoinWorkspaces(AUTO_JOIN_WORKSPACES)`, resolved once at wiring
   *  time. Empty = the feature is off, which is the default. */
  autoJoinWorkspaces: readonly AutoJoinRule[];
  /** `MEDIFORCE_DRIFT_WINDOW` / `MEDIFORCE_DRIFT_THRESHOLD`, resolved once at
   *  wiring time; unset = the defaults. */
  driftSettings: DriftSettings;
}

/** Invite-activation links live for 7 days — long enough for a colleague to
 *  act, independent of the Email provider's short login maxAge. */
const ACTIVATION_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Adapts a `SendEmailFn` into the `InviteNotificationService`
 * interface — delegates to the existing pure email-body helpers and supplies
 * deployment config (app URL, sender name) so handlers never see env vars.
 *
 * `db` + `authSecret` are only touched by `sendActivationEmail`, which mints an
 * Auth.js-compatible verification token so the existing
 * `/api/auth/callback/email` handler accepts the activation link. An empty
 * `authSecret` is fine at construction — it only matters when an activation
 * email is actually sent.
 */
class EmailInviteNotificationService implements InviteNotificationService {
  constructor(
    private readonly sendEmail: SendEmailFn,
    private readonly appUrl: string,
    private readonly senderName: string,
    private readonly db: Database,
    private readonly authSecret: string,
  ) {}

  async sendWorkspaceNotificationEmail(input: SendWorkspaceNotificationEmailInput): Promise<void> {
    const appUrl = normalizeBaseUrl(input.baseUrl) ?? this.appUrl;
    await sendWorkspaceNotificationEmail(
      {
        toEmail: input.toEmail,
        inviterName: input.inviterName,
        workspaceName: input.workspaceName,
        workspaceUrl: `${appUrl}/${input.workspaceHandle}`,
        appUrl,
        senderName: this.senderName,
      },
      this.sendEmail,
    );
  }

  async sendActivationEmail(input: SendActivationEmailInput): Promise<void> {
    const appUrl = normalizeBaseUrl(input.baseUrl) ?? this.appUrl;
    const email = input.toEmail.toLowerCase();
    const raw = await mintVerificationToken(
      this.db,
      email,
      new Date(Date.now() + ACTIVATION_TOKEN_TTL_MS),
      this.authSecret,
    );
    const passwordSetupEnabled = input.passwordSetupEnabled !== false;
    // With password auth off there is no create-password step to land on — and
    // `/change-password` posts to a `password-login` route that 404s — so the
    // link drops the invitee straight into workspace selection instead.
    const callbackUrl = passwordSetupEnabled ? '/change-password' : '/workspace-selection';
    const activationUrl = `${appUrl}/api/auth/callback/email?callbackUrl=${encodeURIComponent(
      callbackUrl,
    )}&token=${raw}&email=${encodeURIComponent(email)}`;
    await sendInviteSetupEmail(
      {
        toEmail: input.toEmail,
        ...(input.inviterName !== undefined ? { inviterName: input.inviterName } : {}),
        ...(input.workspaceName !== undefined ? { workspaceName: input.workspaceName } : {}),
        activationUrl,
        appUrl,
        senderName: this.senderName,
        passwordSetupEnabled,
      },
      this.sendEmail,
    );
  }
}

export function getPlatformServices(): PlatformServices {
  if (services) return services;

  // Fail fast if the encryption key is missing or malformed — better to crash here
  // than to boot successfully and fail opaquely mid-workflow.
  validateSecretsKey();

  const pg = getSharedPostgresClient().db;

  const processRepo: ProcessRepository = new PostgresProcessRepository(pg);
  const postgresInstanceRepo: PostgresProcessInstanceRepository =
    new PostgresProcessInstanceRepository(pg);
  // Indirect-namespace repos depend on postgresInstanceRepo for parent-run namespace
  // resolution inside the namespace-scoped read variants (ADR-0004 §"Storage-
  // layer filter, today").
  const auditRepo: AuditRepository = new PostgresAuditRepository(pg, postgresInstanceRepo);
  const agentEventRepo: AgentEventRepository = new PostgresAgentEventRepository(postgresInstanceRepo);
  const agentRunRepo: AgentRunRepository = new PostgresAgentRunRepository(pg, postgresInstanceRepo);
  const agentTrajectoryRepo: AgentTrajectoryRepository = new PostgresAgentTrajectoryRepository(pg);
  const scoreRepo: ScoreRepository = withScoreExport(new PostgresScoreRepository(pg), agentRunRepo, process.env);
  const evaluationRepo: EvaluationRepository = new PostgresEvaluationRepository(pg);
  const platformSettingsRepo: PlatformSettingsRepository = new PostgresPlatformSettingsRepository(pg);
  // Links in webhook events and task emails: the `platform.baseUrl` setting
  // first, then the env chain — the same order invite links resolve in.
  // A failed settings read falls back to the env chain rather than failing the
  // email or the event the link is for.
  const resolveAppBaseUrl = async (): Promise<string> => {
    try {
      return (await readConfiguredBaseUrl(platformSettingsRepo)) ?? resolveInviteAppUrl();
    } catch (err) {
      console.error('[platform-services] Reading platform.baseUrl failed; links use the env base URL:', err);
      return resolveInviteAppUrl();
    }
  };
  const webhookRepo: WebhookRepository = new PostgresWebhookRepository(pg);
  // Every task creation and run status change goes through these two, so
  // wrapping them here is what makes every code path emit its events.
  const { runs: instanceRepo, tasks: humanTaskRepo } = withWebhookEvents({
    runs: postgresInstanceRepo,
    tasks: new PostgresHumanTaskRepository(pg, postgresInstanceRepo),
    recorder: new WebhookEventRecorder(webhookRepo, postgresInstanceRepo, resolveAppBaseUrl),
    sendDue: (runId) => {
      drainWebhookDeliveries(webhookRepo, { runId }).catch((err: unknown) => {
        console.error(`[webhooks] Sending the deliveries of run '${runId}' failed; the heartbeat retries them:`, err);
      });
    },
  });
  const taskAttachmentRepo: TaskAttachmentRepository = new PostgresTaskAttachmentRepository(pg);
  const blobStore: BlobStore = new FilesystemBlobStore();
  const handoffRepo: HandoffRepository = new PostgresHandoffRepository(pg, postgresInstanceRepo);
  const agentDefinitionRepo: AgentDefinitionRepository = new PostgresAgentDefinitionRepository(pg);
  const coworkSessionRepo: CoworkSessionRepository =
    new PostgresCoworkSessionRepository(pg, postgresInstanceRepo);
  const triggerRepo: TriggerRepository = new PostgresTriggerRepository(pg);
  const toolCatalogRepo: ToolCatalogRepository = new PostgresToolCatalogRepository(pg);
  const skillRepo: SkillRepository = new PostgresSkillRepository(pg);
  const resourceShareRepo: ResourceShareRepository = new PostgresResourceShareRepository(pg);
  const imageCatalogRepo: ImageCatalogRepository = new PostgresImageCatalogRepository(pg);
  const namespaceRepo: NamespaceRepository = new PostgresNamespaceRepository(pg);
  const userProfileRepo: UserProfileRepository = new PostgresUserProfileRepository(pg);
  const assistantInstructionsRepo: WorkflowAssistantInstructionsRepository =
    new PostgresWorkflowAssistantInstructionsRepository(pg);
  const credentialsRepo: CredentialsRepository = new PostgresCredentialsRepository(pg);
  const personalAccessTokenRepo: PersonalAccessTokenRepository =
    new PostgresPersonalAccessTokenRepository(pg);
  const oauthProviderRepo: OAuthProviderRepository = new PostgresOAuthProviderRepository(pg);
  const agentOAuthTokenRepo: AgentOAuthTokenRepository =
    new PostgresAgentOAuthTokenRepository(pg);
  const modelRegistryRepo: ModelRegistryRepository = new PostgresModelRegistryRepository(pg);
  const secretsRepo: WorkflowSecretsRepository = new PostgresWorkflowSecretsRepository(pg);
  const namespaceSecretsRepo: NamespaceSecretsRepository =
    new PostgresNamespaceSecretsRepository(pg);
  const eventLog = new PostgresAgentEventLog(postgresInstanceRepo);

  const pluginRegistry = new PluginRegistry();

  const useMockAgent = process.env.MOCK_AGENT === 'true';
  if (useMockAgent) {
    console.log('[platform-services] MOCK_AGENT=true — using MockAgentPlugin');
  }
  pluginRegistry.register(
    'claude-code-agent',
    () => (useMockAgent ? new MockAgentPlugin() : new ClaudeCodeAgentPlugin()),
  );

  pluginRegistry.register('opencode-agent', () => new OpenCodeAgentPlugin());
  pluginRegistry.register('script-container', () => new ScriptContainerPlugin());
  pluginRegistry.register('databricks-job', () => new DatabricksJobPlugin());
  pluginRegistry.register('databricks-sql', () => new DatabricksSqlPlugin());

  const otelTracingOptions = {
    captureContent: process.env.MEDIFORCE_OTEL_CAPTURE_CONTENT === 'true',
  };

  const llmClient = new OpenRouterLlmClient(
    process.env.OPENROUTER_API_KEY ?? '',
    otelTracingOptions,
  );

  // Resolve the email provider once (shared with the NextAuth magic-link
  // provider). `null` means email is disabled; a misconfiguration throws.
  const resolvedEmail = resolveEmailSenderFromEnv();
  if (resolvedEmail === null) {
    console.log('[platform-services] MEDIFORCE_DISABLE_EMAIL=true — email handler and notifications disabled');
  } else {
    console.log(`[platform-services] Email provider: ${resolvedEmail.provider === 'mailgun' ? 'Mailgun' : 'SMTP'}`);
  }

  const emailSender: SendEmailFn | undefined = resolvedEmail?.send;
  const emailProviderInfo: EmailProviderInfo | null = resolvedEmail
    ? { provider: resolvedEmail.provider, configured: true, from: resolvedEmail.from }
    : null;

  const notificationService = emailSender
    ? new EmailNotificationService(emailSender, resolveAppBaseUrl)
    : undefined;
  // ADR-0002: reads the global `user_roles` + `auth_users` from Postgres
  // (off Firebase Auth) behind the same port. `getUsersByRole` targeting
  // depends on the one-time `seed-user-roles` having populated `user_roles`.
  // `lastSignInTime` comes from `auth_users.last_sign_in_at`, stamped by
  // `recordSignIn` on every successful sign-in.
  const userDirectoryService: UserDirectoryService = new PostgresUserDirectoryService(pg);

  const passwordAuthEnabled = isPasswordAuthEnabled(process.env.ENABLE_PASSWORD_AUTH);
  const autoJoinWorkspaces = parseAutoJoinWorkspaces(process.env.AUTO_JOIN_WORKSPACES);
  const driftSettings = parseDriftSettings(process.env.MEDIFORCE_DRIFT_WINDOW, process.env.MEDIFORCE_DRIFT_THRESHOLD);

  const engine = new WorkflowEngine(
    processRepo,
    instanceRepo,
    auditRepo,
    undefined,
    notificationService,
    humanTaskRepo,
    coworkSessionRepo,
    userDirectoryService,
  );

  const pluginRunner = new PluginRunner(eventLog);

  const agentRunner = new AgentRunner(
    instanceRepo,
    auditRepo,
    eventLog,
    agentRunRepo,
    otelTracingOptions,
    agentTrajectoryRepo,
  );

  const scriptStepExecutor = new ScriptStepExecutor(pluginRunner, agentRunRepo, agentTrajectoryRepo);
  const agentStepExecutor = new AgentStepExecutor(agentRunner);

  const manualTrigger = new ManualTrigger(engine, processRepo, triggerRepo);

  const actionRegistry = new ActionRegistry();
  actionRegistry.register('http', httpActionHandler);
  actionRegistry.register('reshape', reshapeActionHandler);
  const spawnRunKicker = createHttpSelfFetchRunKicker({
    // APP_BASE_URL, then NEXT_PUBLIC_APP_URL (dev:mock / e2e set only that),
    // then localhost — same chain as the attachment-download base URL, so a
    // self-fetch never dials a dead port. `||` treats empty-string as unset.
    baseUrl: () => process.env.APP_BASE_URL || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:9003',
    apiKey: () => process.env.PLATFORM_API_KEY ?? '',
  });
  const spawnActionHandler = createSpawnActionHandler(manualTrigger, processRepo, spawnRunKicker);
  actionRegistry.register('spawn', spawnActionHandler);
  actionRegistry.register('wait', waitActionHandler);
  actionRegistry.register('collect', createCollectActionHandler(instanceRepo));
  actionRegistry.register('run-workflow', createRunWorkflowActionHandler(spawnActionHandler));
  if (emailSender) {
    actionRegistry.register('email', createEmailActionHandler(emailSender));
  }

  const webhookRouter = new WebhookRouter(engine, processRepo, triggerRepo);

  // Seed-based invite (PLAN-0002 §3.1): pre-seeds `auth_users` + workspace
  // membership + global roles in Postgres. No temp password, no credentials
  // email — the invitee signs in later via Google (verified-email auto-link)
  // or by setting a password. `PostgresInviteService` structurally implements
  // the framework-free `InviteService` port handlers consume.
  const inviteService: InviteService = new PostgresInviteService(pg);
  // Join links (ADR-0021). Separate store from `inviteService` because the two
  // answer different questions — that seeds ONE known address, this hands a
  // room one secret — and they meet only at the moment a redemption calls
  // `seedInvite`.
  const joinLinkService: JoinLinkService = new PostgresJoinLinkService(pg);
  // Construction-time fallback app URL for invite/activation emails — used when
  // a send supplies no per-deployment `platform.baseUrl`. Resolves from the
  // canonical `APP_BASE_URL`/`NEXT_PUBLIC_APP_URL` vars (normalized), only
  // falling back to localhost in dev. See `resolveInviteAppUrl`.
  const inviteAppUrl = resolveInviteAppUrl();
  const senderName = resolvedEmail?.senderName ?? 'Mediforce';
  const inviteNotificationService = emailSender
    ? new EmailInviteNotificationService(
        emailSender,
        inviteAppUrl,
        senderName,
        getSharedPostgresClient().db,
        process.env.AUTH_SECRET ?? '',
      )
    : null;

  const dockerImages: DockerImagesService = isLocalAgentMode()
    ? new LocalDockerImagesService()
    : new ContainerWorkerDockerImagesService(
        process.env.CONTAINER_WORKER_URL ?? 'http://container-worker:3001',
        process.env.CONTAINER_WORKER_SECRET,
      );

  services = {
    engine,
    manualTrigger,
    cronTrigger: new CronTrigger(engine),
    webhookRouter,
    actionRegistry,
    agentRunner,
    scriptStepExecutor,
    agentStepExecutor,
    pluginRegistry,
    llmClient,
    processRepo,
    instanceRepo,
    auditRepo,
    agentEventRepo,
    agentRunRepo,
    agentTrajectoryRepo,
    scoreRepo,
    evaluationRepo,
    humanTaskRepo,
    taskAttachmentRepo,
    blobStore,
    handoffRepo,
    agentDefinitionRepo,
    coworkSessionRepo,
    triggerRepo,
    toolCatalogRepo,
    skillRepo,
    resourceShareRepo,
    imageCatalogRepo,
    namespaceRepo,
    userProfileRepo,
    assistantInstructionsRepo,
    credentialsRepo,
    personalAccessTokenRepo,
    webhookRepo,
    oauthProviderRepo,
    agentOAuthTokenRepo,
    modelRegistryRepo,
    platformSettingsRepo,
    secretsRepo,
    namespaceSecretsRepo,
    inviteService,
    joinLinkService,
    inviteNotificationService,
    emailProviderInfo,
    dockerImages,
    userDirectory: userDirectoryService,
    passwordAuthEnabled,
    autoJoinWorkspaces,
    driftSettings,
  };

  if (!seedingStarted) {
    seedingStarted = true;
    seedBuiltinAgentDefinitions(agentDefinitionRepo, modelRegistryRepo).catch((err) => {
      console.error('[platform-services] Failed to seed built-in agent definitions:', err);
    });
    seedBuiltinToolCatalog(toolCatalogRepo).catch((err) => {
      console.error('[platform-services] Failed to seed built-in tool catalog:', err);
    });
    syncRegistryIfStale(modelRegistryRepo, { auditRepo }).catch((err) => {
      console.error('[platform-services] Model registry sync failed:', err);
    });
  }

  return services;
}
