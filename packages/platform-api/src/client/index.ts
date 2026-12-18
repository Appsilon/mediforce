import {
  ListTasksInputSchema,
  ListTasksOutputSchema,
  GetTaskInputSchema,
  GetTaskOutputSchema,
  GetTaskContextInputSchema,
  GetTaskContextOutputSchema,
  RegisterWorkflowInputSchema,
  RegisterWorkflowOutputSchema,
  ImportWorkflowOutputSchema,
  AskWorkflowAssistantInputSchema,
  PlanWorkflowBuildInputSchema,
  PlanWorkflowBuildOutputSchema,
  AskWorkflowAssistantOutputSchema,
  type AskWorkflowAssistantInput,
  type AskWorkflowAssistantOutput,
  type PlanWorkflowBuildInput,
  type PlanWorkflowBuildOutput,
  GetAssistantInstructionsInputSchema,
  GetAssistantInstructionsOutputSchema,
  SetAssistantInstructionsInputSchema,
  SetAssistantInstructionsOutputSchema,
  type GetAssistantInstructionsInput,
  type GetAssistantInstructionsOutput,
  type SetAssistantInstructionsInput,
  type SetAssistantInstructionsOutput,
  ListAssistantConversationsInputSchema,
  ListAssistantConversationsOutputSchema,
  AssistantConversationRefSchema,
  GetAssistantConversationOutputSchema,
  DeleteAssistantConversationOutputSchema,
  LinkAssistantConversationInputSchema,
  LinkAssistantConversationOutputSchema,
  type ListAssistantConversationsInput,
  type ListAssistantConversationsOutput,
  type AssistantConversationRef,
  type GetAssistantConversationOutput,
  type DeleteAssistantConversationOutput,
  type LinkAssistantConversationInput,
  type LinkAssistantConversationOutput,
  ValidateWorkflowOutputSchema,
  GetWorkflowSchemaOutputSchema,
  ListWorkflowsInputSchema,
  ListWorkflowsOutputSchema,
  GetWorkflowInputSchema,
  BrowseDraftRepoInputSchema,
  BrowseDraftRepoOutputSchema,
  PreviewRepoFilesInputSchema,
  PreviewRepoFilesOutputSchema,
  GetWorkflowOutputSchema,
  ListWorkflowVersionsInputSchema,
  ListWorkflowVersionsOutputSchema,
  GetRunInputSchema,
  GetRunOutputSchema,
  StartRunInputSchema,
  StartRunOutputSchema,
  ListRunsInputSchema,
  ListRunsOutputSchema,
  ListRunsPageClientInputSchema,
  ListRunsPageOutputSchema,
  GetWorkflowStatusCountsClientInputSchema,
  GetWorkflowStatusCountsOutputSchema,
  ListRunNamesInputSchema,
  ListRunNamesOutputSchema,
  ListRunOutputFilesInputSchema,
  ListRunOutputFilesOutputSchema,
  DownloadRunOutputFileInputSchema,
  runOutputFileUrlPath,
  DownloadOutputFilesArchiveInputSchema,
  ArchiveVersionInputSchema,
  ArchiveVersionOutputSchema,
  ArchiveAllInputSchema,
  ArchiveAllOutputSchema,
  SetVisibilityInputSchema,
  SetVisibilityOutputSchema,
  GetWorkflowAccessInputSchema,
  GetWorkflowAccessOutputSchema,
  SetWorkflowAccessInputSchema,
  SetWorkflowAccessOutputSchema,
  CopyWorkflowInputSchema,
  CopyWorkflowOutputSchema,
  SetDefaultVersionInputSchema,
  SetDefaultVersionOutputSchema,
  DeleteWorkflowInputSchema,
  DeleteWorkflowOutputSchema,
  GetWorkflowRunCountInputSchema,
  GetWorkflowRunCountOutputSchema,
  TransferWorkflowInputSchema,
  TransferWorkflowOutputSchema,
  ImportWorkflowInputSchema,
  GetManifestInputSchema,
  GetManifestOutputSchema,
  ListTriggersInputSchema,
  ListTriggersOutputSchema,
  CreateTriggerInputSchema,
  CreateTriggerOutputSchema,
  UpdateTriggerInputSchema,
  UpdateTriggerOutputSchema,
  SetTriggerEnabledInputSchema,
  SetTriggerEnabledOutputSchema,
  DeleteTriggerInputSchema,
  DeleteTriggerOutputSchema,
  ExportTriggersInputSchema,
  ExportTriggersOutputSchema,
  ImportTriggersInputSchema,
  ImportTriggersOutputSchema,
  DockerInfoResponseSchema,
  OpenRouterCreditsInputSchema,
  OpenRouterCreditsOutputSchema,
  ListAgentsInputSchema,
  ListAgentsOutputSchema,
  GetAgentInputSchema,
  GetAgentOutputSchema,
  DeleteAgentInputSchema,
  DeleteAgentOutputSchema,
  UpdateAgentInputSchema,
  UpdateAgentBodySchema,
  UpdateAgentOutputSchema,
  CreateAgentInputSchema,
  CreateAgentOutputSchema,
  UpsertAgentMcpBindingInputSchema,
  UpsertAgentMcpBindingOutputSchema,
  DeleteAgentMcpBindingInputSchema,
  DeleteAgentMcpBindingOutputSchema,
  ListAgentMcpBindingsInputSchema,
  ListAgentMcpBindingsOutputSchema,
  ListAgentVersionsInputSchema,
  ListAgentVersionsOutputSchema,
  ListAgentOAuthTokensInputSchema,
  ListAgentOAuthTokensOutputSchema,
  GetAgentOAuthTokenInputSchema,
  GetAgentOAuthTokenOutputSchema,
  DeleteAgentOAuthTokenInputSchema,
  DeleteAgentOAuthTokenOutputSchema,
  SetSecretInputSchema,
  SetSecretOutputSchema,
  ListSecretKeysInputSchema,
  ListSecretKeysOutputSchema,
  DeleteSecretInputSchema,
  DeleteSecretOutputSchema,
  GetWorkspaceSecretPreviewsInputSchema,
  GetWorkspaceSecretPreviewsOutputSchema,
  ListWorkflowSecretKeysBatchInputSchema,
  ListWorkflowSecretKeysBatchOutputSchema,
  GetWorkflowSecretsFullInputSchema,
  GetWorkflowSecretsFullOutputSchema,
  SaveWorkflowSecretsInputSchema,
  SaveWorkflowSecretsOutputSchema,
  GetProcessInputSchema,
  GetProcessOutputSchema,
  ListAuditEventsInputSchema,
  ListAuditEventsOutputSchema,
  ListNamespaceAuditEventsInputSchema,
  ListNamespaceAuditEventsOutputSchema,
  ListAgentEventsInputSchema,
  ListAgentEventsOutputSchema,
  GetProcessStepsInputSchema,
  GetProcessStepsOutputSchema,
  GetCoworkSessionInputSchema,
  GetCoworkSessionOutputSchema,
  GetCoworkSessionByInstanceInputSchema,
  GetCoworkSessionByInstanceOutputSchema,
  ListCoworkSessionsInputSchema,
  ListCoworkSessionsOutputSchema,
  ChatCoworkSessionInputSchema,
  ChatCoworkSessionOutputSchema,
  FinalizeCoworkSessionInputSchema,
  FinalizeCoworkSessionOutputSchema,
  CreateVoiceEphemeralKeyInputSchema,
  CreateVoiceEphemeralKeyOutputSchema,
  SynthesizeVoiceArtifactInputSchema,
  SynthesizeVoiceArtifactOutputSchema,
  ListPluginsOutputSchema,
  GetCapabilitiesOutputSchema,
  ClaimTaskInputSchema,
  ClaimTaskOutputSchema,
  RecordTaskViewedInputSchema,
  RecordTaskViewedOutputSchema,
  CompleteTaskInputSchema,
  CompleteTaskOutputSchema,
  ListAttachmentsInputSchema,
  ListAttachmentsOutputSchema,
  UploadAttachmentOutputSchema,
  DeleteAttachmentInputSchema,
  DeleteAttachmentOutputSchema,
  type ListAttachmentsInput,
  type ListAttachmentsOutput,
  type UploadAttachmentOutput,
  type DeleteAttachmentInput,
  type DeleteAttachmentOutput,
  CancelRunInputSchema,
  CancelRunOutputSchema,
  ResumeRunInputSchema,
  ResumeRunOutputSchema,
  RetryStepInputSchema,
  RetryStepOutputSchema,
  ArchiveRunInputSchema,
  ArchiveRunOutputSchema,
  BulkRunInputSchema,
  BulkRunOutputSchema,
  HeartbeatInputSchema,
  HeartbeatOutputSchema,
  ListOAuthProvidersInputSchema,
  ListOAuthProvidersOutputSchema,
  GetOAuthProviderInputSchema,
  GetOAuthProviderOutputSchema,
  CreateOAuthProviderInputApiSchema,
  CreateOAuthProviderOutputSchema,
  UpdateOAuthProviderInputApiSchema,
  UpdateOAuthProviderOutputSchema,
  DeleteOAuthProviderInputSchema,
  DeleteOAuthProviderOutputSchema,
  ListToolCatalogEntriesInputSchema,
  ListToolCatalogEntriesOutputSchema,
  GetToolCatalogEntryInputSchema,
  GetToolCatalogEntryOutputSchema,
  CreateToolCatalogEntryInputApiSchema,
  CreateToolCatalogEntryOutputSchema,
  UpdateToolCatalogEntryInputApiSchema,
  UpdateToolCatalogEntryOutputSchema,
  DeleteToolCatalogEntryInputSchema,
  DeleteToolCatalogEntryOutputSchema,
  ListSkillsInputSchema,
  ListSkillsOutputSchema,
  GetSkillInputSchema,
  GetSkillOutputSchema,
  CreateSkillInputSchema,
  CreateSkillOutputSchema,
  UpdateSkillInputSchema,
  UpdateSkillOutputSchema,
  DeleteSkillInputSchema,
  DeleteSkillOutputSchema,
  ImportSkillsInputSchema,
  ImportSkillsOutputSchema,
  ShareSkillInputSchema,
  ShareSkillOutputSchema,
  UnshareSkillInputSchema,
  UnshareSkillOutputSchema,
  ListSkillSharesInputSchema,
  ListSkillSharesOutputSchema,
  ShareAgentInputSchema,
  ShareAgentOutputSchema,
  UnshareAgentInputSchema,
  UnshareAgentOutputSchema,
  ListAgentSharesInputSchema,
  ListAgentSharesOutputSchema,
  DiscoverMcpToolsInputApiSchema,
  DiscoverMcpToolsOutputSchema,
  ListImageCatalogEntriesInputSchema,
  ListImageCatalogEntriesOutputSchema,
  GetImageCatalogEntryInputSchema,
  GetImageCatalogEntryOutputSchema,
  CreateImageCatalogEntryInputApiSchema,
  CreateImageCatalogEntryOutputSchema,
  UpdateImageCatalogEntryInputApiSchema,
  UpdateImageCatalogEntryOutputSchema,
  BuildImageCatalogVersionInputSchema,
  BuildImageCatalogVersionOutputSchema,
  UploadImageCatalogVersionInputSchema,
  UploadImageCatalogVersionOutputSchema,
  PublishImageCatalogVersionInputSchema,
  PublishImageCatalogVersionOutputSchema,
  PullImageCatalogVersionInputSchema,
  PullImageCatalogVersionOutputSchema,
  SeedImageCatalogEntriesInputSchema,
  CheckImageCommandInputSchema,
  CheckImageCommandOutputSchema,
  SeedImageCatalogEntriesOutputSchema,
  DeleteImageCatalogEntryInputSchema,
  DeleteImageCatalogEntryOutputSchema,
  ListNamespaceMembersInputSchema,
  ListNamespaceMembersOutputSchema,
  InviteUserInputSchema,
  InviteUserOutputSchema,
  ResendInviteInputSchema,
  ResendInviteOutputSchema,
  GetMeInputSchema,
  GetMeOutputSchema,
  ClearMustChangePasswordInputSchema,
  ClearMustChangePasswordOutputSchema,
  SetPasswordInputSchema,
  SetPasswordOutputSchema,
  GetNamespaceInputSchema,
  GetNamespaceOutputSchema,
  CreateNamespaceInputSchema,
  CreateNamespaceOutputSchema,
  UpdateNamespaceInputSchema,
  UpdateNamespaceBodySchema,
  UpdateNamespaceOutputSchema,
  DeleteNamespaceInputSchema,
  DeleteNamespaceOutputSchema,
  ResetNamespaceInputSchema,
  ResetNamespaceOutputSchema,
  LeaveNamespaceInputSchema,
  LeaveNamespaceOutputSchema,
  RemoveNamespaceMemberInputSchema,
  RemoveNamespaceMemberOutputSchema,
  UpdateNamespaceMemberRoleInputSchema,
  UpdateNamespaceMemberRoleBodySchema,
  UpdateNamespaceMemberRoleOutputSchema,
  SetMyModelSettingsInputSchema,
  SetMyModelSettingsBodySchema,
  SetMyModelSettingsOutputSchema,
  SetNamespaceMemberRolesInputSchema,
  SetNamespaceMemberRolesBodySchema,
  SetNamespaceMemberRolesOutputSchema,
  type ListNamespaceMembersInput,
  type ListNamespaceMembersOutput,
  type InviteUserInput,
  type InviteUserOutput,
  type ResendInviteInput,
  type ResendInviteOutput,
  type GetMeInput,
  type GetMeOutput,
  type ClearMustChangePasswordInput,
  type ClearMustChangePasswordOutput,
  type SetPasswordInput,
  type SetPasswordOutput,
  type GetNamespaceInput,
  type GetNamespaceOutput,
  type CreateNamespaceInput,
  type CreateNamespaceOutput,
  type UpdateNamespaceInput,
  type UpdateNamespaceOutput,
  type DeleteNamespaceInput,
  type DeleteNamespaceOutput,
  type ResetNamespaceInput,
  type ResetNamespaceOutput,
  type LeaveNamespaceInput,
  type LeaveNamespaceOutput,
  type RemoveNamespaceMemberInput,
  type RemoveNamespaceMemberOutput,
  type UpdateNamespaceMemberRoleInput,
  type UpdateNamespaceMemberRoleOutput,
  type SetMyModelSettingsInput,
  type SetMyModelSettingsOutput,
  type SetNamespaceMemberRolesInput,
  type SetNamespaceMemberRolesOutput,
  DeleteDockerImageInputSchema,
  DeleteDockerImageOutputSchema,
  type DeleteDockerImageInput,
  type DeleteDockerImageOutput,
  PruneDockerImagesInputSchema,
  PruneDockerImagesOutputSchema,
  type PruneDockerImagesBody,
  type PruneDockerImagesOutput,
  type ListOAuthProvidersInput,
  type ListOAuthProvidersOutput,
  type GetOAuthProviderInput,
  type GetOAuthProviderOutput,
  type CreateOAuthProviderInputApi,
  type CreateOAuthProviderOutput,
  type UpdateOAuthProviderInputApi,
  type UpdateOAuthProviderOutput,
  type DeleteOAuthProviderInput,
  type DeleteOAuthProviderOutput,
  type ListToolCatalogEntriesInput,
  type ListToolCatalogEntriesOutput,
  type GetToolCatalogEntryInput,
  type GetToolCatalogEntryOutput,
  type CreateToolCatalogEntryInputApi,
  type CreateToolCatalogEntryOutput,
  type UpdateToolCatalogEntryInputApi,
  type UpdateToolCatalogEntryOutput,
  type DeleteToolCatalogEntryInput,
  type DeleteToolCatalogEntryOutput,
  type ListSkillsInput,
  type ListSkillsOutput,
  type GetSkillInput,
  type GetSkillOutput,
  type CreateSkillInput,
  type CreateSkillOutput,
  type UpdateSkillInput,
  type UpdateSkillOutput,
  type DeleteSkillInput,
  type DeleteSkillOutput,
  type ImportSkillsInput,
  type ImportSkillsOutput,
  type ShareSkillInput,
  type ShareSkillOutput,
  type UnshareSkillInput,
  type UnshareSkillOutput,
  type ListSkillSharesInput,
  type ListSkillSharesOutput,
  type ShareAgentInput,
  type ShareAgentOutput,
  type UnshareAgentInput,
  type UnshareAgentOutput,
  type ListAgentSharesInput,
  type ListAgentSharesOutput,
  type DiscoverMcpToolsInputApi,
  type DiscoverMcpToolsOutput,
  type ListImageCatalogEntriesInput,
  type ListImageCatalogEntriesOutput,
  type GetImageCatalogEntryInput,
  type GetImageCatalogEntryOutput,
  type CreateImageCatalogEntryInputApi,
  type CreateImageCatalogEntryOutput,
  type UpdateImageCatalogEntryInputApi,
  type UpdateImageCatalogEntryOutput,
  type BuildImageCatalogVersionInput,
  type BuildImageCatalogVersionOutput,
  type UploadImageCatalogVersionInput,
  type UploadImageCatalogVersionOutput,
  type PublishImageCatalogVersionInput,
  type PublishImageCatalogVersionOutput,
  type PullImageCatalogVersionInput,
  type PullImageCatalogVersionOutput,
  type SeedImageCatalogEntriesInput,
  type CheckImageCommandInput,
  type CheckImageCommandOutput,
  type SeedImageCatalogEntriesOutput,
  type DeleteImageCatalogEntryInput,
  type DeleteImageCatalogEntryOutput,
  type ListTasksInput,
  type ListTasksOutput,
  type GetTaskInput,
  type GetTaskOutput,
  type GetTaskContextInput,
  type GetTaskContextOutput,
  type ClaimTaskInput,
  type ClaimTaskOutput,
  type RecordTaskViewedInput,
  type RecordTaskViewedOutput,
  type CompleteTaskInput,
  type CompleteTaskOutput,
  type RegisterWorkflowBody,
  type RegisterWorkflowOutput,
  type RegisterWorkflowOptions,
  type ValidateWorkflowInput,
  type ValidateWorkflowOutput,
  type GetWorkflowSchemaOutput,
  type ListWorkflowsRequest,
  type ListWorkflowsOutput,
  type GetWorkflowInput,
  type BrowseDraftRepoInput,
  type BrowseDraftRepoOutput,
  type PreviewRepoFilesInput,
  type PreviewRepoFilesOutput,
  type GetWorkflowOutput,
  type ListWorkflowVersionsInput,
  type ListWorkflowVersionsOutput,
  type ArchiveVersionInput,
  type ArchiveVersionOutput,
  type ArchiveAllInput,
  type ArchiveAllOutput,
  type SetVisibilityInput,
  type SetVisibilityOutput,
  type GetWorkflowAccessInput,
  type GetWorkflowAccessOutput,
  type SetWorkflowAccessInput,
  type SetWorkflowAccessOutput,
  type CopyWorkflowInput,
  type CopyWorkflowOutput,
  type CopyWorkflowOptions,
  type SetDefaultVersionInput,
  type SetDefaultVersionOutput,
  type DeleteWorkflowInput,
  type DeleteWorkflowOutput,
  type GetWorkflowRunCountInput,
  type GetWorkflowRunCountOutput,
  type TransferWorkflowInput,
  type TransferWorkflowOutput,
  type ImportWorkflowInput,
  type ImportWorkflowOutput,
  type GetManifestInput,
  type GetManifestOutput,
  type ListTriggersInput,
  type ListTriggersOutput,
  type CreateTriggerInput,
  type CreateTriggerOutput,
  type UpdateTriggerInput,
  type UpdateTriggerOutput,
  type SetTriggerEnabledInput,
  type SetTriggerEnabledOutput,
  type DeleteTriggerInput,
  type DeleteTriggerOutput,
  type ExportTriggersInput,
  type ExportTriggersOutput,
  type ImportTriggersInput,
  type ImportTriggersOutput,
  type GetRunInput,
  type GetRunOutput,
  type StartRunInput,
  type StartRunOutput,
  type ListRunsInput,
  type ListRunsOutput,
  type ListRunsPageInput,
  type ListRunsPageOutput,
  type GetWorkflowStatusCountsInput,
  type GetWorkflowStatusCountsOutput,
  type ListRunNamesInput,
  type ListRunNamesOutput,
  type ListRunOutputFilesInput,
  type ListRunOutputFilesOutput,
  type DownloadRunOutputFileInput,
  type DownloadOutputFilesArchiveInput,
  type DockerInfoResponse,
  type OpenRouterCreditsInput,
  type OpenRouterCreditsOutput,
  type ListAgentsInput,
  type ListAgentsOutput,
  type GetAgentInput,
  type GetAgentOutput,
  type DeleteAgentInput,
  type DeleteAgentOutput,
  type UpdateAgentInput,
  type UpdateAgentBody,
  type UpdateAgentOutput,
  type CreateAgentBody,
  type CreateAgentOutput,
  type UpsertAgentMcpBindingInput,
  type UpsertAgentMcpBindingOutput,
  type DeleteAgentMcpBindingInput,
  type DeleteAgentMcpBindingOutput,
  type ListAgentMcpBindingsInput,
  type ListAgentVersionsInput,
  type ListAgentVersionsOutput,
  type ListAgentMcpBindingsOutput,
  type ListAgentOAuthTokensInput,
  type ListAgentOAuthTokensOutput,
  type GetAgentOAuthTokenInput,
  type GetAgentOAuthTokenOutput,
  type DeleteAgentOAuthTokenInput,
  type DeleteAgentOAuthTokenOutput,
  type SetSecretInput,
  type SetSecretOutput,
  type ListSecretKeysInput,
  type ListSecretKeysOutput,
  type DeleteSecretInput,
  type DeleteSecretOutput,
  type GetWorkspaceSecretPreviewsInput,
  type GetWorkspaceSecretPreviewsOutput,
  type ListWorkflowSecretKeysBatchInput,
  type ListWorkflowSecretKeysBatchOutput,
  type GetWorkflowSecretsFullInput,
  type GetWorkflowSecretsFullOutput,
  type SaveWorkflowSecretsInput,
  type SaveWorkflowSecretsOutput,
  ListModelsInputSchema,
  ListModelsOutputSchema,
  GetModelInputSchema,
  GetModelOutputSchema,
  SyncModelsOutputSchema,
  ValidateModelsInputSchema,
  ValidateModelsOutputSchema,
  type ListModelsInput,
  type ListModelsOutput,
  type GetModelInput,
  type GetModelOutput,
  type SyncModelsOutput,
  type ValidateModelsInput,
  type ValidateModelsOutput,
  type GetProcessInput,
  type GetProcessOutput,
  type ListAuditEventsInput,
  type ListAuditEventsOutput,
  type ListNamespaceAuditEventsInput,
  type ListNamespaceAuditEventsOutput,
  type ListAgentEventsInput,
  type ListAgentEventsOutput,
  type GetProcessStepsInput,
  type GetProcessStepsOutput,
  type CancelRunInput,
  type CancelRunOutput,
  type ResumeRunInput,
  type ResumeRunOutput,
  type RetryStepInput,
  type RetryStepOutput,
  type ArchiveRunInput,
  type ArchiveRunOutput,
  type BulkRunInput,
  type BulkRunOutput,
  type HeartbeatInput,
  type HeartbeatOutput,
  type GetCoworkSessionInput,
  type GetCoworkSessionOutput,
  type GetCoworkSessionByInstanceInput,
  type GetCoworkSessionByInstanceOutput,
  type ListCoworkSessionsInput,
  type ListCoworkSessionsOutput,
  type ChatCoworkSessionInput,
  type ChatCoworkSessionOutput,
  type FinalizeCoworkSessionInput,
  type FinalizeCoworkSessionOutput,
  type CreateVoiceEphemeralKeyInput,
  type CreateVoiceEphemeralKeyOutput,
  type SynthesizeVoiceArtifactInput,
  type SynthesizeVoiceArtifactOutput,
  type ListPluginsOutput,
  type GetCapabilitiesOutput,
  ListAgentRunsInputSchema,
  ListAgentRunsOutputSchema,
  GetAgentRunInputSchema,
  GetAgentRunOutputSchema,
  GetAgentRunCardStatusCountsInputSchema,
  GetAgentRunCardStatusCountsOutputSchema,
  type ListAgentRunsInput,
  type ListAgentRunsOutput,
  type GetAgentRunInput,
  type GetAgentRunOutput,
  type GetAgentRunCardStatusCountsInput,
  type GetAgentRunCardStatusCountsOutput,
  GetAgentTrajectoryInputSchema,
  GetAgentTrajectoryOutputSchema,
  type GetAgentTrajectoryInput,
  type GetAgentTrajectoryOutput,
  ListScoresInputSchema,
  ListScoresOutputSchema,
  type ListScoresInput,
  type ListScoresOutput,
  MonitoringSummaryInputSchema,
  GetMonitoringSummaryOutputSchema,
  type MonitoringSummaryInput,
  type GetMonitoringSummaryOutput,
  GetConfigInputSchema,
  GetConfigOutputSchema,
  GetConfigByPrefixInputSchema,
  GetConfigByPrefixOutputSchema,
  SetConfigInputSchema,
  SetConfigOutputSchema,
  TestWebhookOutputSchema,
  type GetConfigOutput,
  type GetConfigByPrefixOutput,
  type SetConfigOutput,
  type TestWebhookOutput,
  GetEmailStatusOutputSchema,
  type GetEmailStatusOutput,
  DeploymentAdminEmailBodySchema,
  ListDeploymentAdminsOutputSchema,
  SetDeploymentAdminOutputSchema,
  type DeploymentAdminEmailBody,
  type ListDeploymentAdminsOutput,
  type SetDeploymentAdminOutput,
  CreateJoinLinkInputSchema,
  CreateJoinLinkOutputSchema,
  ListJoinLinksInputSchema,
  ListJoinLinksOutputSchema,
  RevokeJoinLinkInputSchema,
  RevokeJoinLinkOutputSchema,
  type CreateJoinLinkInput,
  type CreateJoinLinkOutput,
  type ListJoinLinksInput,
  type ListJoinLinksOutput,
  type RevokeJoinLinkInput,
  type RevokeJoinLinkOutput,
  CreatePersonalAccessTokenInputSchema,
  CreatePersonalAccessTokenOutputSchema,
  ListPersonalAccessTokensInputSchema,
  ListPersonalAccessTokensOutputSchema,
  RevokePersonalAccessTokenInputSchema,
  RevokePersonalAccessTokenOutputSchema,
  type CreatePersonalAccessTokenInput,
  type CreatePersonalAccessTokenOutput,
  type ListPersonalAccessTokensInput,
  type ListPersonalAccessTokensOutput,
  type RevokePersonalAccessTokenInput,
  type RevokePersonalAccessTokenOutput,
  ListWebhookSubscriptionsInputSchema,
  ListWebhookSubscriptionsOutputSchema,
  CreateWebhookSubscriptionInputSchema,
  CreateWebhookSubscriptionOutputSchema,
  UpdateWebhookSubscriptionInputSchema,
  UpdateWebhookSubscriptionOutputSchema,
  DeleteWebhookSubscriptionInputSchema,
  DeleteWebhookSubscriptionOutputSchema,
  TestWebhookSubscriptionInputSchema,
  TestWebhookSubscriptionOutputSchema,
  ListWebhookDeliveriesInputSchema,
  ListWebhookDeliveriesOutputSchema,
  type ListWebhookSubscriptionsInput,
  type ListWebhookSubscriptionsOutput,
  type CreateWebhookSubscriptionInput,
  type CreateWebhookSubscriptionOutput,
  type UpdateWebhookSubscriptionInput,
  type UpdateWebhookSubscriptionOutput,
  type DeleteWebhookSubscriptionInput,
  type DeleteWebhookSubscriptionOutput,
  type TestWebhookSubscriptionInput,
  type TestWebhookSubscriptionOutput,
  type ListWebhookDeliveriesInput,
  type ListWebhookDeliveriesOutput,
} from '../contract/index';
import {
  AddEvaluatorVersionInputSchema,
  ApproveEvaluatorSourceInputSchema,
  ArchiveEvalCaseInputSchema,
  UpdateEvalCaseInputSchema,
  GetAgentRunIoInputSchema,
  GetAgentRunIoOutputSchema,
  ArchiveEvaluatorInputSchema,
  SetEvaluatorProductionInputSchema,
  CreateEvalCaseFromAgentRunInputSchema,
  CreatePerturbedEvalCaseInputSchema,
  CreateEvalCaseInputSchema,
  CreateEvaluatorInputSchema,
  EvalCaseOutputSchema,
  EvaluatorOutputSchema,
  SaveEvalDatasetInputSchema,
  SaveEvalDatasetOutputSchema,
  GetEvaluationBriefInputSchema,
  GetEvaluationBriefOutputSchema,
  GetAcceptanceCriteriaInputSchema,
  GetAcceptanceCriteriaOutputSchema,
  SetAcceptanceCriteriaInputSchema,
  SetAcceptanceCriteriaOutputSchema,
  GetStepQualificationInputSchema,
  GetStepQualificationOutputSchema,
  ListAgentValidationsInputSchema,
  ListAgentValidationsOutputSchema,
  GetWorkflowValidationInputSchema,
  GetWorkflowValidationOutputSchema,
  SignStepQualificationInputSchema,
  SignStepQualificationOutputSchema,
  GetStepDriftInputSchema,
  GetStepDriftOutputSchema,
  GetEvaluatorInputSchema,
  GetMcpEvalPolicyInputSchema,
  GetMcpEvalPolicyOutputSchema,
  ListEvalCasesInputSchema,
  ListEvalCasesOutputSchema,
  ListEvalDatasetsInputSchema,
  ListEvalDatasetsOutputSchema,
  ListEvaluatorsInputSchema,
  ListEvaluatorsOutputSchema,
  ListAgentProductionRunsInputSchema,
  ListAgentProductionRunsOutputSchema,
  ListStepAgentRunsInputSchema,
  ListStepAgentRunsOutputSchema,
  PreviewEvaluatorInputSchema,
  PreviewEvaluatorOutputSchema,
  SetEvaluationBriefInputSchema,
  SetEvaluationBriefOutputSchema,
  SetMcpEvalPolicyInputSchema,
  SetMcpEvalPolicyOutputSchema,
  type AddEvaluatorVersionInput,
  type ApproveEvaluatorSourceInput,
  type ArchiveEvalCaseInput,
  type UpdateEvalCaseInput,
  type GetAgentRunIoInput,
  type GetAgentRunIoOutput,
  type ArchiveEvaluatorInput,
  type SetEvaluatorProductionInput,
  type CreateEvalCaseFromAgentRunInput,
  type CreatePerturbedEvalCaseInput,
  type CreateEvalCaseInput,
  type CreateEvaluatorInput,
  type EvalCaseOutput,
  type EvaluatorOutput,
  type SaveEvalDatasetInput,
  type SaveEvalDatasetOutput,
  type GetEvaluationBriefInput,
  type GetEvaluationBriefOutput,
  type GetAcceptanceCriteriaInput,
  type GetAcceptanceCriteriaOutput,
  type SetAcceptanceCriteriaInput,
  type SetAcceptanceCriteriaOutput,
  type GetStepQualificationInput,
  type GetStepQualificationOutput,
  type ListAgentValidationsInput,
  type ListAgentValidationsOutput,
  type GetWorkflowValidationInput,
  type GetWorkflowValidationOutput,
  type SignStepQualificationInput,
  type SignStepQualificationOutput,
  type GetStepDriftInput,
  type GetStepDriftOutput,
  type GetEvaluatorInput,
  type GetMcpEvalPolicyInput,
  type GetMcpEvalPolicyOutput,
  type ListEvalCasesInput,
  type ListEvalCasesOutput,
  type ListEvalDatasetsInput,
  type ListEvalDatasetsOutput,
  type ListEvaluatorsInput,
  type ListEvaluatorsOutput,
  type ListAgentProductionRunsInput,
  type ListAgentProductionRunsOutput,
  type ListStepAgentRunsInput,
  type ListStepAgentRunsOutput,
  type PreviewEvaluatorInput,
  type PreviewEvaluatorOutput,
  type SetEvaluationBriefInput,
  type SetEvaluationBriefOutput,
  type SetMcpEvalPolicyInput,
  type SetMcpEvalPolicyOutput,
  EstimateEvalRunInputSchema,
  EstimateEvalRunOutputSchema,
  PrepareEvalRunInputSchema,
  StartEvalRunInputSchema,
  GetEvalRunInputSchema,
  CancelEvalRunInputSchema,
  EvalRunOutputSchema,
  PrepareComparisonInputSchema,
  StartComparisonInputSchema,
  GetComparisonInputSchema,
  CancelComparisonInputSchema,
  ListComparisonsInputSchema,
  ComparisonOutputSchema,
  ListComparisonsOutputSchema,
  ApplyVariantInputSchema,
  ApplyVariantOutputSchema,
  type ApplyVariantInput,
  type ApplyVariantOutput,
  ListEvalRunsInputSchema,
  ListEvalRunsOutputSchema,
  type EstimateEvalRunInput,
  type EstimateEvalRunOutput,
  type PrepareEvalRunInput,
  type StartEvalRunInput,
  type GetEvalRunInput,
  type CancelEvalRunInput,
  type EvalRunOutput,
  type PrepareComparisonInput,
  type StartComparisonInput,
  type GetComparisonInput,
  type CancelComparisonInput,
  type ListComparisonsInput,
  type ComparisonOutput,
  type ListComparisonsOutput,
  type ListEvalRunsInput,
  type ListEvalRunsOutput,
  GetEvalRunFailuresInputSchema,
  GetEvalRunFailuresOutputSchema,
  GetEvalTrialInputSchema,
  GetEvalTrialOutputSchema,
  ReviewJudgeVerdictInputSchema,
  ReviewJudgeVerdictOutputSchema,
  type GetEvalRunFailuresInput,
  type GetEvalRunFailuresOutput,
  type GetEvalTrialInput,
  type GetEvalTrialOutput,
  type ReviewJudgeVerdictInput,
  type ReviewJudgeVerdictOutput,
} from '../contract/evaluation';
import {
  AskEvaluationAssistantInputSchema,
  AskEvaluationAssistantOutputSchema,
  EvaluationAssistantProgressSchema,
  type AskEvaluationAssistantInput,
  type AskEvaluationAssistantOutput,
  type EvaluationAssistantProgress,
} from '../contract/evaluation-assistant';
import {
  AskAgentAssistantInputSchema,
  AskAgentAssistantOutputSchema,
  AgentAssistantProgressSchema,
  type AskAgentAssistantInput,
  type AskAgentAssistantOutput,
  type AgentAssistantProgress,
} from '../contract/agent-assistant';
import {
  GetWorkflowMonitoringStatsInputSchema,
  GetWorkflowMonitoringStatsOutputSchema,
  GetWorkflowMonitoringTimelineInputSchema,
  GetWorkflowMonitoringTimelineOutputSchema,
  GetWorkflowMonitoringRunsInputSchema,
  GetWorkflowMonitoringRunsOutputSchema,
  AskWorkflowMonitoringAssistantInputSchema,
  AskWorkflowMonitoringAssistantOutputSchema,
  WorkflowMonitoringAssistantProgressSchema,
  type GetWorkflowMonitoringStatsInput,
  type GetWorkflowMonitoringStatsOutput,
  type GetWorkflowMonitoringTimelineInput,
  type GetWorkflowMonitoringTimelineOutput,
  type GetWorkflowMonitoringRunsInput,
  type GetWorkflowMonitoringRunsOutput,
  type AskWorkflowMonitoringAssistantInput,
  type AskWorkflowMonitoringAssistantOutput,
  type WorkflowMonitoringAssistantProgress,
} from '../contract/workflow-monitoring';
import { BUILD_CONTEXT_MEDIA_TYPE, attachmentBlobPath } from '@mediforce/platform-core';
// SDK consumers reach for one path:
//   import { Mediforce, ApiError, type ApiErrorCode } from '@mediforce/platform-api/client';
// Server-side handlers throw `HandlerError` (or subclasses) imported from
// `@mediforce/platform-api/errors`; the wire envelope is the only shared
// surface, so the client just exposes `code`/`details` on `ApiError` directly.
import { ApiErrorCodeSchema, ApiErrorEnvelopeSchema, httpStatusForApiErrorCode, type ApiErrorCode } from '../errors';
export type { ApiErrorCode };

/**
 * Typed client for the Mediforce API. Runtime-agnostic — works in the
 * browser, Node (agent / CLI / MCP server), or a test loopback, depending
 * on how it's configured.
 *
 * Exactly one of three auth/transport options must be provided:
 *
 *   - `apiKey`      — server-to-server trust. Uses `globalThis.fetch`,
 *                     attaches `X-Api-Key`, **requires a non-empty `baseUrl`**
 *                     (server-to-server always has a remote target;
 *                     `fetch('/api/...')` throws `Invalid URL` in Node).
 *   - `bearerToken` — user-session auth. Called per request; attaches
 *                     `Authorization: Bearer <token>` (or skips the header
 *                     when the callback returns `null`). `baseUrl` is optional
 *                     — same-origin `/api/*` just works in the browser.
 *   - `fetch`       — escape hatch. Supply a fetch-compatible function with
 *                     auth already handled (via closure) or none at all
 *                     (test loopback where middleware is bypassed). `baseUrl`
 *                     is optional — the injected fetch owns URL resolution.
 *
 * This class carries no browser auth of its own — same-origin browser calls
 * ride the NextAuth session cookie via the wrapper in
 * `packages/platform-ui/src/lib/mediforce.ts`.
 */

interface BaseClientConfig {
  /** Base URL prepended to every request path. Default: `''` (relative). */
  baseUrl?: string;
}

/**
 * Exactly one of `apiKey`, `bearerToken`, or `fetch` must be provided.
 * Modeled as a discriminated union so TypeScript rejects combinations at the
 * call site; the runtime `authSources !== 1` check in the constructor is
 * kept as defense-in-depth for JS callers / bad casts.
 *
 * The `apiKey` variant makes `baseUrl` required because server-to-server
 * callers always target a remote host — relative paths throw in Node.
 */
export type ClientConfig =
  | (BaseClientConfig & { apiKey: string; baseUrl: string; bearerToken?: never; fetch?: never })
  | (BaseClientConfig & { bearerToken: () => Promise<string | null>; apiKey?: never; fetch?: never })
  | (BaseClientConfig & { fetch: typeof fetch; apiKey?: never; bearerToken?: never });

// Transport-aware error wrapper. Holds HTTP `status` + raw `body` plus the
// parsed envelope fields (`code`, `details`) when the server returned the
// ADR-0005 §1 typed envelope. `code` is `undefined` for legacy / network /
// non-JSON responses.
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly body: unknown,
    public readonly code?: ApiErrorCode,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * One downloaded Output File. `bytes` is the raw body (binary-safe);
 * `fileName` comes from the RFC 6266 `Content-Disposition` header with the
 * last path segment as fallback.
 */
export interface DownloadedRunOutputFile {
  fileName: string;
  contentType: string;
  bytes: Uint8Array;
}

export interface DownloadedOutputFilesArchive {
  fileName: string;
  bytes: Uint8Array;
}

export class Mediforce {
  readonly tasks: {
    list: (input: ListTasksInput) => Promise<ListTasksOutput>;
    get: (input: GetTaskInput) => Promise<GetTaskOutput>;
    /** Everything a reviewer needs to decide the task, plus the JSON Schema
     *  of the completion payload it accepts. */
    context: (input: GetTaskContextInput) => Promise<GetTaskContextOutput>;
    claim: (input: ClaimTaskInput) => Promise<ClaimTaskOutput>;
    recordViewed: (input: RecordTaskViewedInput) => Promise<RecordTaskViewedOutput>;
    complete: (input: CompleteTaskInput) => Promise<CompleteTaskOutput>;
    attachments: {
      list: (input: ListAttachmentsInput) => Promise<ListAttachmentsOutput>;
      upload: (input: {
        taskId: string;
        name: string;
        contentType: string;
        content: Uint8Array;
      }) => Promise<UploadAttachmentOutput>;
      delete: (input: DeleteAttachmentInput) => Promise<DeleteAttachmentOutput>;
    };
  };

  /**
   * Attachment blob helper. `blobUrl(id)` is the authenticated streaming URL
   * for an attachment's bytes — point an `<a download>` / `<img src>` at it;
   * the browser sends the session cookie. Server-to-server callers fetch it
   * via `request` with the configured auth header.
   */
  readonly attachments: {
    blobUrl: (attachmentId: string) => string;
  };

  readonly processes: {
    get: (input: GetProcessInput) => Promise<GetProcessOutput>;
    listAuditEvents: (input: ListAuditEventsInput) => Promise<ListAuditEventsOutput>;
    listNamespaceAuditEvents: (
      input: ListNamespaceAuditEventsInput,
    ) => Promise<ListNamespaceAuditEventsOutput>;
    agentEvents: (input: ListAgentEventsInput) => Promise<ListAgentEventsOutput>;
    getSteps: (input: GetProcessStepsInput) => Promise<GetProcessStepsOutput>;
  };

  readonly cowork: {
    list: (input?: ListCoworkSessionsInput) => Promise<ListCoworkSessionsOutput>;
    get: (input: GetCoworkSessionInput) => Promise<GetCoworkSessionOutput>;
    getByInstance: (
      input: GetCoworkSessionByInstanceInput,
    ) => Promise<GetCoworkSessionByInstanceOutput>;
    chat: (input: ChatCoworkSessionInput) => Promise<ChatCoworkSessionOutput>;
    finalize: (
      input: FinalizeCoworkSessionInput,
    ) => Promise<FinalizeCoworkSessionOutput>;
    voiceEphemeralKey: (
      input: CreateVoiceEphemeralKeyInput,
    ) => Promise<CreateVoiceEphemeralKeyOutput>;
    voiceSynthesize: (
      input: SynthesizeVoiceArtifactInput,
    ) => Promise<SynthesizeVoiceArtifactOutput>;
  };

  readonly capabilities: {
    /** What this deployment can actually run, derived server-side. */
    get(): Promise<GetCapabilitiesOutput>;
  };
  readonly plugins: {
    list: () => Promise<ListPluginsOutput>;
  };

  readonly assistant: {
    // `signal` aborts the request: an assistant turn is the one call long enough that a person will want to stop it.
    ask: (
      input: AskWorkflowAssistantInput,
      options: { namespace: string; signal?: AbortSignal },
    ) => Promise<AskWorkflowAssistantOutput>;
    /** The turn before the build: intent, questions, and the phases to show. */
    plan: (
      input: PlanWorkflowBuildInput,
      options: { namespace: string; signal?: AbortSignal },
    ) => Promise<PlanWorkflowBuildOutput>;
    /** The caller's standing instructions for one workspace — the extra system prompt every turn there reads. */
    getInstructions: (
      input: GetAssistantInstructionsInput,
    ) => Promise<GetAssistantInstructionsOutput>;
    /** Replace them; `instructions: ''` clears them. */
    setInstructions: (
      input: SetAssistantInstructionsInput,
    ) => Promise<SetAssistantInstructionsOutput>;
    /** The caller's own saved conversations with any of the four assistants, newest first, no messages. */
    listConversations: (input: ListAssistantConversationsInput) => Promise<ListAssistantConversationsOutput>;
    getConversation: (input: AssistantConversationRef) => Promise<GetAssistantConversationOutput>;
    deleteConversation: (input: AssistantConversationRef) => Promise<DeleteAssistantConversationOutput>;
    /** Link one to the workflow or agent it created; fills a missing link only. */
    linkConversation: (input: LinkAssistantConversationInput) => Promise<LinkAssistantConversationOutput>;
  };

  readonly workflows: {
    register: (
      input: RegisterWorkflowBody,
      options: RegisterWorkflowOptions,
    ) => Promise<RegisterWorkflowOutput>;
    validate: (input: ValidateWorkflowInput) => Promise<ValidateWorkflowOutput>;
    schema: () => Promise<GetWorkflowSchemaOutput>;
    list: (input?: ListWorkflowsRequest) => Promise<ListWorkflowsOutput>;
    get: (input: GetWorkflowInput) => Promise<GetWorkflowOutput>;
    repoFiles: (input: PreviewRepoFilesInput) => Promise<PreviewRepoFilesOutput>;
    /** The same read for a draft that has no saved name yet. */
    draftRepoFiles: (input: BrowseDraftRepoInput) => Promise<BrowseDraftRepoOutput>;
    versions: (input: ListWorkflowVersionsInput) => Promise<ListWorkflowVersionsOutput>;
    archiveVersion: (input: ArchiveVersionInput, options: { namespace: string }) => Promise<ArchiveVersionOutput>;
    archiveAll: (input: ArchiveAllInput, options: { namespace: string }) => Promise<ArchiveAllOutput>;
    setVisibility: (input: SetVisibilityInput, options: { namespace: string }) => Promise<SetVisibilityOutput>;
    /** Who may run and who may edit this workflow, plus what that means for the caller (ADR-0019). */
    getAccess: (input: GetWorkflowAccessInput) => Promise<GetWorkflowAccessOutput>;
    setAccess: (input: SetWorkflowAccessInput) => Promise<SetWorkflowAccessOutput>;
    copy: (input: CopyWorkflowInput, options: CopyWorkflowOptions & { sourceNamespace?: string }) => Promise<CopyWorkflowOutput>;
    setDefaultVersion: (input: SetDefaultVersionInput) => Promise<SetDefaultVersionOutput>;
    delete: (input: DeleteWorkflowInput) => Promise<DeleteWorkflowOutput>;
    getRunCount: (input: GetWorkflowRunCountInput) => Promise<GetWorkflowRunCountOutput>;
    transferNamespace: (input: TransferWorkflowInput) => Promise<TransferWorkflowOutput>;
    importFromRepo: (input: ImportWorkflowInput) => Promise<ImportWorkflowOutput>;
    getManifest: (input: GetManifestInput) => Promise<GetManifestOutput>;
  };

  readonly triggers: {
    list: (input: ListTriggersInput) => Promise<ListTriggersOutput>;
    create: (input: CreateTriggerInput) => Promise<CreateTriggerOutput>;
    update: (input: UpdateTriggerInput) => Promise<UpdateTriggerOutput>;
    setEnabled: (input: SetTriggerEnabledInput) => Promise<SetTriggerEnabledOutput>;
    delete: (input: DeleteTriggerInput) => Promise<DeleteTriggerOutput>;
    export: (input: ExportTriggersInput) => Promise<ExportTriggersOutput>;
    import: (input: ImportTriggersInput) => Promise<ImportTriggersOutput>;
  };

  readonly runs: {
    list: (input?: ListRunsInput) => Promise<ListRunsOutput>;
    listPage: (input?: ListRunsPageInput) => Promise<ListRunsPageOutput>;
    statusCounts: (input?: GetWorkflowStatusCountsInput) => Promise<GetWorkflowStatusCountsOutput>;
    listNames: (input: ListRunNamesInput) => Promise<ListRunNamesOutput>;
    get: (input: GetRunInput) => Promise<GetRunOutput>;
    listOutputFiles: (input: ListRunOutputFilesInput) => Promise<ListRunOutputFilesOutput>;
    downloadOutputFile: (input: DownloadRunOutputFileInput) => Promise<DownloadedRunOutputFile>;
    downloadOutputFilesArchive: (input: DownloadOutputFilesArchiveInput) => Promise<DownloadedOutputFilesArchive>;
    start: (input: StartRunInput) => Promise<StartRunOutput>;
    cancel: (input: CancelRunInput) => Promise<CancelRunOutput>;
    resume: (input: ResumeRunInput) => Promise<ResumeRunOutput>;
    retryStep: (input: RetryStepInput) => Promise<RetryStepOutput>;
    archive: (input: ArchiveRunInput) => Promise<ArchiveRunOutput>;
    bulkCancel: (input: BulkRunInput) => Promise<BulkRunOutput>;
    bulkArchive: (input: BulkRunInput) => Promise<BulkRunOutput>;
  };

  readonly agents: {
    list: (input?: ListAgentsInput) => Promise<ListAgentsOutput>;
    get: (input: GetAgentInput) => Promise<GetAgentOutput>;
    create: (input: CreateAgentBody) => Promise<CreateAgentOutput>;
    delete: (input: DeleteAgentInput) => Promise<DeleteAgentOutput>;
    update: (input: UpdateAgentInput, body: UpdateAgentBody) => Promise<UpdateAgentOutput>;
    listMcpBindings: (
      input: ListAgentMcpBindingsInput,
    ) => Promise<ListAgentMcpBindingsOutput>;
    /** The Agent's versions, newest first, and the one it has now (ADR-0029). */
    listVersions: (input: ListAgentVersionsInput) => Promise<ListAgentVersionsOutput>;
    upsertMcpBinding: (
      input: UpsertAgentMcpBindingInput,
    ) => Promise<UpsertAgentMcpBindingOutput>;
    deleteMcpBinding: (
      input: DeleteAgentMcpBindingInput,
    ) => Promise<DeleteAgentMcpBindingOutput>;
    listOAuthTokens: (
      input: ListAgentOAuthTokensInput,
    ) => Promise<ListAgentOAuthTokensOutput>;
    getOAuthToken: (
      input: GetAgentOAuthTokenInput,
    ) => Promise<GetAgentOAuthTokenOutput>;
    deleteOAuthToken: (
      input: DeleteAgentOAuthTokenInput,
    ) => Promise<DeleteAgentOAuthTokenOutput>;
    // `onProgress` streams the turn's model rounds and tool calls as they happen.
    askAssistant: (
      input: AskAgentAssistantInput,
      options?: { signal?: AbortSignal; onProgress?: (event: AgentAssistantProgress) => void },
    ) => Promise<AskAgentAssistantOutput>;
    share: (input: ShareAgentInput) => Promise<ShareAgentOutput>;
    unshare: (input: UnshareAgentInput) => Promise<UnshareAgentOutput>;
    listShares: (input: ListAgentSharesInput) => Promise<ListAgentSharesOutput>;
  };

  readonly models: {
    list: (input?: ListModelsInput) => Promise<ListModelsOutput>;
    get: (input: GetModelInput) => Promise<GetModelOutput>;
    sync: () => Promise<SyncModelsOutput>;
    validate: (input: ValidateModelsInput) => Promise<ValidateModelsOutput>;
  };

  readonly secrets: {
    set: (input: SetSecretInput) => Promise<SetSecretOutput>;
    list: (input: ListSecretKeysInput) => Promise<ListSecretKeysOutput>;
    delete: (input: DeleteSecretInput) => Promise<DeleteSecretOutput>;
    workspacePreviews: (
      input: GetWorkspaceSecretPreviewsInput,
    ) => Promise<GetWorkspaceSecretPreviewsOutput>;
    workflowKeysBatch: (
      input: ListWorkflowSecretKeysBatchInput,
    ) => Promise<ListWorkflowSecretKeysBatchOutput>;
  };

  readonly workflowSecrets: {
    values: (input: GetWorkflowSecretsFullInput) => Promise<GetWorkflowSecretsFullOutput>;
    save: (input: SaveWorkflowSecretsInput) => Promise<SaveWorkflowSecretsOutput>;
  };

  readonly system: {
    dockerInfo: () => Promise<DockerInfoResponse>;
    credits: (input: OpenRouterCreditsInput) => Promise<OpenRouterCreditsOutput>;
    emailStatus: () => Promise<GetEmailStatusOutput>;
    /** Who the deployment admins are (ADR-0036) — any signed-in caller. */
    deploymentAdmins: () => Promise<ListDeploymentAdminsOutput>;
    /** Grant deployment admin by email — the system API key only. */
    grantDeploymentAdmin: (input: DeploymentAdminEmailBody) => Promise<SetDeploymentAdminOutput>;
    /** Revoke deployment admin by email — the system API key only. */
    revokeDeploymentAdmin: (input: DeploymentAdminEmailBody) => Promise<SetDeploymentAdminOutput>;
  };

  readonly cron: {
    heartbeat: (input?: HeartbeatInput) => Promise<HeartbeatOutput>;
  };

  readonly oauthProviders: {
    list: (input: ListOAuthProvidersInput) => Promise<ListOAuthProvidersOutput>;
    get: (input: GetOAuthProviderInput) => Promise<GetOAuthProviderOutput>;
    create: (input: CreateOAuthProviderInputApi) => Promise<CreateOAuthProviderOutput>;
    update: (input: UpdateOAuthProviderInputApi) => Promise<UpdateOAuthProviderOutput>;
    delete: (input: DeleteOAuthProviderInput) => Promise<DeleteOAuthProviderOutput>;
  };

  readonly dockerImages: {
    delete: (input: DeleteDockerImageInput) => Promise<DeleteDockerImageOutput>;
    prune: (input: PruneDockerImagesBody) => Promise<PruneDockerImagesOutput>;
  };

  readonly toolCatalog: {
    list: (input: ListToolCatalogEntriesInput) => Promise<ListToolCatalogEntriesOutput>;
    get: (input: GetToolCatalogEntryInput) => Promise<GetToolCatalogEntryOutput>;
    create: (input: CreateToolCatalogEntryInputApi) => Promise<CreateToolCatalogEntryOutput>;
    update: (input: UpdateToolCatalogEntryInputApi) => Promise<UpdateToolCatalogEntryOutput>;
    delete: (input: DeleteToolCatalogEntryInput) => Promise<DeleteToolCatalogEntryOutput>;
    discoverTools: (input: DiscoverMcpToolsInputApi) => Promise<DiscoverMcpToolsOutput>;
  };

  readonly skills: {
    list: (input: ListSkillsInput) => Promise<ListSkillsOutput>;
    get: (input: GetSkillInput) => Promise<GetSkillOutput>;
    create: (input: CreateSkillInput) => Promise<CreateSkillOutput>;
    update: (input: UpdateSkillInput) => Promise<UpdateSkillOutput>;
    delete: (input: DeleteSkillInput) => Promise<DeleteSkillOutput>;
    /** Create or update a Skill from every `<dir>/<name>/SKILL.md` folder of a
     *  public GitHub repository, read at the commit `ref` resolves to. */
    importFromRepo: (input: ImportSkillsInput) => Promise<ImportSkillsOutput>;
    share: (input: ShareSkillInput) => Promise<ShareSkillOutput>;
    unshare: (input: UnshareSkillInput) => Promise<UnshareSkillOutput>;
    listShares: (input: ListSkillSharesInput) => Promise<ListSkillSharesOutput>;
  };

  readonly imageCatalog: {
    list: (input: ListImageCatalogEntriesInput) => Promise<ListImageCatalogEntriesOutput>;
    get: (input: GetImageCatalogEntryInput) => Promise<GetImageCatalogEntryOutput>;
    create: (input: CreateImageCatalogEntryInputApi) => Promise<CreateImageCatalogEntryOutput>;
    update: (input: UpdateImageCatalogEntryInputApi) => Promise<UpdateImageCatalogEntryOutput>;
    delete: (input: DeleteImageCatalogEntryInput) => Promise<DeleteImageCatalogEntryOutput>;
    /** Build one version of a built source. Long-running: it clones and runs a
     *  Dockerfile on the deployment's daemon before resolving. */
    build: (input: BuildImageCatalogVersionInput) => Promise<BuildImageCatalogVersionOutput>;
    /** Build an image from an uploaded context and catalogue it (#1345).
     *  `context` is a tar archive — `packBuildContextArchive` writes one.
     *  Long-running, like `build`. */
    upload: (input: UploadImageCatalogVersionInput) => Promise<UploadImageCatalogVersionOutput>;
    /** Publish one version of a carried entry as a `referenced` image, rebuilt
     *  from the workflow files it came from. Long-running, like `build`. */
    publish: (input: PublishImageCatalogVersionInput) => Promise<PublishImageCatalogVersionOutput>;
    /** Pull a registry image onto the daemon and catalogue it as a `referenced`
     *  version. Long-running, like `build`. */
    pull: (input: PullImageCatalogVersionInput) => Promise<PullImageCatalogVersionOutput>;
    /** Seed the workspace with the images a step falls back to when it names
     *  none. Idempotent, and what every workspace is created with (#1376). */
    seed: (input: SeedImageCatalogEntriesInput) => Promise<SeedImageCatalogEntriesOutput>;
    /** Whether one daemon image resolves one command (`uvx`, `npx`, …). Starts a
     *  short-lived container on a first ask; `unknown` means nobody could answer. */
    checkCommand: (input: CheckImageCommandInput) => Promise<CheckImageCommandOutput>;
  };

  readonly users: {
    listMembers: (input: ListNamespaceMembersInput) => Promise<ListNamespaceMembersOutput>;
    invite: (input: InviteUserInput) => Promise<InviteUserOutput>;
    resendInvite: (input: ResendInviteInput) => Promise<ResendInviteOutput>;
    me: (input?: GetMeInput) => Promise<GetMeOutput>;
    clearMustChangePassword: (input?: ClearMustChangePasswordInput) => Promise<ClearMustChangePasswordOutput>;
    setPassword: (input: SetPasswordInput) => Promise<SetPasswordOutput>;
  };

  readonly namespaces: {
    get: (input: GetNamespaceInput) => Promise<GetNamespaceOutput>;
    create: (input: CreateNamespaceInput) => Promise<CreateNamespaceOutput>;
    update: (input: UpdateNamespaceInput) => Promise<UpdateNamespaceOutput>;
    delete: (input: DeleteNamespaceInput) => Promise<DeleteNamespaceOutput>;
    reset: (input: ResetNamespaceInput) => Promise<ResetNamespaceOutput>;
    leave: (input: LeaveNamespaceInput) => Promise<LeaveNamespaceOutput>;
    removeMember: (input: RemoveNamespaceMemberInput) => Promise<RemoveNamespaceMemberOutput>;
    updateMemberRole: (input: UpdateNamespaceMemberRoleInput) => Promise<UpdateNamespaceMemberRoleOutput>;
    setMemberRoles: (input: SetNamespaceMemberRolesInput) => Promise<SetNamespaceMemberRolesOutput>;
    setMyModelSettings: (input: SetMyModelSettingsInput) => Promise<SetMyModelSettingsOutput>;
  };

  /**
   * Workspace join links (ADR-0021). Owner/admin only — the public redemption
   * half of `/join` has no client method on purpose: it is redeemed from a
   * browser with no credentials, so a credentialed client has no business
   * calling it.
   */
  readonly joinLinks: {
    create: (input: CreateJoinLinkInput) => Promise<CreateJoinLinkOutput>;
    list: (input: ListJoinLinksInput) => Promise<ListJoinLinksOutput>;
    revoke: (input: RevokeJoinLinkInput) => Promise<RevokeJoinLinkOutput>;
  };

  /**
   * Personal access tokens (ADR-0032). `create` is session-only and returns
   * the plaintext exactly once; `revoke` refuses a token caller.
   */
  readonly tokens: {
    create: (input: CreatePersonalAccessTokenInput) => Promise<CreatePersonalAccessTokenOutput>;
    list: (input?: ListPersonalAccessTokensInput) => Promise<ListPersonalAccessTokensOutput>;
    revoke: (input: RevokePersonalAccessTokenInput) => Promise<RevokePersonalAccessTokenOutput>;
  };

  /**
   * Outbound event webhooks (ADR-0033), workspace owner/admin only. `create`
   * returns the signing secret exactly once; `test` sends one signed ping now.
   */
  readonly webhookSubscriptions: {
    list: (input: ListWebhookSubscriptionsInput) => Promise<ListWebhookSubscriptionsOutput>;
    create: (input: CreateWebhookSubscriptionInput) => Promise<CreateWebhookSubscriptionOutput>;
    update: (input: UpdateWebhookSubscriptionInput) => Promise<UpdateWebhookSubscriptionOutput>;
    delete: (input: DeleteWebhookSubscriptionInput) => Promise<DeleteWebhookSubscriptionOutput>;
    test: (input: TestWebhookSubscriptionInput) => Promise<TestWebhookSubscriptionOutput>;
  };

  /** The outbox of outbound event webhooks: pending, delivered and dead, newest first. */
  readonly webhookDeliveries: {
    list: (input: ListWebhookDeliveriesInput) => Promise<ListWebhookDeliveriesOutput>;
  };

  readonly agentRuns: {
    list: (input?: ListAgentRunsInput) => Promise<ListAgentRunsOutput>;
    get: (input: GetAgentRunInput) => Promise<GetAgentRunOutput>;
    cardStatusCounts: (
      input?: GetAgentRunCardStatusCountsInput,
    ) => Promise<GetAgentRunCardStatusCountsOutput>;
    trajectory: (input: GetAgentTrajectoryInput) => Promise<GetAgentTrajectoryOutput>;
  };

  readonly scores: {
    list: (input?: ListScoresInput) => Promise<ListScoresOutput>;
  };

  /**
   * The Evaluation domain (ADR-0023): Briefs, Evaluators, Eval Cases, Datasets,
   * MCP eval policies, Acceptance Criteria, Eval Runs and Step Qualifications.
   */
  readonly evaluation: {
    getBrief: (input: GetEvaluationBriefInput) => Promise<GetEvaluationBriefOutput>;
    setBrief: (input: SetEvaluationBriefInput) => Promise<SetEvaluationBriefOutput>;
    listEvaluators: (input: ListEvaluatorsInput) => Promise<ListEvaluatorsOutput>;
    getEvaluator: (input: GetEvaluatorInput) => Promise<EvaluatorOutput>;
    createEvaluator: (input: CreateEvaluatorInput) => Promise<EvaluatorOutput>;
    addEvaluatorVersion: (input: AddEvaluatorVersionInput) => Promise<EvaluatorOutput>;
    archiveEvaluator: (input: ArchiveEvaluatorInput) => Promise<EvaluatorOutput>;
    setEvaluatorProduction: (input: SetEvaluatorProductionInput) => Promise<EvaluatorOutput>;
    approveEvaluatorSource: (input: ApproveEvaluatorSourceInput) => Promise<EvaluatorOutput>;
    previewEvaluator: (input: PreviewEvaluatorInput) => Promise<PreviewEvaluatorOutput>;
    listStepAgentRuns: (input: ListStepAgentRunsInput) => Promise<ListStepAgentRunsOutput>;
    /** The finished production runs of the Steps that use an Agent, each with what its Step changes about it. */
    listAgentProductionRuns: (input: ListAgentProductionRunsInput) => Promise<ListAgentProductionRunsOutput>;
    /** What one Agent Run's step was given and what it returned. */
    getAgentRunIo: (input: GetAgentRunIoInput) => Promise<GetAgentRunIoOutput>;
    listCases: (input: ListEvalCasesInput) => Promise<ListEvalCasesOutput>;
    createCase: (input: CreateEvalCaseInput) => Promise<EvalCaseOutput>;
    createCaseFromAgentRun: (input: CreateEvalCaseFromAgentRunInput) => Promise<EvalCaseOutput>;
    createPerturbedCase: (input: CreatePerturbedEvalCaseInput) => Promise<EvalCaseOutput>;
    archiveCase: (input: ArchiveEvalCaseInput) => Promise<EvalCaseOutput>;
    /** Edits a case as a new case that replaces it; the old one is archived, so saved Datasets keep it. */
    updateCase: (input: UpdateEvalCaseInput) => Promise<EvalCaseOutput>;
    listDatasets: (input: ListEvalDatasetsInput) => Promise<ListEvalDatasetsOutput>;
    saveDataset: (input: SaveEvalDatasetInput) => Promise<SaveEvalDatasetOutput>;
    getMcpPolicy: (input: GetMcpEvalPolicyInput) => Promise<GetMcpEvalPolicyOutput>;
    setMcpPolicy: (input: SetMcpEvalPolicyInput) => Promise<SetMcpEvalPolicyOutput>;
    estimateRun: (input: EstimateEvalRunInput) => Promise<EstimateEvalRunOutput>;
    prepareRun: (input: PrepareEvalRunInput) => Promise<EvalRunOutput>;
    startRun: (input: StartEvalRunInput) => Promise<EvalRunOutput>;
    getRun: (input: GetEvalRunInput) => Promise<EvalRunOutput>;
    listRuns: (input: ListEvalRunsInput) => Promise<ListEvalRunsOutput>;
    cancelRun: (input: CancelEvalRunInput) => Promise<EvalRunOutput>;
    prepareComparison: (input: PrepareComparisonInput) => Promise<ComparisonOutput>;
    startComparison: (input: StartComparisonInput) => Promise<ComparisonOutput>;
    getComparison: (input: GetComparisonInput) => Promise<ComparisonOutput>;
    listComparisons: (input: ListComparisonsInput) => Promise<ListComparisonsOutput>;
    cancelComparison: (input: CancelComparisonInput) => Promise<ComparisonOutput>;
    /** Applies a Comparison's winning Variant for real: a new Workflow Definition or Agent version, backed by the chosen run's own validation. */
    applyVariant: (input: ApplyVariantInput) => Promise<ApplyVariantOutput>;
    getRunFailures: (input: GetEvalRunFailuresInput) => Promise<GetEvalRunFailuresOutput>;
    /** One trial of an Eval Run with everything its Evaluators read and gave. */
    getTrial: (input: GetEvalTrialInput) => Promise<GetEvalTrialOutput>;
    /** A person accepts or denies one judge verdict of an Eval Run after reading its rationale. */
    reviewJudgeVerdict: (input: ReviewJudgeVerdictInput) => Promise<ReviewJudgeVerdictOutput>;
    getAcceptanceCriteria: (input: GetAcceptanceCriteriaInput) => Promise<GetAcceptanceCriteriaOutput>;
    setAcceptanceCriteria: (input: SetAcceptanceCriteriaInput) => Promise<SetAcceptanceCriteriaOutput>;
    getQualification: (input: GetStepQualificationInput) => Promise<GetStepQualificationOutput>;
    /** Every evaluable agent's validation status in the namespace, one request instead of one per agent. */
    listAgentValidations: (input: ListAgentValidationsInput) => Promise<ListAgentValidationsOutput>;
    /** Whether each version of a workflow is verified: every agent step's validation in it. */
    getWorkflowValidation: (input: GetWorkflowValidationInput) => Promise<GetWorkflowValidationOutput>;
    signQualification: (input: SignStepQualificationInput) => Promise<SignStepQualificationOutput>;
    getDrift: (input: GetStepDriftInput) => Promise<GetStepDriftOutput>;
    // `signal` aborts the request: an assistant turn is long enough that a person will want to stop it.
    // `onProgress` streams the turn's model rounds and tool calls as they happen.
    askAssistant: (
      input: AskEvaluationAssistantInput,
      options?: { signal?: AbortSignal; onProgress?: (event: EvaluationAssistantProgress) => void },
    ) => Promise<AskEvaluationAssistantOutput>;
  };

  readonly monitoring: {
    summary: (input: MonitoringSummaryInput) => Promise<GetMonitoringSummaryOutput>;
  };

  readonly workflowMonitoring: {
    stats: (input: GetWorkflowMonitoringStatsInput) => Promise<GetWorkflowMonitoringStatsOutput>;
    timeline: (input: GetWorkflowMonitoringTimelineInput) => Promise<GetWorkflowMonitoringTimelineOutput>;
    runs: (input: GetWorkflowMonitoringRunsInput) => Promise<GetWorkflowMonitoringRunsOutput>;
    // `signal` aborts the request; `onProgress` streams the turn's model rounds and tool calls as they happen.
    askAssistant: (
      input: AskWorkflowMonitoringAssistantInput,
      options?: { signal?: AbortSignal; onProgress?: (event: WorkflowMonitoringAssistantProgress) => void },
    ) => Promise<AskWorkflowMonitoringAssistantOutput>;
  };

  readonly config: {
    get: (input: { key: string }) => Promise<GetConfigOutput>;
    getByPrefix: (input: { prefix: string }) => Promise<GetConfigByPrefixOutput>;
    set: (input: { key: string; value: string }) => Promise<SetConfigOutput>;
    testWebhook: () => Promise<TestWebhookOutput>;
  };

  constructor(private readonly clientConfig: ClientConfig) {
    // Defense-in-depth against JS callers / bad casts that bypass the
    // discriminated union (e.g. `new Mediforce()` with no argument, which the
    // type system already rejects). Treat a missing config like one with no
    // auth sources, triggering the same "exactly one" error below.
    const safeConfig = (clientConfig ?? {}) as Partial<{
      apiKey: string;
      bearerToken: () => Promise<string | null>;
      fetch: typeof fetch;
    }>;
    const authSources = [safeConfig.apiKey, safeConfig.bearerToken, safeConfig.fetch].filter(
      (v) => v !== undefined,
    ).length;
    if (authSources !== 1) {
      throw new Error(
        'Mediforce: provide exactly one of `apiKey`, `bearerToken`, or `fetch`. ' +
          'Use `apiKey` for server-to-server, `bearerToken` for user sessions, ' +
          '`fetch` for tests (loopback) or custom wrappers that bake auth into the closure.',
      );
    }
    // apiKey implies server-to-server, which always needs an absolute target.
    // Same-origin browser calls use bearerToken, not apiKey, so requiring
    // baseUrl here trades zero flexibility for one less silent failure in
    // Node ("Invalid URL" from `fetch('/api/...')` is not obviously a config
    // mistake at the call site).
    if (safeConfig.apiKey !== undefined) {
      const baseUrl = (clientConfig as BaseClientConfig).baseUrl;
      if (typeof baseUrl !== 'string' || baseUrl.length === 0) {
        throw new Error(
          'Mediforce: `apiKey` requires a non-empty `baseUrl` (server-to-server calls need an absolute target). ' +
            'Example: new Mediforce({ apiKey, baseUrl: "https://mediforce.example.com" }).',
        );
      }
    }

    this.tasks = {
      list: async (input) => {
        const validated = ListTasksInputSchema.parse(input);
        const qs = toSearchParams({
          instanceId: validated.instanceId,
          role: validated.role,
          stepId: validated.stepId,
          status: validated.status,
          namespace: validated.namespace,
          // Wire format is a string; the schema accepts both so one contract
          // serves the client and the route adapter. Only `true` is sent —
          // `false` and omitted mean the same thing to the handler.
          actionable: validated.actionable === true ? 'true' : undefined,
        });
        const res = await this.request(`/api/tasks${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.tasks.list');
        return ListTasksOutputSchema.parse(body);
      },
      get: async (input) => {
        const validated = GetTaskInputSchema.parse(input);
        const res = await this.request(
          `/api/tasks/${encodeURIComponent(validated.taskId)}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.tasks.get');
        return GetTaskOutputSchema.parse(body);
      },
      context: async (input) => {
        const validated = GetTaskContextInputSchema.parse(input);
        const res = await this.request(
          `/api/tasks/${encodeURIComponent(validated.taskId)}/context`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.tasks.context');
        return GetTaskContextOutputSchema.parse(body);
      },
      claim: async (input) => {
        const validated = ClaimTaskInputSchema.parse(input);
        return this.sendJson(
          'POST',
          `/api/tasks/${encodeURIComponent(validated.taskId)}/claim`,
          undefined,
          ClaimTaskOutputSchema,
          'mediforce.tasks.claim',
        );
      },
      recordViewed: async (input) => {
        const validated = RecordTaskViewedInputSchema.parse(input);
        return this.sendJson(
          'POST',
          `/api/tasks/${encodeURIComponent(validated.taskId)}/viewed`,
          undefined,
          RecordTaskViewedOutputSchema,
          'mediforce.tasks.recordViewed',
        );
      },
      complete: async (input) => {
        const validated = CompleteTaskInputSchema.parse(input);
        return this.sendJson(
          'POST',
          `/api/tasks/${encodeURIComponent(validated.taskId)}/complete`,
          validated.payload,
          CompleteTaskOutputSchema,
          'mediforce.tasks.complete',
        );
      },
      attachments: {
        list: async (input) => {
          const validated = ListAttachmentsInputSchema.parse(input);
          const res = await this.request(
            `/api/tasks/${encodeURIComponent(validated.taskId)}/attachments`,
          );
          const body = await parseJsonOrThrow(res, 'mediforce.tasks.attachments.list');
          return ListAttachmentsOutputSchema.parse(body);
        },
        upload: async (input) => {
          // multipart/form-data — let fetch set the boundary Content-Type.
          const form = new FormData();
          // `BlobPart` requires a Uint8Array backed by a plain ArrayBuffer; TS
          // widens the input's buffer to `ArrayBufferLike`. The bytes are always
          // a real ArrayBuffer here, so narrow it for the Blob constructor.
          const blobPart = input.content as unknown as BlobPart;
          form.append(
            'file',
            new Blob([blobPart], { type: input.contentType }),
            input.name,
          );
          const res = await this.request(
            `/api/tasks/${encodeURIComponent(input.taskId)}/attachments`,
            { method: 'POST', body: form },
          );
          const body = await parseJsonOrThrow(res, 'mediforce.tasks.attachments.upload');
          return UploadAttachmentOutputSchema.parse(body);
        },
        delete: async (input) => {
          const validated = DeleteAttachmentInputSchema.parse(input);
          const res = await this.request(
            `/api/attachments/${encodeURIComponent(validated.attachmentId)}`,
            { method: 'DELETE' },
          );
          const body = await parseJsonOrThrow(res, 'mediforce.tasks.attachments.delete');
          return DeleteAttachmentOutputSchema.parse(body);
        },
      },
    };

    this.attachments = {
      blobUrl: (attachmentId) => {
        const base = this.clientConfig.baseUrl ?? '';
        return `${base}${attachmentBlobPath(attachmentId)}`;
      },
    };

    this.processes = {
      get: async (input) => {
        const validated = GetProcessInputSchema.parse(input);
        const res = await this.request(
          `/api/processes/${encodeURIComponent(validated.instanceId)}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.processes.get');
        return GetProcessOutputSchema.parse(body);
      },
      listAuditEvents: async (input) => {
        const validated = ListAuditEventsInputSchema.parse(input);
        const res = await this.request(
          `/api/processes/${encodeURIComponent(validated.instanceId)}/audit`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.processes.listAuditEvents');
        return ListAuditEventsOutputSchema.parse(body);
      },
      listNamespaceAuditEvents: async (input) => {
        const validated = ListNamespaceAuditEventsInputSchema.parse(input);
        const qs = toSearchParams({
          namespace: validated.namespace,
          limit: validated.limit !== undefined ? String(validated.limit) : undefined,
          cursor: validated.cursor,
          action: validated.actions,
          actorId: validated.actorId,
          fromDate: validated.fromDate,
          toDate: validated.toDate,
        });
        const res = await this.request(`/api/audit-events${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.processes.listNamespaceAuditEvents');
        return ListNamespaceAuditEventsOutputSchema.parse(body);
      },
      agentEvents: async (input) => {
        const validated = ListAgentEventsInputSchema.parse(input);
        const qs = toSearchParams({
          stepId: validated.stepId,
          afterSequence:
            validated.afterSequence === undefined
              ? undefined
              : String(validated.afterSequence),
        });
        const res = await this.request(
          `/api/processes/${encodeURIComponent(validated.instanceId)}/agent-events${qs}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.processes.agentEvents');
        return ListAgentEventsOutputSchema.parse(body);
      },
      getSteps: async (input) => {
        const validated = GetProcessStepsInputSchema.parse(input);
        const res = await this.request(
          `/api/processes/${encodeURIComponent(validated.instanceId)}/steps`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.processes.getSteps');
        return GetProcessStepsOutputSchema.parse(body);
      },
    };

    this.cowork = {
      list: async (input) => {
        const validated = ListCoworkSessionsInputSchema.parse(input ?? {});
        const qs = toSearchParams({
          role: validated.role,
          status: validated.status,
          namespace: validated.namespace,
        });
        const res = await this.request(`/api/cowork${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.cowork.list');
        return ListCoworkSessionsOutputSchema.parse(body);
      },
      get: async (input) => {
        const validated = GetCoworkSessionInputSchema.parse(input);
        const res = await this.request(
          `/api/cowork/${encodeURIComponent(validated.sessionId)}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.cowork.get');
        return GetCoworkSessionOutputSchema.parse(body);
      },
      getByInstance: async (input) => {
        const validated = GetCoworkSessionByInstanceInputSchema.parse(input);
        const res = await this.request(
          `/api/cowork/by-instance/${encodeURIComponent(validated.instanceId)}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.cowork.getByInstance');
        return GetCoworkSessionByInstanceOutputSchema.parse(body);
      },
      chat: (input) => {
        const v = ChatCoworkSessionInputSchema.parse(input);
        return this.sendJson(
          'POST',
          `/api/cowork/${encodeURIComponent(v.sessionId)}/chat`,
          { message: v.message },
          ChatCoworkSessionOutputSchema,
          'mediforce.cowork.chat',
        );
      },
      finalize: (input) => {
        const v = FinalizeCoworkSessionInputSchema.parse(input);
        return this.sendJson(
          'POST',
          `/api/cowork/${encodeURIComponent(v.sessionId)}/finalize`,
          { artifact: v.artifact },
          FinalizeCoworkSessionOutputSchema,
          'mediforce.cowork.finalize',
        );
      },
      voiceEphemeralKey: (input) => {
        const v = CreateVoiceEphemeralKeyInputSchema.parse(input);
        return this.sendJson(
          'POST',
          `/api/cowork/${encodeURIComponent(v.sessionId)}/voice/ephemeral-key`,
          undefined,
          CreateVoiceEphemeralKeyOutputSchema,
          'mediforce.cowork.voiceEphemeralKey',
        );
      },
      voiceSynthesize: (input) => {
        const v = SynthesizeVoiceArtifactInputSchema.parse(input);
        return this.sendJson(
          'POST',
          `/api/cowork/${encodeURIComponent(v.sessionId)}/voice/synthesize`,
          { transcript: v.transcript, comment: v.comment },
          SynthesizeVoiceArtifactOutputSchema,
          'mediforce.cowork.voiceSynthesize',
        );
      },
    };

    this.capabilities = {
      get: async () => {
        const res = await this.request('/api/capabilities');
        const body = await parseJsonOrThrow(res, 'mediforce.capabilities.get');
        return GetCapabilitiesOutputSchema.parse(body);
      },
    };

    this.plugins = {
      list: async () => {
        const res = await this.request('/api/plugins');
        const body = await parseJsonOrThrow(res, 'mediforce.plugins.list');
        return ListPluginsOutputSchema.parse(body);
      },
    };

    this.assistant = {
      ask: async (input, options) => {
        const validatedInput = AskWorkflowAssistantInputSchema.parse(input);
        const namespace = options.namespace;
        if (typeof namespace !== 'string' || namespace.length === 0) {
          throw new Error(
            'mediforce.assistant.ask: `namespace` is required (passed as an HTTP query parameter).',
          );
        }
        const qs = toSearchParams({ namespace });
        return this.sendJson(
          'POST',
          `/api/workflow-assistant${qs}`,
          { ...validatedInput } as Record<string, unknown>,
          AskWorkflowAssistantOutputSchema,
          'mediforce.assistant.ask',
          options.signal,
        );
      },
      plan: async (input, options) => {
        const validatedInput = PlanWorkflowBuildInputSchema.parse(input);
        const namespace = options.namespace;
        if (typeof namespace !== 'string' || namespace.length === 0) {
          throw new Error(
            'mediforce.assistant.plan: `namespace` is required (passed as an HTTP query parameter).',
          );
        }
        const qs = toSearchParams({ namespace });
        return this.sendJson(
          'POST',
          `/api/workflow-assistant/plan${qs}`,
          { ...validatedInput } as Record<string, unknown>,
          PlanWorkflowBuildOutputSchema,
          'mediforce.assistant.plan',
          options.signal,
        );
      },
      getInstructions: async (input) => {
        const validated = GetAssistantInstructionsInputSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace, uid: validated.uid });
        const res = await this.request(`/api/workflow-assistant/instructions${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.assistant.getInstructions');
        return GetAssistantInstructionsOutputSchema.parse(body);
      },
      setInstructions: async (input) => {
        const validated = SetAssistantInstructionsInputSchema.parse(input);
        return this.sendJson(
          'PUT',
          '/api/workflow-assistant/instructions',
          { ...validated } as Record<string, unknown>,
          SetAssistantInstructionsOutputSchema,
          'mediforce.assistant.setInstructions',
        );
      },
      listConversations: async (input) => {
        const validated = ListAssistantConversationsInputSchema.parse(input);
        const res = await this.request(`/api/assistant-conversations${toSearchParams({ ...validated, limit: validated.limit?.toString() })}`);
        const body = await parseJsonOrThrow(res, 'mediforce.assistant.listConversations');
        return ListAssistantConversationsOutputSchema.parse(body);
      },
      getConversation: async (input) => {
        const validated = AssistantConversationRefSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace });
        const res = await this.request(`/api/assistant-conversations/${encodeURIComponent(validated.id)}${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.assistant.getConversation');
        return GetAssistantConversationOutputSchema.parse(body);
      },
      deleteConversation: async (input) => {
        const validated = AssistantConversationRefSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace });
        return this.sendJson(
          'DELETE',
          `/api/assistant-conversations/${encodeURIComponent(validated.id)}${qs}`,
          undefined,
          DeleteAssistantConversationOutputSchema,
          'mediforce.assistant.deleteConversation',
        );
      },
      linkConversation: async (input) => {
        const { namespace, id, ...links } = LinkAssistantConversationInputSchema.parse(input);
        return this.sendJson(
          'PATCH',
          `/api/assistant-conversations/${encodeURIComponent(id)}${toSearchParams({ namespace })}`,
          links,
          LinkAssistantConversationOutputSchema,
          'mediforce.assistant.linkConversation',
        );
      },
    };

    this.workflows = {
      register: async (input, options) => {
        const validatedInput = RegisterWorkflowInputSchema.parse(input);
        const namespace = options.namespace;
        if (typeof namespace !== 'string' || namespace.length === 0) {
          throw new Error(
            'mediforce.workflows.register: `namespace` is required (passed as an HTTP query parameter).',
          );
        }
        const qs = toSearchParams({ namespace });
        return this.sendJson(
          'POST',
          `/api/workflow-definitions${qs}`,
          { ...validatedInput },
          RegisterWorkflowOutputSchema,
          'mediforce.workflows.register',
        );
      },
      validate: async (input) => {
        return this.sendJson(
          'POST',
          '/api/workflow-definitions/validate',
          { ...input },
          ValidateWorkflowOutputSchema,
          'mediforce.workflows.validate',
        );
      },
      schema: async () => {
        const res = await this.request('/api/workflow-definitions/schema');
        const body = await parseJsonOrThrow(res, 'mediforce.workflows.schema');
        return GetWorkflowSchemaOutputSchema.parse(body);
      },
      list: async (input) => {
        const validated = input ? ListWorkflowsInputSchema.parse(input) : undefined;
        const qs = validated
          ? toSearchParams({
              namespace: validated.namespace,
              // Forward only when the caller turns "show completed" off; the
              // server defaults to true, so omitting keeps the common URL clean.
              includeCompletedRuns: validated.includeCompletedRuns ? undefined : 'false',
              // Same shape, opposite default: the server omits archived unless
              // asked, so only an explicit opt-in travels.
              includeArchived: validated.includeArchived ? 'true' : undefined,
            })
          : '';
        const res = await this.request(`/api/workflow-definitions${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.workflows.list');
        return ListWorkflowsOutputSchema.parse(body);
      },
      get: async (input) => {
        const validated = GetWorkflowInputSchema.parse(input);
        const qs = toSearchParams({
          version: validated.version !== undefined ? String(validated.version) : undefined,
          namespace: validated.namespace,
        });
        const res = await this.request(
          `/api/workflow-definitions/${encodeURIComponent(validated.name)}${qs}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.workflows.get');
        return GetWorkflowOutputSchema.parse(body);
      },
      draftRepoFiles: async (input) => {
        const validated = BrowseDraftRepoInputSchema.parse(input);
        const qs = toSearchParams({
          namespace: validated.namespace,
          repo: validated.repo,
          commit: validated.commit,
          path: validated.path,
        });
        const res = await this.request(`/api/repo-files${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.workflows.draftRepoFiles');
        return BrowseDraftRepoOutputSchema.parse(body);
      },
      repoFiles: async (input) => {
        const validated = PreviewRepoFilesInputSchema.parse(input);
        const qs = toSearchParams({
          stepId: validated.stepId,
          namespace: validated.namespace,
          version: validated.version !== undefined ? String(validated.version) : undefined,
          path: validated.path,
        });
        const res = await this.request(
          `/api/workflow-definitions/${encodeURIComponent(validated.name)}/repo-files${qs}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.workflows.repoFiles');
        return PreviewRepoFilesOutputSchema.parse(body);
      },
      versions: async (input) => {
        const validated = ListWorkflowVersionsInputSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace });
        const res = await this.request(
          `/api/workflow-definitions/${encodeURIComponent(validated.name)}/versions${qs}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.workflows.versions');
        return ListWorkflowVersionsOutputSchema.parse(body);
      },
      archiveVersion: (input, options) => {
        const validated = ArchiveVersionInputSchema.parse(input);
        const qs = toSearchParams({ namespace: options.namespace });
        return this.sendJson(
          'POST',
          `/api/workflow-definitions/${encodeURIComponent(validated.name)}/versions/${validated.version}/archive${qs}`,
          { archived: validated.archived },
          ArchiveVersionOutputSchema,
          'mediforce.workflows.archiveVersion',
        );
      },
      archiveAll: (input, options) => {
        const validated = ArchiveAllInputSchema.parse(input);
        const qs = toSearchParams({ namespace: options.namespace });
        return this.sendJson(
          'POST',
          `/api/workflow-definitions/${encodeURIComponent(validated.name)}/archive${qs}`,
          { archived: validated.archived },
          ArchiveAllOutputSchema,
          'mediforce.workflows.archiveAll',
        );
      },
      setVisibility: (input, options) => {
        const validated = SetVisibilityInputSchema.parse(input);
        const qs = toSearchParams({ namespace: options.namespace });
        return this.sendJson(
          'PATCH',
          `/api/workflow-definitions/${encodeURIComponent(validated.name)}${qs}`,
          { visibility: validated.visibility },
          SetVisibilityOutputSchema,
          'mediforce.workflows.setVisibility',
        );
      },
      getAccess: async (input) => {
        const v = GetWorkflowAccessInputSchema.parse(input);
        const qs = toSearchParams({ namespace: v.namespace });
        const res = await this.request(
          `/api/workflow-definitions/${encodeURIComponent(v.name)}/access${qs}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.workflows.getAccess');
        return GetWorkflowAccessOutputSchema.parse(body);
      },
      setAccess: (input) => {
        const v = SetWorkflowAccessInputSchema.parse(input);
        const qs = toSearchParams({ namespace: v.namespace });
        return this.sendJson(
          'PUT',
          `/api/workflow-definitions/${encodeURIComponent(v.name)}/access${qs}`,
          { access: v.access },
          SetWorkflowAccessOutputSchema,
          'mediforce.workflows.setAccess',
        );
      },
      setDefaultVersion: (input) => {
        const v = SetDefaultVersionInputSchema.parse(input);
        return this.sendJson(
          'POST',
          `/api/workflow-definitions/${encodeURIComponent(v.name)}/default-version`,
          { namespace: v.namespace, version: v.version },
          SetDefaultVersionOutputSchema,
          'mediforce.workflows.setDefaultVersion',
        );
      },
      delete: (input) => {
        const v = DeleteWorkflowInputSchema.parse(input);
        const qs = toSearchParams({ namespace: v.namespace });
        return this.sendJson(
          'DELETE',
          `/api/workflow-definitions/${encodeURIComponent(v.name)}${qs}`,
          { expectedRunCount: v.expectedRunCount, namespace: v.namespace },
          DeleteWorkflowOutputSchema,
          'mediforce.workflows.delete',
        );
      },
      getRunCount: async (input) => {
        const v = GetWorkflowRunCountInputSchema.parse(input);
        const qs = toSearchParams({ namespace: v.namespace });
        const res = await this.request(
          `/api/workflow-definitions/${encodeURIComponent(v.name)}/run-count${qs}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.workflows.getRunCount');
        return GetWorkflowRunCountOutputSchema.parse(body);
      },
      transferNamespace: (input) => {
        const v = TransferWorkflowInputSchema.parse(input);
        return this.sendJson(
          'POST',
          `/api/workflow-definitions/${encodeURIComponent(v.name)}/transfer`,
          { sourceNamespace: v.sourceNamespace, targetNamespace: v.targetNamespace },
          TransferWorkflowOutputSchema,
          'mediforce.workflows.transferNamespace',
        );
      },
      copy: (input, options) => {
        const validated = CopyWorkflowInputSchema.parse(input);
        const qs = toSearchParams({
          targetNamespace: options.targetNamespace,
          ...(options.sourceNamespace !== undefined ? { namespace: options.sourceNamespace } : {}),
        });
        const reqBody: Record<string, unknown> = {};
        if (validated.version !== undefined) reqBody.version = validated.version;
        if (validated.targetName !== undefined) reqBody.targetName = validated.targetName;
        return this.sendJson(
          'POST',
          `/api/workflow-definitions/${encodeURIComponent(validated.name)}/copy${qs}`,
          reqBody,
          CopyWorkflowOutputSchema,
          'mediforce.workflows.copy',
        );
      },
      importFromRepo: async (input) => {
        const validated = ImportWorkflowInputSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace });
        return this.sendJson(
          'POST',
          `/api/workflow-definitions/import${qs}`,
          { repo: validated.repo, path: validated.path, ref: validated.ref },
          ImportWorkflowOutputSchema,
          'mediforce.workflows.importFromRepo',
        );
      },
      getManifest: async (input) => {
        const validated = GetManifestInputSchema.parse(input);
        const qs = toSearchParams({ repo: validated.repo, ref: validated.ref });
        const res = await this.request(`/api/workflow-definitions/manifest${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.workflows.getManifest');
        return GetManifestOutputSchema.parse(body);
      },
    };

    this.triggers = {
      list: async (input) => {
        const v = ListTriggersInputSchema.parse(input);
        const qs = toSearchParams({ namespace: v.namespace });
        const res = await this.request(
          `/api/workflow-definitions/${encodeURIComponent(v.definitionName)}/triggers${qs}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.triggers.list');
        return ListTriggersOutputSchema.parse(body);
      },
      create: (input) => {
        const v = CreateTriggerInputSchema.parse(input);
        return this.sendJson(
          'POST',
          `/api/workflow-definitions/${encodeURIComponent(v.definitionName)}/triggers`,
          {
            namespace: v.namespace,
            triggerName: v.triggerName,
            type: v.type,
            schedule: v.schedule,
            payload: v.payload,
            method: v.method,
            path: v.path,
            enabled: v.enabled,
          },
          CreateTriggerOutputSchema,
          'mediforce.triggers.create',
        );
      },
      update: (input) => {
        const v = UpdateTriggerInputSchema.parse(input);
        return this.sendJson(
          'PATCH',
          `/api/workflow-definitions/${encodeURIComponent(v.definitionName)}/triggers/${encodeURIComponent(v.triggerName)}`,
          { namespace: v.namespace, schedule: v.schedule, payload: v.payload },
          UpdateTriggerOutputSchema,
          'mediforce.triggers.update',
        );
      },
      setEnabled: (input) => {
        const v = SetTriggerEnabledInputSchema.parse(input);
        return this.sendJson(
          'POST',
          `/api/workflow-definitions/${encodeURIComponent(v.definitionName)}/triggers/${encodeURIComponent(v.triggerName)}/enabled`,
          { namespace: v.namespace, enabled: v.enabled },
          SetTriggerEnabledOutputSchema,
          'mediforce.triggers.setEnabled',
        );
      },
      delete: async (input) => {
        const v = DeleteTriggerInputSchema.parse(input);
        const qs = toSearchParams({ namespace: v.namespace });
        const res = await this.request(
          `/api/workflow-definitions/${encodeURIComponent(v.definitionName)}/triggers/${encodeURIComponent(v.triggerName)}${qs}`,
          { method: 'DELETE' },
        );
        const body = await parseJsonOrThrow(res, 'mediforce.triggers.delete');
        return DeleteTriggerOutputSchema.parse(body);
      },
      export: async (input) => {
        const v = ExportTriggersInputSchema.parse(input);
        const qs = toSearchParams({ namespace: v.namespace });
        const res = await this.request(
          `/api/workflow-definitions/${encodeURIComponent(v.definitionName)}/triggers/export${qs}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.triggers.export');
        return ExportTriggersOutputSchema.parse(body);
      },
      import: (input) => {
        const v = ImportTriggersInputSchema.parse(input);
        return this.sendJson(
          'POST',
          `/api/workflow-definitions/${encodeURIComponent(v.definitionName)}/triggers/import`,
          { namespace: v.namespace, triggers: v.triggers, replace: v.replace },
          ImportTriggersOutputSchema,
          'mediforce.triggers.import',
        );
      },
    };

    this.agents = {
      list: async (input = {}) => {
        const validated = ListAgentsInputSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace });
        const res = await this.request(`/api/agents${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.agents.list');
        return ListAgentsOutputSchema.parse(body);
      },
      get: async (input) => {
        const validated = GetAgentInputSchema.parse(input);
        const res = await this.request(
          `/api/agents/${encodeURIComponent(validated.id)}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.agents.get');
        return GetAgentOutputSchema.parse(body);
      },
      delete: async (input) => {
        const validated = DeleteAgentInputSchema.parse(input);
        return this.sendJson(
          'DELETE',
          `/api/agents/${encodeURIComponent(validated.id)}`,
          undefined,
          DeleteAgentOutputSchema,
          'mediforce.agents.delete',
        );
      },
      update: (input, updateBody) => {
        const validatedInput = UpdateAgentInputSchema.parse(input);
        const validatedBody = UpdateAgentBodySchema.parse(updateBody);
        return this.sendJson(
          'PUT',
          `/api/agents/${encodeURIComponent(validatedInput.id)}`,
          validatedBody,
          UpdateAgentOutputSchema,
          'mediforce.agents.update',
        );
      },
      create: (input) => {
        const v = CreateAgentInputSchema.parse(input);
        return this.sendJson(
          'POST',
          '/api/agents',
          { ...v },
          CreateAgentOutputSchema,
          'mediforce.agents.create',
        );
      },
      listMcpBindings: async (input) => {
        const v = ListAgentMcpBindingsInputSchema.parse(input);
        const res = await this.request(`/api/agents/${encodeURIComponent(v.id)}/mcp-servers`);
        const body = await parseJsonOrThrow(res, 'mediforce.agents.listMcpBindings');
        return ListAgentMcpBindingsOutputSchema.parse(body);
      },
      listVersions: async (input) => {
        const v = ListAgentVersionsInputSchema.parse(input);
        const res = await this.request(`/api/agents/${encodeURIComponent(v.id)}/versions`);
        const body = await parseJsonOrThrow(res, 'mediforce.agents.listVersions');
        return ListAgentVersionsOutputSchema.parse(body);
      },
      upsertMcpBinding: (input) => {
        const v = UpsertAgentMcpBindingInputSchema.parse(input);
        return this.sendJson(
          'PUT',
          `/api/agents/${encodeURIComponent(v.id)}/mcp-servers/${encodeURIComponent(v.name)}`,
          v.binding,
          UpsertAgentMcpBindingOutputSchema,
          'mediforce.agents.upsertMcpBinding',
        );
      },
      deleteMcpBinding: (input) => {
        const v = DeleteAgentMcpBindingInputSchema.parse(input);
        return this.sendJson(
          'DELETE',
          `/api/agents/${encodeURIComponent(v.id)}/mcp-servers/${encodeURIComponent(v.name)}`,
          undefined,
          DeleteAgentMcpBindingOutputSchema,
          'mediforce.agents.deleteMcpBinding',
        );
      },
      listOAuthTokens: async (input) => {
        const v = ListAgentOAuthTokensInputSchema.parse(input);
        const qs = toSearchParams({ namespace: v.namespace });
        const res = await this.request(
          `/api/agents/${encodeURIComponent(v.id)}/oauth${qs}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.agents.listOAuthTokens');
        return ListAgentOAuthTokensOutputSchema.parse(body);
      },
      getOAuthToken: async (input) => {
        const v = GetAgentOAuthTokenInputSchema.parse(input);
        const qs = toSearchParams({ namespace: v.namespace, serverName: v.serverName });
        const res = await this.request(
          `/api/agents/${encodeURIComponent(v.id)}/oauth/${encodeURIComponent(v.provider)}${qs}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.agents.getOAuthToken');
        return GetAgentOAuthTokenOutputSchema.parse(body);
      },
      deleteOAuthToken: async (input) => {
        const v = DeleteAgentOAuthTokenInputSchema.parse(input);
        const qs = toSearchParams({
          namespace: v.namespace,
          serverName: v.serverName,
          ...(v.revokeAtProvider !== undefined
            ? { revokeAtProvider: v.revokeAtProvider ? 'true' : 'false' }
            : {}),
        });
        const res = await this.request(
          `/api/agents/${encodeURIComponent(v.id)}/oauth/${encodeURIComponent(v.provider)}${qs}`,
          { method: 'DELETE' },
        );
        const body = await parseJsonOrThrow(res, 'mediforce.agents.deleteOAuthToken');
        return DeleteAgentOAuthTokenOutputSchema.parse(body);
      },
      askAssistant: async (input, options) => {
        const body = AskAgentAssistantInputSchema.parse(input);
        const ctx = 'mediforce.agents.askAssistant';
        if (options?.onProgress === undefined) {
          return this.sendJson('POST', '/api/agent-assistant', body, AskAgentAssistantOutputSchema, ctx, options?.signal);
        }
        return this.sendWithProgress('/api/agent-assistant', body, AskAgentAssistantOutputSchema,
          AgentAssistantProgressSchema, options.onProgress, ctx, options.signal);
      },
      share: async (input) => {
        const { id, targetNamespace } = ShareAgentInputSchema.parse(input);
        return this.sendJson(
          'POST',
          `/api/agents/${encodeURIComponent(id)}/shares`,
          { targetNamespace },
          ShareAgentOutputSchema,
          'mediforce.agents.share',
        );
      },
      unshare: async (input) => {
        const { id, targetNamespace } = UnshareAgentInputSchema.parse(input);
        return this.sendJson(
          'DELETE',
          `/api/agents/${encodeURIComponent(id)}/shares/${encodeURIComponent(targetNamespace)}`,
          undefined,
          UnshareAgentOutputSchema,
          'mediforce.agents.unshare',
        );
      },
      listShares: async (input) => {
        const validated = ListAgentSharesInputSchema.parse(input);
        const res = await this.request(`/api/agents/${encodeURIComponent(validated.id)}/shares`);
        const body = await parseJsonOrThrow(res, 'mediforce.agents.listShares');
        return ListAgentSharesOutputSchema.parse(body);
      },
    };

    this.models = {
      list: async (input) => {
        const validated = input ? ListModelsInputSchema.parse(input) : undefined;
        const qs = validated
          ? toSearchParams({
              provider: validated.provider,
              supportsTools: validated.supportsTools !== undefined ? String(validated.supportsTools) : undefined,
              supportsVision: validated.supportsVision !== undefined ? String(validated.supportsVision) : undefined,
              minContextLength: validated.minContextLength !== undefined ? String(validated.minContextLength) : undefined,
            })
          : '';
        const res = await this.request(`/api/model-registry${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.models.list');
        return ListModelsOutputSchema.parse(body);
      },
      get: async (input) => {
        const validated = GetModelInputSchema.parse(input);
        const res = await this.request(
          `/api/model-registry/${encodeURIComponent(validated.id)}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.models.get');
        return GetModelOutputSchema.parse(body);
      },
      sync: async () => {
        const res = await this.request('/api/model-registry/sync', { method: 'POST' });
        const body = await parseJsonOrThrow(res, 'mediforce.models.sync');
        return SyncModelsOutputSchema.parse(body);
      },
      validate: async (input) => {
        const validated = ValidateModelsInputSchema.parse(input);
        const res = await this.request('/api/model-registry/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(validated),
        });
        const body = await parseJsonOrThrow(res, 'mediforce.models.validate');
        return ValidateModelsOutputSchema.parse(body);
      },
    };

    this.runs = {
      list: async (input) => {
        const validated = ListRunsInputSchema.parse(input ?? {});
        const qs = toSearchParams({
          workflow: validated.workflow,
          status: validated.status,
          namespace: validated.namespace,
          limit: validated.limit !== undefined ? String(validated.limit) : undefined,
          parent: validated.parent,
        });
        const res = await this.request(`/api/runs${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.runs.list');
        return ListRunsOutputSchema.parse(body);
      },
      listPage: async (input) => {
        // NOT `ListRunsPageInputSchema.parse(input)`: that schema's
        // `dryRun`/`archived` fields are `z.enum(['true','false'])` — wire-
        // format strings for the ROUTE ADAPTER's query-string parsing. The
        // caller's `input` (from `useProcessInstancesPage`) carries real JS
        // booleans, which fail that enum's runtime validation and throw
        // before any request is sent. `ListRunsPageClientInputSchema` is the
        // real-boolean counterpart, validated here instead.
        const validated = ListRunsPageClientInputSchema.parse(input ?? {});
        const qs = toSearchParams({
          workflow: validated.workflow,
          namespace: validated.namespace,
          dryRun: validated.dryRun !== undefined ? String(validated.dryRun) : undefined,
          archived: validated.archived !== undefined ? String(validated.archived) : undefined,
          displayStatus: validated.displayStatus,
          sort: validated.sort,
          direction: validated.direction,
          cursor: validated.cursor,
          limit: String(validated.limit ?? 20),
        });
        const res = await this.request(`/api/runs/page${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.runs.listPage');
        return ListRunsPageOutputSchema.parse(body);
      },
      statusCounts: async (input) => {
        // Same reasoning as `listPage` above — `GetWorkflowStatusCountsClientInputSchema`
        // is the real-boolean counterpart to the wire-format input schema.
        const validated = GetWorkflowStatusCountsClientInputSchema.parse(input ?? {});
        const qs = toSearchParams({
          workflow: validated.workflow,
          namespace: validated.namespace,
          dryRun: validated.dryRun !== undefined ? String(validated.dryRun) : undefined,
          archived: validated.archived !== undefined ? String(validated.archived) : undefined,
        });
        const res = await this.request(`/api/runs/status-counts${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.runs.statusCounts');
        return GetWorkflowStatusCountsOutputSchema.parse(body);
      },
      listNames: async (input) => {
        const validated = ListRunNamesInputSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace });
        const res = await this.request(`/api/runs/names${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.runs.listNames');
        return ListRunNamesOutputSchema.parse(body);
      },
      get: async (input) => {
        const validated = GetRunInputSchema.parse(input);
        const res = await this.request(
          `/api/runs/${encodeURIComponent(validated.runId)}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.runs.get');
        return GetRunOutputSchema.parse(body);
      },
      listOutputFiles: async (input) => {
        const validated = ListRunOutputFilesInputSchema.parse(input);
        const res = await this.request(
          `/api/runs/${encodeURIComponent(validated.runId)}/files`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.runs.listOutputFiles');
        return ListRunOutputFilesOutputSchema.parse(body);
      },
      downloadOutputFile: async (input) => {
        const validated = DownloadRunOutputFileInputSchema.parse(input);
        const res = await this.request(runOutputFileUrlPath(validated.runId, validated.path));
        if (res.ok === false) {
          // Error responses are the JSON envelope — parseJsonOrThrow always
          // throws ApiError on non-OK.
          await parseJsonOrThrow(res, 'mediforce.runs.downloadOutputFile');
        }
        const fileName =
          fileNameFromContentDisposition(res.headers.get('Content-Disposition')) ??
          validated.path.split('/').pop() ??
          'download';
        return {
          fileName,
          contentType: res.headers.get('Content-Type') ?? 'application/octet-stream',
          bytes: new Uint8Array(await res.arrayBuffer()),
        };
      },
      downloadOutputFilesArchive: async (input) => {
        const validated = DownloadOutputFilesArchiveInputSchema.parse(input);
        const res = await this.request(
          `/api/runs/${encodeURIComponent(validated.runId)}/files/archive`,
        );
        if (res.ok === false) {
          await parseJsonOrThrow(res, 'mediforce.runs.downloadOutputFilesArchive');
        }
        const fileName =
          fileNameFromContentDisposition(res.headers.get('Content-Disposition')) ??
          'output.zip';
        return {
          fileName,
          bytes: new Uint8Array(await res.arrayBuffer()),
        };
      },
      start: async (input) => {
        const validated = StartRunInputSchema.parse(input);
        return this.sendJson(
          'POST',
          '/api/processes',
          validated,
          StartRunOutputSchema,
          'mediforce.runs.start',
        );
      },
      cancel: async (input) => {
        const validated = CancelRunInputSchema.parse(input);
        const body = validated.reason !== undefined ? { reason: validated.reason } : {};
        return this.sendJson(
          'POST',
          `/api/processes/${encodeURIComponent(validated.runId)}/cancel`,
          body,
          CancelRunOutputSchema,
          'mediforce.runs.cancel',
        );
      },
      resume: async (input) => {
        const validated = ResumeRunInputSchema.parse(input);
        return this.sendJson(
          'POST',
          `/api/processes/${encodeURIComponent(validated.runId)}/resume`,
          undefined,
          ResumeRunOutputSchema,
          'mediforce.runs.resume',
        );
      },
      retryStep: async (input) => {
        const validated = RetryStepInputSchema.parse(input);
        return this.sendJson(
          'POST',
          `/api/processes/${encodeURIComponent(validated.runId)}/steps/${encodeURIComponent(validated.stepId)}/retry`,
          { allowAgentDrift: validated.allowAgentDrift },
          RetryStepOutputSchema,
          'mediforce.runs.retryStep',
        );
      },
      archive: (input) => {
        const v = ArchiveRunInputSchema.parse(input);
        return this.sendJson(
          'POST',
          `/api/processes/${encodeURIComponent(v.runId)}/archive`,
          { archived: v.archived },
          ArchiveRunOutputSchema,
          'mediforce.runs.archive',
        );
      },
      bulkCancel: (input) => {
        const v = BulkRunInputSchema.parse(input);
        return this.sendJson(
          'POST',
          '/api/processes/bulk/cancel',
          { runIds: v.runIds },
          BulkRunOutputSchema,
          'mediforce.runs.bulkCancel',
        );
      },
      bulkArchive: (input) => {
        const v = BulkRunInputSchema.parse(input);
        return this.sendJson(
          'POST',
          '/api/processes/bulk/archive',
          { runIds: v.runIds },
          BulkRunOutputSchema,
          'mediforce.runs.bulkArchive',
        );
      },
    };

    this.secrets = {
      set: async (input) => {
        const validated = SetSecretInputSchema.parse(input);
        const params: Record<string, string> = { namespace: validated.namespace };
        if (validated.workflow) params.workflow = validated.workflow;
        const qs = toSearchParams(params);
        return this.sendJson(
          'PUT',
          `/api/workflow-secrets${qs}`,
          { key: validated.key, value: validated.value },
          SetSecretOutputSchema,
          'mediforce.secrets.set',
        );
      },
      list: async (input) => {
        const validated = ListSecretKeysInputSchema.parse(input);
        const params: Record<string, string> = { namespace: validated.namespace };
        if (validated.workflow) params.workflow = validated.workflow;
        const qs = toSearchParams(params);
        const res = await this.request(`/api/workflow-secrets${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.secrets.list');
        return ListSecretKeysOutputSchema.parse(body);
      },
      delete: async (input) => {
        const validated = DeleteSecretInputSchema.parse(input);
        const params: Record<string, string> = { namespace: validated.namespace, key: validated.key };
        if (validated.workflow) params.workflow = validated.workflow;
        const qs = toSearchParams(params);
        return this.sendJson(
          'DELETE',
          `/api/workflow-secrets${qs}`,
          undefined,
          DeleteSecretOutputSchema,
          'mediforce.secrets.delete',
        );
      },
      workspacePreviews: async (input) => {
        const validated = GetWorkspaceSecretPreviewsInputSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace });
        const res = await this.request(`/api/workspace-secrets/previews${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.secrets.workspacePreviews');
        return GetWorkspaceSecretPreviewsOutputSchema.parse(body);
      },
      workflowKeysBatch: async (input) => {
        const validated = ListWorkflowSecretKeysBatchInputSchema.parse(input);
        const qs = toSearchParams({
          namespace: validated.namespace,
          workflow: validated.workflows,
        });
        const res = await this.request(`/api/workflow-secrets/keys-batch${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.secrets.workflowKeysBatch');
        return ListWorkflowSecretKeysBatchOutputSchema.parse(body);
      },
    };

    this.workflowSecrets = {
      values: async (input) => {
        const validated = GetWorkflowSecretsFullInputSchema.parse(input);
        const qs = toSearchParams({
          namespace: validated.namespace,
          workflow: validated.workflow,
        });
        const res = await this.request(`/api/workflow-secrets/values${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.workflowSecrets.values');
        return GetWorkflowSecretsFullOutputSchema.parse(body);
      },
      save: (input) => {
        const validated = SaveWorkflowSecretsInputSchema.parse(input);
        const qs = toSearchParams({
          namespace: validated.namespace,
          workflow: validated.workflow,
        });
        return this.sendJson(
          'PUT',
          `/api/workflow-secrets/values${qs}`,
          { secrets: validated.secrets },
          SaveWorkflowSecretsOutputSchema,
          'mediforce.workflowSecrets.save',
        );
      },
    };

    this.system = {
      dockerInfo: async () => {
        const res = await this.request('/api/system/docker-info');
        const body = await parseJsonOrThrow(res, 'mediforce.system.dockerInfo');
        return DockerInfoResponseSchema.parse(body);
      },
      credits: async (input: OpenRouterCreditsInput) => {
        const validated = OpenRouterCreditsInputSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace });
        const res = await this.request(`/api/system/openrouter-credits${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.system.credits');
        return OpenRouterCreditsOutputSchema.parse(body);
      },
      emailStatus: async () => {
        const res = await this.request('/api/admin/email-status');
        const body = await parseJsonOrThrow(res, 'mediforce.system.emailStatus');
        return GetEmailStatusOutputSchema.parse(body);
      },
      deploymentAdmins: async () => {
        const res = await this.request('/api/system/deployment-admins');
        const body = await parseJsonOrThrow(res, 'mediforce.system.deploymentAdmins');
        return ListDeploymentAdminsOutputSchema.parse(body);
      },
      grantDeploymentAdmin: async (input) =>
        this.sendJson(
          'POST',
          '/api/system/deployment-admins',
          DeploymentAdminEmailBodySchema.parse(input),
          SetDeploymentAdminOutputSchema,
          'mediforce.system.grantDeploymentAdmin',
        ),
      revokeDeploymentAdmin: async (input) =>
        this.sendJson(
          'DELETE',
          '/api/system/deployment-admins',
          DeploymentAdminEmailBodySchema.parse(input),
          SetDeploymentAdminOutputSchema,
          'mediforce.system.revokeDeploymentAdmin',
        ),
    };

    this.cron = {
      heartbeat: async (input) => {
        HeartbeatInputSchema.parse(input ?? {});
        return this.sendJson(
          'POST',
          '/api/cron/heartbeat',
          undefined,
          HeartbeatOutputSchema,
          'mediforce.cron.heartbeat',
        );
      },
    };

    this.oauthProviders = {
      list: async (input) => {
        const validated = ListOAuthProvidersInputSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace });
        const res = await this.request(`/api/admin/oauth-providers${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.oauthProviders.list');
        return ListOAuthProvidersOutputSchema.parse(body);
      },
      get: async (input) => {
        const validated = GetOAuthProviderInputSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace });
        const res = await this.request(
          `/api/admin/oauth-providers/${encodeURIComponent(validated.id)}${qs}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.oauthProviders.get');
        return GetOAuthProviderOutputSchema.parse(body);
      },
      create: async (input) => {
        const validated = CreateOAuthProviderInputApiSchema.parse(input);
        const { namespace, ...createBody } = validated;
        const qs = toSearchParams({ namespace });
        const res = await this.request(`/api/admin/oauth-providers${qs}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(createBody),
        });
        const body = await parseJsonOrThrow(res, 'mediforce.oauthProviders.create');
        return CreateOAuthProviderOutputSchema.parse(body);
      },
      update: async (input) => {
        const validated = UpdateOAuthProviderInputApiSchema.parse(input);
        const { namespace, id, ...patch } = validated;
        const qs = toSearchParams({ namespace });
        const res = await this.request(
          `/api/admin/oauth-providers/${encodeURIComponent(id)}${qs}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
          },
        );
        const body = await parseJsonOrThrow(res, 'mediforce.oauthProviders.update');
        return UpdateOAuthProviderOutputSchema.parse(body);
      },
      delete: async (input) => {
        const validated = DeleteOAuthProviderInputSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace });
        const res = await this.request(
          `/api/admin/oauth-providers/${encodeURIComponent(validated.id)}${qs}`,
          { method: 'DELETE' },
        );
        const body = await parseJsonOrThrow(res, 'mediforce.oauthProviders.delete');
        return DeleteOAuthProviderOutputSchema.parse(body);
      },
    };

    this.dockerImages = {
      delete: async (input) => {
        const validated = DeleteDockerImageInputSchema.parse(input);
        const res = await this.request('/api/admin/docker-images', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageId: validated.imageId }),
        });
        const body = await parseJsonOrThrow(res, 'mediforce.dockerImages.delete');
        return DeleteDockerImageOutputSchema.parse(body);
      },
      prune: async (input) => {
        const validated = PruneDockerImagesInputSchema.parse(input);
        const res = await this.request('/api/admin/docker-images/prune', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(validated),
        });
        const body = await parseJsonOrThrow(res, 'mediforce.dockerImages.prune');
        return PruneDockerImagesOutputSchema.parse(body);
      },
    };

    this.toolCatalog = {
      list: async (input) => {
        const validated = ListToolCatalogEntriesInputSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace });
        const res = await this.request(`/api/admin/tool-catalog${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.toolCatalog.list');
        return ListToolCatalogEntriesOutputSchema.parse(body);
      },
      get: async (input) => {
        const validated = GetToolCatalogEntryInputSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace });
        const res = await this.request(
          `/api/admin/tool-catalog/${encodeURIComponent(validated.id)}${qs}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.toolCatalog.get');
        return GetToolCatalogEntryOutputSchema.parse(body);
      },
      create: async (input) => {
        const validated = CreateToolCatalogEntryInputApiSchema.parse(input);
        const { namespace, ...createBody } = validated;
        const qs = toSearchParams({ namespace });
        const res = await this.request(`/api/admin/tool-catalog${qs}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(createBody),
        });
        const body = await parseJsonOrThrow(res, 'mediforce.toolCatalog.create');
        return CreateToolCatalogEntryOutputSchema.parse(body);
      },
      update: async (input) => {
        const validated = UpdateToolCatalogEntryInputApiSchema.parse(input);
        const { namespace, id, ...patch } = validated;
        const qs = toSearchParams({ namespace });
        const res = await this.request(
          `/api/admin/tool-catalog/${encodeURIComponent(id)}${qs}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
          },
        );
        const body = await parseJsonOrThrow(res, 'mediforce.toolCatalog.update');
        return UpdateToolCatalogEntryOutputSchema.parse(body);
      },
      delete: async (input) => {
        const validated = DeleteToolCatalogEntryInputSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace });
        const res = await this.request(
          `/api/admin/tool-catalog/${encodeURIComponent(validated.id)}${qs}`,
          { method: 'DELETE' },
        );
        const body = await parseJsonOrThrow(res, 'mediforce.toolCatalog.delete');
        return DeleteToolCatalogEntryOutputSchema.parse(body);
      },
      discoverTools: async (input) => {
        const validated = DiscoverMcpToolsInputApiSchema.parse(input);
        const { namespace, ...probeBody } = validated;
        const qs = toSearchParams({ namespace });
        const res = await this.request(`/api/admin/tool-catalog/discover${qs}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(probeBody),
        });
        const body = await parseJsonOrThrow(res, 'mediforce.toolCatalog.discoverTools');
        return DiscoverMcpToolsOutputSchema.parse(body);
      },
    };

    this.skills = {
      list: async (input) => {
        const validated = ListSkillsInputSchema.parse(input);
        const qs = toSearchParams({
          namespace: validated.namespace,
          includePublic: validated.includePublic === true ? 'true' : undefined,
        });
        const res = await this.request(`/api/skills${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.skills.list');
        return ListSkillsOutputSchema.parse(body);
      },
      get: async (input) => {
        const validated = GetSkillInputSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace });
        const res = await this.request(`/api/skills/${encodeURIComponent(validated.id)}${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.skills.get');
        return GetSkillOutputSchema.parse(body);
      },
      create: async (input) => {
        const { namespace, ...createBody } = CreateSkillInputSchema.parse(input);
        const qs = toSearchParams({ namespace });
        const res = await this.request(`/api/skills${qs}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(createBody),
        });
        const body = await parseJsonOrThrow(res, 'mediforce.skills.create');
        return CreateSkillOutputSchema.parse(body);
      },
      update: async (input) => {
        const { namespace, id, ...patch } = UpdateSkillInputSchema.parse(input);
        const qs = toSearchParams({ namespace });
        const res = await this.request(`/api/skills/${encodeURIComponent(id)}${qs}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        const body = await parseJsonOrThrow(res, 'mediforce.skills.update');
        return UpdateSkillOutputSchema.parse(body);
      },
      delete: async (input) => {
        const validated = DeleteSkillInputSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace });
        const res = await this.request(`/api/skills/${encodeURIComponent(validated.id)}${qs}`, {
          method: 'DELETE',
        });
        const body = await parseJsonOrThrow(res, 'mediforce.skills.delete');
        return DeleteSkillOutputSchema.parse(body);
      },
      importFromRepo: async (input) => {
        const { namespace, ...importBody } = ImportSkillsInputSchema.parse(input);
        return this.sendJson(
          'POST',
          `/api/skills/import${toSearchParams({ namespace })}`,
          importBody,
          ImportSkillsOutputSchema,
          'mediforce.skills.importFromRepo',
        );
      },
      share: async (input) => {
        const { namespace, id, targetNamespace } = ShareSkillInputSchema.parse(input);
        return this.sendJson(
          'POST',
          `/api/skills/${encodeURIComponent(id)}/shares${toSearchParams({ namespace })}`,
          { targetNamespace },
          ShareSkillOutputSchema,
          'mediforce.skills.share',
        );
      },
      unshare: async (input) => {
        const { namespace, id, targetNamespace } = UnshareSkillInputSchema.parse(input);
        return this.sendJson(
          'DELETE',
          `/api/skills/${encodeURIComponent(id)}/shares/${encodeURIComponent(targetNamespace)}${toSearchParams({ namespace })}`,
          undefined,
          UnshareSkillOutputSchema,
          'mediforce.skills.unshare',
        );
      },
      listShares: async (input) => {
        const validated = ListSkillSharesInputSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace });
        const res = await this.request(`/api/skills/${encodeURIComponent(validated.id)}/shares${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.skills.listShares');
        return ListSkillSharesOutputSchema.parse(body);
      },
    };

    this.imageCatalog = {
      list: async (input) => {
        const validated = ListImageCatalogEntriesInputSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace });
        const res = await this.request(`/api/image-catalog${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.imageCatalog.list');
        return ListImageCatalogEntriesOutputSchema.parse(body);
      },
      get: async (input) => {
        const validated = GetImageCatalogEntryInputSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace });
        const res = await this.request(
          `/api/image-catalog/${encodeURIComponent(validated.id)}${qs}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.imageCatalog.get');
        return GetImageCatalogEntryOutputSchema.parse(body);
      },
      create: async (input) => {
        const validated = CreateImageCatalogEntryInputApiSchema.parse(input);
        const { namespace, ...createBody } = validated;
        const qs = toSearchParams({ namespace });
        const res = await this.request(`/api/image-catalog${qs}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(createBody),
        });
        const body = await parseJsonOrThrow(res, 'mediforce.imageCatalog.create');
        return CreateImageCatalogEntryOutputSchema.parse(body);
      },
      update: async (input) => {
        const validated = UpdateImageCatalogEntryInputApiSchema.parse(input);
        const { namespace, id, ...patch } = validated;
        const qs = toSearchParams({ namespace });
        const res = await this.request(
          `/api/image-catalog/${encodeURIComponent(id)}${qs}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
          },
        );
        const body = await parseJsonOrThrow(res, 'mediforce.imageCatalog.update');
        return UpdateImageCatalogEntryOutputSchema.parse(body);
      },
      delete: async (input) => {
        const validated = DeleteImageCatalogEntryInputSchema.parse(input);
        // Sent only when asked for, so an ordinary delete carries no hint that
        // the destructive half exists.
        const qs = toSearchParams({
          namespace: validated.namespace,
          ...(validated.withImages === true ? { withImages: 'true' } : {}),
        });
        const res = await this.request(
          `/api/image-catalog/${encodeURIComponent(validated.id)}${qs}`,
          { method: 'DELETE' },
        );
        const body = await parseJsonOrThrow(res, 'mediforce.imageCatalog.delete');
        return DeleteImageCatalogEntryOutputSchema.parse(body);
      },
      build: async (input) => {
        const validated = BuildImageCatalogVersionInputSchema.parse(input);
        const { namespace, ...buildBody } = validated;
        const qs = toSearchParams({ namespace });
        const res = await this.request(`/api/image-catalog/build${qs}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(buildBody),
        });
        const body = await parseJsonOrThrow(res, 'mediforce.imageCatalog.build');
        return BuildImageCatalogVersionOutputSchema.parse(body);
      },
      upload: async (input) => {
        const { namespace, context, ...fields } = UploadImageCatalogVersionInputSchema.parse(input);
        // multipart/form-data — let fetch set the boundary Content-Type. The
        // archive rides as a file; everything else is the contract as JSON.
        const form = new FormData();
        form.append('input', JSON.stringify(fields));
        form.append('context', new Blob([context], { type: BUILD_CONTEXT_MEDIA_TYPE }), 'context.tar');
        const res = await this.request(
          `/api/image-catalog/upload${toSearchParams({ namespace })}`,
          { method: 'POST', body: form },
        );
        const body = await parseJsonOrThrow(res, 'mediforce.imageCatalog.upload');
        return UploadImageCatalogVersionOutputSchema.parse(body);
      },
      publish: async (input) => {
        const { namespace, id, ...publishBody } = PublishImageCatalogVersionInputSchema.parse(input);
        const res = await this.request(
          `/api/image-catalog/${encodeURIComponent(id)}/publish${toSearchParams({ namespace })}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(publishBody),
          },
        );
        const body = await parseJsonOrThrow(res, 'mediforce.imageCatalog.publish');
        return PublishImageCatalogVersionOutputSchema.parse(body);
      },
      pull: async (input) => {
        const { namespace, ...pullBody } = PullImageCatalogVersionInputSchema.parse(input);
        const res = await this.request(`/api/image-catalog/pull${toSearchParams({ namespace })}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(pullBody),
        });
        const body = await parseJsonOrThrow(res, 'mediforce.imageCatalog.pull');
        return PullImageCatalogVersionOutputSchema.parse(body);
      },
      seed: async (input) => {
        const { namespace } = SeedImageCatalogEntriesInputSchema.parse(input);
        const res = await this.request(`/api/image-catalog/seed${toSearchParams({ namespace })}`, {
          method: 'POST',
        });
        const body = await parseJsonOrThrow(res, 'mediforce.imageCatalog.seed');
        return SeedImageCatalogEntriesOutputSchema.parse(body);
      },
      checkCommand: async (input) => {
        const validated = CheckImageCommandInputSchema.parse(input);
        const qs = toSearchParams({
          namespace: validated.namespace,
          image: validated.image,
          command: validated.command,
        });
        const res = await this.request(`/api/image-catalog/command-check${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.imageCatalog.checkCommand');
        return CheckImageCommandOutputSchema.parse(body);
      },
    };

    this.agentRuns = {
      list: async (input) => {
        const validated = ListAgentRunsInputSchema.parse(input ?? {});
        const qs = toSearchParams({
          namespace: validated.namespace,
          runId: validated.runId,
          stepId: validated.stepId,
          agentId: validated.agentId,
          limit: validated.limit !== undefined ? String(validated.limit) : undefined,
          cursor: validated.cursor,
          status: validated.status,
          cardStatus: validated.cardStatus,
          processInstanceId: validated.processInstanceIds,
          excludeExecutorType: validated.excludeExecutorType,
        });
        const res = await this.request(`/api/agent-runs${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.agentRuns.list');
        return ListAgentRunsOutputSchema.parse(body);
      },
      get: async (input) => {
        const validated = GetAgentRunInputSchema.parse(input);
        const res = await this.request(
          `/api/agent-runs/${encodeURIComponent(validated.agentRunId)}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.agentRuns.get');
        return GetAgentRunOutputSchema.parse(body);
      },
      cardStatusCounts: async (input) => {
        const validated = GetAgentRunCardStatusCountsInputSchema.parse(input ?? {});
        const qs = toSearchParams({
          namespace: validated.namespace,
          status: validated.status,
          processInstanceId: validated.processInstanceIds,
          excludeExecutorType: validated.excludeExecutorType,
        });
        const res = await this.request(`/api/agent-runs/card-status-counts${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.agentRuns.cardStatusCounts');
        return GetAgentRunCardStatusCountsOutputSchema.parse(body);
      },
      trajectory: async (input) => {
        const validated = GetAgentTrajectoryInputSchema.parse(input);
        const qs = toSearchParams({
          afterSeq: validated.afterSeq === undefined ? undefined : String(validated.afterSeq),
        });
        const res = await this.request(
          `/api/agent-runs/${encodeURIComponent(validated.agentRunId)}/trajectory${qs}`,
          { cache: 'no-store' },
        );
        const body = await parseJsonOrThrow(res, 'mediforce.agentRuns.trajectory');
        return GetAgentTrajectoryOutputSchema.parse(body);
      },
    };

    this.evaluation = {
      getBrief: async (input) => {
        const step = GetEvaluationBriefInputSchema.parse(input);
        return this.getJson(`/api/evaluation/briefs${toSearchParams(step)}`, GetEvaluationBriefOutputSchema, 'mediforce.evaluation.getBrief');
      },
      setBrief: async (input) => this.sendJson(
        'POST', '/api/evaluation/briefs', SetEvaluationBriefInputSchema.parse(input),
        SetEvaluationBriefOutputSchema, 'mediforce.evaluation.setBrief',
      ),
      listEvaluators: async (input) => {
        const validated = ListEvaluatorsInputSchema.parse(input);
        const qs = toSearchParams({
          namespace: validated.namespace,
          workflowName: validated.workflowName,
          stepId: validated.stepId,
          agentId: validated.agentId,
          includeArchived: validated.includeArchived === undefined ? undefined : String(validated.includeArchived),
        });
        return this.getJson(`/api/evaluation/evaluators${qs}`, ListEvaluatorsOutputSchema, 'mediforce.evaluation.listEvaluators');
      },
      getEvaluator: async (input) => {
        const { evaluatorId } = GetEvaluatorInputSchema.parse(input);
        return this.getJson(`/api/evaluation/evaluators/${encodeURIComponent(evaluatorId)}`, EvaluatorOutputSchema, 'mediforce.evaluation.getEvaluator');
      },
      createEvaluator: async (input) => this.sendJson(
        'POST', '/api/evaluation/evaluators', CreateEvaluatorInputSchema.parse(input),
        EvaluatorOutputSchema, 'mediforce.evaluation.createEvaluator',
      ),
      addEvaluatorVersion: async (input) => {
        const { evaluatorId, ...body } = AddEvaluatorVersionInputSchema.parse(input);
        return this.sendJson('POST', `/api/evaluation/evaluators/${encodeURIComponent(evaluatorId)}/versions`, body,
          EvaluatorOutputSchema, 'mediforce.evaluation.addEvaluatorVersion');
      },
      archiveEvaluator: async (input) => {
        const { evaluatorId, ...body } = ArchiveEvaluatorInputSchema.parse(input);
        return this.sendJson('POST', `/api/evaluation/evaluators/${encodeURIComponent(evaluatorId)}/archive`, body,
          EvaluatorOutputSchema, 'mediforce.evaluation.archiveEvaluator');
      },
      setEvaluatorProduction: async (input) => {
        const { evaluatorId, ...body } = SetEvaluatorProductionInputSchema.parse(input);
        return this.sendJson('POST', `/api/evaluation/evaluators/${encodeURIComponent(evaluatorId)}/production`, body,
          EvaluatorOutputSchema, 'mediforce.evaluation.setEvaluatorProduction');
      },
      approveEvaluatorSource: async (input) => {
        const { evaluatorId, ...body } = ApproveEvaluatorSourceInputSchema.parse(input);
        return this.sendJson('POST', `/api/evaluation/evaluators/${encodeURIComponent(evaluatorId)}/approve`, body,
          EvaluatorOutputSchema, 'mediforce.evaluation.approveEvaluatorSource');
      },
      previewEvaluator: async (input) => this.sendJson(
        'POST', '/api/evaluation/evaluators/preview', PreviewEvaluatorInputSchema.parse(input),
        PreviewEvaluatorOutputSchema, 'mediforce.evaluation.previewEvaluator',
      ),
      getAgentRunIo: async (input) => {
        const { agentRunId, namespace, agentId } = GetAgentRunIoInputSchema.parse(input);
        const qs = toSearchParams({ namespace, agentId });
        return this.getJson(`/api/evaluation/agent-runs/${encodeURIComponent(agentRunId)}/io${qs}`, GetAgentRunIoOutputSchema, 'mediforce.evaluation.getAgentRunIo');
      },
      listAgentProductionRuns: async (input) => {
        const validated = ListAgentProductionRunsInputSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace, agentId: validated.agentId, limit: String(validated.limit), cursor: validated.cursor });
        return this.getJson(`/api/evaluation/agent-production-runs${qs}`, ListAgentProductionRunsOutputSchema, 'mediforce.evaluation.listAgentProductionRuns');
      },
      listStepAgentRuns: async (input) => {
        const validated = ListStepAgentRunsInputSchema.parse(input);
        const qs = toSearchParams({
          namespace: validated.namespace,
          workflowName: validated.workflowName,
          stepId: validated.stepId,
          limit: String(validated.limit),
          cursor: validated.cursor,
        });
        return this.getJson(`/api/evaluation/agent-runs${qs}`, ListStepAgentRunsOutputSchema, 'mediforce.evaluation.listStepAgentRuns');
      },
      listCases: async (input) => {
        const validated = ListEvalCasesInputSchema.parse(input);
        const qs = toSearchParams({
          namespace: validated.namespace,
          workflowName: validated.workflowName,
          stepId: validated.stepId,
          agentId: validated.agentId,
          includeArchived: validated.includeArchived === undefined ? undefined : String(validated.includeArchived),
        });
        return this.getJson(`/api/evaluation/cases${qs}`, ListEvalCasesOutputSchema, 'mediforce.evaluation.listCases');
      },
      createCase: async (input) => this.sendJson(
        'POST', '/api/evaluation/cases', CreateEvalCaseInputSchema.parse(input),
        EvalCaseOutputSchema, 'mediforce.evaluation.createCase',
      ),
      createCaseFromAgentRun: async (input) => this.sendJson(
        'POST', '/api/evaluation/cases/from-agent-run', CreateEvalCaseFromAgentRunInputSchema.parse(input),
        EvalCaseOutputSchema, 'mediforce.evaluation.createCaseFromAgentRun',
      ),
      createPerturbedCase: async (input) => this.sendJson(
        'POST', '/api/evaluation/cases/perturbed', CreatePerturbedEvalCaseInputSchema.parse(input),
        EvalCaseOutputSchema, 'mediforce.evaluation.createPerturbedCase',
      ),
      archiveCase: async (input) => {
        const { caseId, ...body } = ArchiveEvalCaseInputSchema.parse(input);
        return this.sendJson('POST', `/api/evaluation/cases/${encodeURIComponent(caseId)}/archive`, body,
          EvalCaseOutputSchema, 'mediforce.evaluation.archiveCase');
      },
      updateCase: async (input) => {
        const { caseId, ...body } = UpdateEvalCaseInputSchema.parse(input);
        return this.sendJson('PATCH', `/api/evaluation/cases/${encodeURIComponent(caseId)}`, body,
          EvalCaseOutputSchema, 'mediforce.evaluation.updateCase');
      },
      listDatasets: async (input) => {
        const step = ListEvalDatasetsInputSchema.parse(input);
        return this.getJson(`/api/evaluation/datasets${toSearchParams(step)}`, ListEvalDatasetsOutputSchema, 'mediforce.evaluation.listDatasets');
      },
      saveDataset: async (input) => this.sendJson(
        'POST', '/api/evaluation/datasets', SaveEvalDatasetInputSchema.parse(input),
        SaveEvalDatasetOutputSchema, 'mediforce.evaluation.saveDataset',
      ),
      getMcpPolicy: async (input) => {
        const step = GetMcpEvalPolicyInputSchema.parse(input);
        return this.getJson(`/api/evaluation/mcp-policy${toSearchParams(step)}`, GetMcpEvalPolicyOutputSchema, 'mediforce.evaluation.getMcpPolicy');
      },
      setMcpPolicy: async (input) => this.sendJson(
        'PUT', '/api/evaluation/mcp-policy', SetMcpEvalPolicyInputSchema.parse(input),
        SetMcpEvalPolicyOutputSchema, 'mediforce.evaluation.setMcpPolicy',
      ),
      estimateRun: async (input) => this.sendJson(
        'POST', '/api/evaluation/runs/estimate', EstimateEvalRunInputSchema.parse(input),
        EstimateEvalRunOutputSchema, 'mediforce.evaluation.estimateRun',
      ),
      prepareRun: async (input) => this.sendJson(
        'POST', '/api/evaluation/runs', PrepareEvalRunInputSchema.parse(input),
        EvalRunOutputSchema, 'mediforce.evaluation.prepareRun',
      ),
      startRun: async (input) => {
        const { evalRunId, ...body } = StartEvalRunInputSchema.parse(input);
        return this.sendJson('POST', `/api/evaluation/runs/${encodeURIComponent(evalRunId)}/start`, body,
          EvalRunOutputSchema, 'mediforce.evaluation.startRun');
      },
      getRun: async (input) => {
        const { evalRunId } = GetEvalRunInputSchema.parse(input);
        return this.getJson(`/api/evaluation/runs/${encodeURIComponent(evalRunId)}`, EvalRunOutputSchema, 'mediforce.evaluation.getRun');
      },
      listRuns: async (input) => {
        const step = ListEvalRunsInputSchema.parse(input);
        return this.getJson(`/api/evaluation/runs${toSearchParams(step)}`, ListEvalRunsOutputSchema, 'mediforce.evaluation.listRuns');
      },
      cancelRun: async (input) => {
        const { evalRunId } = CancelEvalRunInputSchema.parse(input);
        return this.sendJson('POST', `/api/evaluation/runs/${encodeURIComponent(evalRunId)}/cancel`, undefined,
          EvalRunOutputSchema, 'mediforce.evaluation.cancelRun');
      },
      prepareComparison: async (input) => this.sendJson(
        'POST', '/api/evaluation/comparisons', PrepareComparisonInputSchema.parse(input),
        ComparisonOutputSchema, 'mediforce.evaluation.prepareComparison',
      ),
      startComparison: async (input) => {
        const { comparisonId, ...body } = StartComparisonInputSchema.parse(input);
        return this.sendJson('POST', `/api/evaluation/comparisons/${encodeURIComponent(comparisonId)}/start`, body,
          ComparisonOutputSchema, 'mediforce.evaluation.startComparison');
      },
      getComparison: async (input) => {
        const { comparisonId } = GetComparisonInputSchema.parse(input);
        return this.getJson(`/api/evaluation/comparisons/${encodeURIComponent(comparisonId)}`, ComparisonOutputSchema, 'mediforce.evaluation.getComparison');
      },
      listComparisons: async (input) => {
        const subject = ListComparisonsInputSchema.parse(input);
        return this.getJson(`/api/evaluation/comparisons${toSearchParams(subject)}`, ListComparisonsOutputSchema, 'mediforce.evaluation.listComparisons');
      },
      cancelComparison: async (input) => {
        const { comparisonId } = CancelComparisonInputSchema.parse(input);
        return this.sendJson('POST', `/api/evaluation/comparisons/${encodeURIComponent(comparisonId)}/cancel`, undefined,
          ComparisonOutputSchema, 'mediforce.evaluation.cancelComparison');
      },
      applyVariant: async (input) => {
        const { comparisonId, ...body } = ApplyVariantInputSchema.parse(input);
        return this.sendJson('POST', `/api/evaluation/comparisons/${encodeURIComponent(comparisonId)}/apply-variant`, body,
          ApplyVariantOutputSchema, 'mediforce.evaluation.applyVariant');
      },
      getRunFailures: async (input) => {
        const { evalRunId, limit } = GetEvalRunFailuresInputSchema.parse(input);
        const qs = toSearchParams({ limit: String(limit) });
        return this.getJson(`/api/evaluation/runs/${encodeURIComponent(evalRunId)}/failures${qs}`, GetEvalRunFailuresOutputSchema, 'mediforce.evaluation.getRunFailures');
      },
      getTrial: async (input) => {
        const { evalRunId, trialId } = GetEvalTrialInputSchema.parse(input);
        return this.getJson(`/api/evaluation/runs/${encodeURIComponent(evalRunId)}/trials/${encodeURIComponent(trialId)}`,
          GetEvalTrialOutputSchema, 'mediforce.evaluation.getTrial');
      },
      reviewJudgeVerdict: async (input) => {
        const { evalRunId, ...body } = ReviewJudgeVerdictInputSchema.parse(input);
        return this.sendJson('POST', `/api/evaluation/runs/${encodeURIComponent(evalRunId)}/judge-reviews`, body,
          ReviewJudgeVerdictOutputSchema, 'mediforce.evaluation.reviewJudgeVerdict');
      },
      getAcceptanceCriteria: async (input) => {
        const step = GetAcceptanceCriteriaInputSchema.parse(input);
        return this.getJson(`/api/evaluation/acceptance-criteria${toSearchParams(step)}`, GetAcceptanceCriteriaOutputSchema, 'mediforce.evaluation.getAcceptanceCriteria');
      },
      setAcceptanceCriteria: async (input) => this.sendJson(
        'POST', '/api/evaluation/acceptance-criteria', SetAcceptanceCriteriaInputSchema.parse(input),
        SetAcceptanceCriteriaOutputSchema, 'mediforce.evaluation.setAcceptanceCriteria',
      ),
      getQualification: async (input) => {
        const validated = GetStepQualificationInputSchema.parse(input);
        const qs = toSearchParams({
          namespace: validated.namespace,
          workflowName: validated.workflowName,
          stepId: validated.stepId,
          agentId: validated.agentId,
          definitionVersion: validated.definitionVersion === undefined ? undefined : String(validated.definitionVersion),
        });
        return this.getJson(`/api/evaluation/qualification${qs}`, GetStepQualificationOutputSchema, 'mediforce.evaluation.getQualification');
      },
      listAgentValidations: async (input) => {
        const validated = ListAgentValidationsInputSchema.parse(input);
        return this.getJson(
          `/api/evaluation/qualification/agents${toSearchParams({ namespace: validated.namespace })}`,
          ListAgentValidationsOutputSchema, 'mediforce.evaluation.listAgentValidations',
        );
      },
      getWorkflowValidation: async (input) => {
        const workflow = GetWorkflowValidationInputSchema.parse(input);
        return this.getJson(`/api/evaluation/workflow-validation${toSearchParams(workflow)}`,
          GetWorkflowValidationOutputSchema, 'mediforce.evaluation.getWorkflowValidation');
      },
      signQualification: async (input) => this.sendJson(
        'POST', '/api/evaluation/qualification', SignStepQualificationInputSchema.parse(input),
        SignStepQualificationOutputSchema, 'mediforce.evaluation.signQualification',
      ),
      getDrift: async (input) => {
        const validated = GetStepDriftInputSchema.parse(input);
        const qs = toSearchParams({
          namespace: validated.namespace,
          workflowName: validated.workflowName,
          stepId: validated.stepId,
          window: validated.window === undefined ? undefined : String(validated.window),
          threshold: validated.threshold === undefined ? undefined : String(validated.threshold),
        });
        return this.getJson(`/api/evaluation/drift${qs}`, GetStepDriftOutputSchema, 'mediforce.evaluation.getDrift');
      },
      askAssistant: async (input, options) => {
        const body = AskEvaluationAssistantInputSchema.parse(input);
        const ctx = 'mediforce.evaluation.askAssistant';
        if (options?.onProgress === undefined) {
          return this.sendJson('POST', '/api/evaluation/assistant', body, AskEvaluationAssistantOutputSchema, ctx, options?.signal);
        }
        return this.sendWithProgress('/api/evaluation/assistant', body, AskEvaluationAssistantOutputSchema,
          EvaluationAssistantProgressSchema, options.onProgress, ctx, options.signal);
      },
    };

    this.scores = {
      list: async (input) => {
        const validated = ListScoresInputSchema.parse(input ?? {});
        const qs = toSearchParams({
          namespace: validated.namespace,
          agentRunId: validated.agentRunId,
          runId: validated.runId,
          stepId: validated.stepId,
          name: validated.name,
          limit: validated.limit !== undefined ? String(validated.limit) : undefined,
        });
        const res = await this.request(`/api/scores${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.scores.list');
        return ListScoresOutputSchema.parse(body);
      },
    };

    this.monitoring = {
      summary: async (input) => {
        const validated = MonitoringSummaryInputSchema.parse(input);
        const res = await this.request(
          `/api/namespaces/${encodeURIComponent(validated.handle)}/monitoring/summary`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.monitoring.summary');
        return GetMonitoringSummaryOutputSchema.parse(body);
      },
    };

    this.workflowMonitoring = {
      stats: async (input) => {
        const validated = GetWorkflowMonitoringStatsInputSchema.parse(input);
        const qs = toSearchParams({
          namespace: validated.namespace,
          workflowName: validated.workflowName,
          version: validated.version === undefined ? undefined : String(validated.version),
          since: validated.since,
          until: validated.until,
        });
        return this.getJson(`/api/workflow-monitoring/stats${qs}`, GetWorkflowMonitoringStatsOutputSchema, 'mediforce.workflowMonitoring.stats');
      },
      timeline: async (input) => {
        const validated = GetWorkflowMonitoringTimelineInputSchema.parse(input);
        const qs = toSearchParams({
          namespace: validated.namespace,
          workflowName: validated.workflowName,
          stepId: validated.stepId,
          version: validated.version === undefined ? undefined : String(validated.version),
          since: validated.since,
          until: validated.until,
          bucketUnit: validated.bucketUnit,
        });
        return this.getJson(`/api/workflow-monitoring/timeline${qs}`, GetWorkflowMonitoringTimelineOutputSchema, 'mediforce.workflowMonitoring.timeline');
      },
      runs: async (input) => {
        const validated = GetWorkflowMonitoringRunsInputSchema.parse(input);
        const qs = toSearchParams({
          namespace: validated.namespace,
          workflowName: validated.workflowName,
          stepId: validated.stepId,
          version: validated.version === undefined ? undefined : String(validated.version),
          since: validated.since,
          until: validated.until,
        });
        return this.getJson(`/api/workflow-monitoring/runs${qs}`, GetWorkflowMonitoringRunsOutputSchema, 'mediforce.workflowMonitoring.runs');
      },
      askAssistant: async (input, options) => {
        const body = AskWorkflowMonitoringAssistantInputSchema.parse(input);
        const ctx = 'mediforce.workflowMonitoring.askAssistant';
        if (options?.onProgress === undefined) {
          return this.sendJson('POST', '/api/workflow-monitoring/assistant', body, AskWorkflowMonitoringAssistantOutputSchema, ctx, options?.signal);
        }
        return this.sendWithProgress('/api/workflow-monitoring/assistant', body, AskWorkflowMonitoringAssistantOutputSchema,
          WorkflowMonitoringAssistantProgressSchema, options.onProgress, ctx, options.signal);
      },
    };

    this.users = {
      listMembers: async (input) => {
        const validated = ListNamespaceMembersInputSchema.parse(input);
        const qs = toSearchParams({ namespace: validated.namespace });
        const res = await this.request(`/api/users/members${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.users.listMembers');
        return ListNamespaceMembersOutputSchema.parse(body);
      },
      invite: async (input) => {
        const validated = InviteUserInputSchema.parse(input);
        const res = await this.request('/api/users/invite', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(validated),
        });
        const body = await parseJsonOrThrow(res, 'mediforce.users.invite');
        return InviteUserOutputSchema.parse(body);
      },
      resendInvite: async (input) => {
        const validated = ResendInviteInputSchema.parse(input);
        const res = await this.request('/api/users/resend-invite', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(validated),
        });
        const body = await parseJsonOrThrow(res, 'mediforce.users.resendInvite');
        return ResendInviteOutputSchema.parse(body);
      },
      me: async (input) => {
        const qs = input?.uid !== undefined && input.uid !== ''
          ? toSearchParams({ uid: input.uid })
          : '';
        const res = await this.request(`/api/users/me${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.users.me');
        return GetMeOutputSchema.parse(body);
      },
      clearMustChangePassword: async (input) => {
        const validated = ClearMustChangePasswordInputSchema.parse(input ?? {});
        return this.sendJson(
          'POST',
          '/api/users/me/clear-must-change-password',
          validated,
          ClearMustChangePasswordOutputSchema,
          'mediforce.users.clearMustChangePassword',
        );
      },
      setPassword: async (input) => {
        const validated = SetPasswordInputSchema.parse(input);
        return this.sendJson(
          'POST',
          '/api/users/set-password',
          validated,
          SetPasswordOutputSchema,
          'mediforce.users.setPassword',
        );
      },
    };

    this.namespaces = {
      get: async (input) => {
        const validated = GetNamespaceInputSchema.parse(input);
        const res = await this.request(
          `/api/namespaces/${encodeURIComponent(validated.handle)}`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.namespaces.get');
        return GetNamespaceOutputSchema.parse(body);
      },
      create: async (input) => {
        const validated = CreateNamespaceInputSchema.parse(input);
        const res = await this.request('/api/namespaces', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(validated),
        });
        const body = await parseJsonOrThrow(res, 'mediforce.namespaces.create');
        return CreateNamespaceOutputSchema.parse(body);
      },
      update: async (input) => {
        const validated = UpdateNamespaceInputSchema.parse(input);
        const body = UpdateNamespaceBodySchema.parse(input);
        return this.sendJson(
          'PATCH',
          `/api/namespaces/${encodeURIComponent(validated.handle)}`,
          body,
          UpdateNamespaceOutputSchema,
          'mediforce.namespaces.update',
        );
      },
      delete: async (input) => {
        const validated = DeleteNamespaceInputSchema.parse(input);
        return this.sendJson(
          'DELETE',
          `/api/namespaces/${encodeURIComponent(validated.handle)}`,
          undefined,
          DeleteNamespaceOutputSchema,
          'mediforce.namespaces.delete',
        );
      },
      reset: async (input) => {
        const validated = ResetNamespaceInputSchema.parse(input);
        return this.sendJson(
          'POST',
          `/api/namespaces/${encodeURIComponent(validated.handle)}/reset`,
          undefined,
          ResetNamespaceOutputSchema,
          'mediforce.namespaces.reset',
        );
      },
      leave: async (input) => {
        const validated = LeaveNamespaceInputSchema.parse(input);
        return this.sendJson(
          'POST',
          `/api/namespaces/${encodeURIComponent(validated.handle)}/leave`,
          undefined,
          LeaveNamespaceOutputSchema,
          'mediforce.namespaces.leave',
        );
      },
      removeMember: async (input) => {
        const validated = RemoveNamespaceMemberInputSchema.parse(input);
        return this.sendJson(
          'DELETE',
          `/api/namespaces/${encodeURIComponent(validated.handle)}/members/${encodeURIComponent(validated.uid)}`,
          undefined,
          RemoveNamespaceMemberOutputSchema,
          'mediforce.namespaces.removeMember',
        );
      },
      updateMemberRole: async (input) => {
        const validated = UpdateNamespaceMemberRoleInputSchema.parse(input);
        const body = UpdateNamespaceMemberRoleBodySchema.parse(input);
        return this.sendJson(
          'PATCH',
          `/api/namespaces/${encodeURIComponent(validated.handle)}/members/${encodeURIComponent(validated.uid)}`,
          body,
          UpdateNamespaceMemberRoleOutputSchema,
          'mediforce.namespaces.updateMemberRole',
        );
      },
      setMyModelSettings: async (input) => {
        const validated = SetMyModelSettingsInputSchema.parse(input);
        const body = SetMyModelSettingsBodySchema.parse(validated);
        return this.sendJson(
          'PUT',
          `/api/namespaces/${encodeURIComponent(validated.handle)}/model-settings`,
          body,
          SetMyModelSettingsOutputSchema,
          'mediforce.namespaces.setMyModelSettings',
        );
      },
      setMemberRoles: async (input) => {
        const validated = SetNamespaceMemberRolesInputSchema.parse(input);
        const body = SetNamespaceMemberRolesBodySchema.parse(validated);
        return this.sendJson(
          'PUT',
          `/api/namespaces/${encodeURIComponent(validated.handle)}/members/${encodeURIComponent(validated.uid)}/roles`,
          body,
          SetNamespaceMemberRolesOutputSchema,
          'mediforce.namespaces.setMemberRoles',
        );
      },
    };

    this.joinLinks = {
      create: async (input) => {
        const validated = CreateJoinLinkInputSchema.parse(input);
        const { namespaceHandle, ...body } = validated;
        return this.sendJson(
          'POST',
          `/api/namespaces/${encodeURIComponent(namespaceHandle)}/join-links`,
          body,
          CreateJoinLinkOutputSchema,
          'mediforce.joinLinks.create',
        );
      },
      list: async (input) => {
        const validated = ListJoinLinksInputSchema.parse(input);
        const res = await this.request(
          `/api/namespaces/${encodeURIComponent(validated.namespaceHandle)}/join-links`,
        );
        const body = await parseJsonOrThrow(res, 'mediforce.joinLinks.list');
        return ListJoinLinksOutputSchema.parse(body);
      },
      revoke: async (input) => {
        const validated = RevokeJoinLinkInputSchema.parse(input);
        return this.sendJson(
          'DELETE',
          `/api/namespaces/${encodeURIComponent(validated.namespaceHandle)}/join-links/${encodeURIComponent(validated.id)}`,
          undefined,
          RevokeJoinLinkOutputSchema,
          'mediforce.joinLinks.revoke',
        );
      },
    };

    this.tokens = {
      create: async (input) => {
        const validated = CreatePersonalAccessTokenInputSchema.parse(input);
        return this.sendJson(
          'POST',
          '/api/tokens',
          validated,
          CreatePersonalAccessTokenOutputSchema,
          'mediforce.tokens.create',
        );
      },
      list: async (input = {}) => {
        const validated = ListPersonalAccessTokensInputSchema.parse(input);
        const res = await this.request(`/api/tokens${toSearchParams({ uid: validated.uid })}`);
        const body = await parseJsonOrThrow(res, 'mediforce.tokens.list');
        return ListPersonalAccessTokensOutputSchema.parse(body);
      },
      revoke: async (input) => {
        const validated = RevokePersonalAccessTokenInputSchema.parse(input);
        return this.sendJson(
          'DELETE',
          `/api/tokens/${encodeURIComponent(validated.id)}`,
          undefined,
          RevokePersonalAccessTokenOutputSchema,
          'mediforce.tokens.revoke',
        );
      },
    };

    const webhookSubscriptionsPath = (namespaceHandle: string, id?: string, action?: string) =>
      `/api/namespaces/${encodeURIComponent(namespaceHandle)}/webhook-subscriptions`
      + (id === undefined ? '' : `/${encodeURIComponent(id)}`)
      + (action === undefined ? '' : `/${action}`);

    this.webhookSubscriptions = {
      list: async (input) => {
        const validated = ListWebhookSubscriptionsInputSchema.parse(input);
        const res = await this.request(webhookSubscriptionsPath(validated.namespaceHandle));
        const body = await parseJsonOrThrow(res, 'mediforce.webhookSubscriptions.list');
        return ListWebhookSubscriptionsOutputSchema.parse(body);
      },
      create: async (input) => {
        const { namespaceHandle, ...body } = CreateWebhookSubscriptionInputSchema.parse(input);
        return this.sendJson(
          'POST',
          webhookSubscriptionsPath(namespaceHandle),
          body,
          CreateWebhookSubscriptionOutputSchema,
          'mediforce.webhookSubscriptions.create',
        );
      },
      update: async (input) => {
        const { namespaceHandle, id, ...body } = UpdateWebhookSubscriptionInputSchema.parse(input);
        return this.sendJson(
          'PATCH',
          webhookSubscriptionsPath(namespaceHandle, id),
          body,
          UpdateWebhookSubscriptionOutputSchema,
          'mediforce.webhookSubscriptions.update',
        );
      },
      delete: async (input) => {
        const validated = DeleteWebhookSubscriptionInputSchema.parse(input);
        return this.sendJson(
          'DELETE',
          webhookSubscriptionsPath(validated.namespaceHandle, validated.id),
          undefined,
          DeleteWebhookSubscriptionOutputSchema,
          'mediforce.webhookSubscriptions.delete',
        );
      },
      test: async (input) => {
        const validated = TestWebhookSubscriptionInputSchema.parse(input);
        return this.sendJson(
          'POST',
          webhookSubscriptionsPath(validated.namespaceHandle, validated.id, 'test'),
          undefined,
          TestWebhookSubscriptionOutputSchema,
          'mediforce.webhookSubscriptions.test',
        );
      },
    };

    this.webhookDeliveries = {
      list: async (input) => {
        const { namespaceHandle, limit, ...filters } = ListWebhookDeliveriesInputSchema.parse(input);
        const qs = toSearchParams({ ...filters, limit: limit === undefined ? undefined : String(limit) });
        const res = await this.request(`/api/namespaces/${encodeURIComponent(namespaceHandle)}/webhook-deliveries${qs}`);
        const body = await parseJsonOrThrow(res, 'mediforce.webhookDeliveries.list');
        return ListWebhookDeliveriesOutputSchema.parse(body);
      },
    };

    this.config = {
      get: async (input) => {
        const validated = GetConfigInputSchema.parse(input);
        const qs = `?key=${encodeURIComponent(validated.key)}`;
        const res = await this.request(`/api/config${qs}`);
        const responseBody = await parseJsonOrThrow(res, 'mediforce.config.get');
        return GetConfigOutputSchema.parse(responseBody);
      },
      getByPrefix: async (input) => {
        const validated = GetConfigByPrefixInputSchema.parse(input);
        const qs = `?prefix=${encodeURIComponent(validated.prefix)}`;
        const res = await this.request(`/api/config${qs}`);
        const responseBody = await parseJsonOrThrow(res, 'mediforce.config.getByPrefix');
        return GetConfigByPrefixOutputSchema.parse(responseBody);
      },
      set: async (input) => {
        const validated = SetConfigInputSchema.parse(input);
        return this.sendJson(
          'PUT',
          '/api/config',
          { key: validated.key, value: validated.value },
          SetConfigOutputSchema,
          'mediforce.config.set',
        );
      },
      testWebhook: async () => {
        return this.sendJson(
          'POST',
          '/api/config/test-webhook',
          undefined,
          TestWebhookOutputSchema,
          'mediforce.config.testWebhook',
        );
      },
    };
  }

  private async request(path: string, init?: RequestInit): Promise<Response> {
    const authHeaders = await this.buildAuthHeaders();
    const headers = new Headers(init?.headers);
    for (const [key, value] of Object.entries(authHeaders)) {
      if (!headers.has(key)) headers.set(key, value);
    }
    const base = this.clientConfig.baseUrl ?? '';
    const fetchImpl = this.clientConfig.fetch ?? globalThis.fetch;
    return fetchImpl(`${base}${path}`, { ...init, headers });
  }

  /**
   * Mutation helper — `request(method, body)` → `parseJsonOrThrow` →
   * `outputSchema.parse(body)`. Callsites pre-validate input via
   * `<InputSchema>.parse` so `path` / `body` are typed; this helper covers
   * everything past that, giving the mutation methods a single shared seam.
   *
   * `body` is `undefined` for verb-only mutations (POST with no payload —
   * e.g. `cowork.voiceEphemeralKey`, `tasks.claim`). When set, the helper
   * attaches `Content-Type: application/json` and serializes.
   */
  private async sendJson<TOut>(
    method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    path: string,
    body: unknown,
    outputSchema: { parse: (b: unknown) => TOut },
    ctx: string,
    signal?: AbortSignal,
  ): Promise<TOut> {
    const init: RequestInit = { method };
    if (signal !== undefined) init.signal = signal;
    if (body !== undefined) {
      init.headers = { 'Content-Type': 'application/json' };
      init.body = JSON.stringify(body);
    }
    const res = await this.request(path, init);
    return outputSchema.parse(await parseJsonOrThrow(res, ctx));
  }

  /**
   * POST to a route built with `createProgressRouteAdapter`, asking for its
   * NDJSON stream: each `{ progress }` line goes to `onProgress`, the
   * `{ result }` line is returned, and an `{ error }` line throws as the JSON
   * route would. An error before the stream opens is an ordinary JSON error.
   */
  private async sendWithProgress<TOut, TProgress>(
    path: string,
    body: unknown,
    outputSchema: { parse: (b: unknown) => TOut },
    progressSchema: { parse: (b: unknown) => TProgress },
    onProgress: (event: TProgress) => void,
    ctx: string,
    signal?: AbortSignal,
  ): Promise<TOut> {
    const init: RequestInit = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
      body: JSON.stringify(body),
    };
    if (signal !== undefined) init.signal = signal;
    const res = await this.request(path, init);
    if (res.ok === false || res.body === null || res.headers.get('Content-Type')?.startsWith('application/x-ndjson') !== true) {
      return outputSchema.parse(await parseJsonOrThrow(res, ctx));
    }

    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffered = '';
    for (;;) {
      const { done, value } = await reader.read();
      buffered += value ?? '';
      const lines = buffered.split('\n');
      buffered = done ? '' : lines.pop()!;
      for (const line of lines) {
        if (line.trim() === '') continue;
        const message = JSON.parse(line) as Record<string, unknown>;
        if ('progress' in message) {
          onProgress(progressSchema.parse(message.progress));
        } else if ('result' in message) {
          return outputSchema.parse(message.result);
        } else {
          const extracted = extractErrorEnvelope(message);
          const code = ApiErrorCodeSchema.safeParse(extracted.code);
          throw new ApiError(
            code.success ? httpStatusForApiErrorCode(code.data) : 500,
            extracted.message ?? `${ctx} failed`,
            message,
            extracted.code,
            extracted.details,
          );
        }
      }
      if (done) throw new ApiError(502, `${ctx} ended without a result`, null);
    }
  }

  /** Query helper — `request(path)` → `parseJsonOrThrow` → `outputSchema.parse(body)`. */
  private async getJson<TOut>(path: string, outputSchema: { parse: (b: unknown) => TOut }, ctx: string): Promise<TOut> {
    const res = await this.request(path);
    return outputSchema.parse(await parseJsonOrThrow(res, ctx));
  }

  private async buildAuthHeaders(): Promise<Record<string, string>> {
    if (this.clientConfig.apiKey !== undefined) {
      return { 'X-Api-Key': this.clientConfig.apiKey };
    }
    if (this.clientConfig.bearerToken !== undefined) {
      const token = await this.clientConfig.bearerToken();
      return token === null ? {} : { Authorization: `Bearer ${token}` };
    }
    return {};
  }
}

function toSearchParams(
  input: Record<string, string | readonly string[] | null | undefined>,
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    } else {
      params.set(key, value as string);
    }
  }
  const qs = params.toString();
  return qs.length > 0 ? `?${qs}` : '';
}

/**
 * Extract the file name from an RFC 6266 `Content-Disposition` header.
 * Prefers the percent-encoded `filename*` parameter (full Unicode), falls
 * back to the quoted `filename`, returns null when neither parses.
 */
function fileNameFromContentDisposition(header: string | null): string | null {
  if (header === null) return null;
  const extendedMatch = header.match(/filename\*=UTF-8''([^;]+)/i);
  if (extendedMatch !== null) {
    try {
      return decodeURIComponent(extendedMatch[1]);
    } catch {
      return null;
    }
  }
  const quotedMatch = header.match(/filename="((?:[^"\\]|\\.)*)"/);
  if (quotedMatch !== null) {
    return quotedMatch[1].replace(/\\(.)/g, '$1');
  }
  return null;
}

async function parseJsonOrThrow(res: Response, context: string): Promise<unknown> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const extracted = extractErrorEnvelope(body);
    const message = extracted.message ?? `${context} failed with status ${res.status}`;
    throw new ApiError(res.status, message, body, extracted.code, extracted.details);
  }
  return body;
}

/**
 * Pull the error message out of the response body. Supports both shapes:
 *   - ADR-0005 §1 typed envelope: `{ error: { code, message, details? } }`
 *   - Legacy string envelope: `{ error: string }` (Phase 1 routes that
 *     haven't migrated to the typed adapter yet).
 *
 * The legacy branch will go away when every route is on `createRouteAdapter`,
 * but until then both must round-trip cleanly through the client.
 *
 * The `code` cast is honest for known codes — unknown server codes (version
 * drift) flow through as `ApiErrorCode` strings the client doesn't recognise.
 * Callers comparing `err.code === 'not_found'` simply miss; they don't crash.
 */
function extractErrorEnvelope(body: unknown): {
  message?: string;
  code?: ApiErrorCode;
  details?: unknown;
} {
  const parsed = ApiErrorEnvelopeSchema.safeParse(body);
  if (!parsed.success) return {};
  const { error } = parsed.data;
  if (typeof error === 'string') return { message: error };
  return { message: error.message, code: error.code as ApiErrorCode, details: error.details };
}
