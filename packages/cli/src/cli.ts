/**
 * `mediforce` CLI entrypoint.
 *
 * Subcommand dispatch via a nested map: `branch -> leaf -> CommandFn`. The
 * map drives both the help text (auto-generated from each `defineCommand`'s
 * meta) and execution. Leaves are citty-wrapped commands from
 * `./commands/*` — each already a `(input) => Promise<number>`.
 *
 * Exit codes:
 *   0 — success
 *   1 — operational failure (HTTP error, validation error, file not found)
 *   2 — usage error (unknown command, missing required flag)
 */

import { assistantAskCommand } from './commands/assistant-ask';
import { assistantInstructionsGetCommand } from './commands/assistant-instructions-get';
import { assistantInstructionsSetCommand } from './commands/assistant-instructions-set';
import {
  assistantConversationsDeleteCommand,
  assistantConversationsGetCommand,
  assistantConversationsLinkCommand,
  assistantConversationsListCommand,
} from './commands/assistant-conversations';
import { workflowRegisterCommand } from './commands/workflow-register';
import { workflowValidateCommand } from './commands/workflow-validate';
import { workflowSchemaCommand } from './commands/workflow-schema';
import { workflowImportCommand } from './commands/workflow-import';
import { workflowListCommand } from './commands/workflow-list';
import { workflowListVersionsCommand } from './commands/workflow-list-versions';
import { workflowGetCommand } from './commands/workflow-get';
import { runGetCommand } from './commands/run-get';
import { runListCommand } from './commands/run-list';
import { runFilesCommand } from './commands/run-files';
import { runDownloadCommand } from './commands/run-download';
import { runStartCommand } from './commands/run-start';
import { runCancelCommand } from './commands/run-cancel';
import { runRetryCommand } from './commands/run-retry';
import { runArchiveCommand } from './commands/run-archive';
import { runBulkCancelCommand, runBulkArchiveCommand } from './commands/run-bulk';
import { runLogsCommand } from './commands/run-logs';
import { runWatchCommand } from './commands/run-watch';
import { workflowArchiveCommand } from './commands/workflow-archive';
import { workflowSetVisibilityCommand } from './commands/workflow-set-visibility';
import { workflowSetDefaultVersionCommand } from './commands/workflow-set-default-version';
import { workflowAccessCommand, workflowSetAccessCommand } from './commands/workflow-access';
import { workflowCopyCommand } from './commands/workflow-copy';
import { workflowDeleteCommand } from './commands/workflow-delete';
import {
  workflowTriggerListCommand,
  workflowTriggerAddCommand,
  workflowTriggerUpdateCommand,
  workflowTriggerStartCommand,
  workflowTriggerStopCommand,
  workflowTriggerRemoveCommand,
  workflowTriggerExportCommand,
  workflowTriggerImportCommand,
} from './commands/workflow-trigger';
import {
  systemStatusCommand,
  systemImagesCommand,
  systemDiskCommand,
  systemRmiCommand,
  systemDeploymentAdminCommand,
  systemPruneImagesCommand,
} from './commands/system-status';
import {
  imagesListCommand,
  imagesShowCommand,
  imagesCreateCommand,
  imagesUpdateCommand,
  imagesDeleteCommand,
  imagesBuildCommand,
  imagesPublishCommand,
  imagesPullCommand,
  imagesSeedCommand,
  imagesCheckCommandCommand,
} from './commands/images';
import { emailStatusCommand } from './commands/email-status';
import { systemCreditsCommand } from './commands/system-credits';
import { agentListCommand } from './commands/agent-list';
import { toolCatalogListCommand } from './commands/tool-catalog-list';
import { toolCatalogAddCommand } from './commands/tool-catalog-add';
import { toolCatalogDiscoverCommand } from './commands/tool-catalog-discover';
import {
  skillListCommand,
  skillGetCommand,
  skillCreateCommand,
  skillUpdateCommand,
  skillDeleteCommand,
  skillImportCommand,
  skillShareCommand,
  skillUnshareCommand,
  skillListSharesCommand,
} from './commands/skill';
import { agentGetCommand } from './commands/agent-get';
import { agentVersionsCommand } from './commands/agent-versions';
import { agentDeleteCommand } from './commands/agent-delete';
import { agentSetVisibilityCommand } from './commands/agent-set-visibility';
import { agentSetImageCommand } from './commands/agent-set-image';
import { agentSetSkillsCommand } from './commands/agent-set-skills';
import { agentShareCommand, agentUnshareCommand, agentListSharesCommand } from './commands/agent-share';
import { agentCreateCommand } from './commands/agent-create';
import { agentAssistantAskCommand } from './commands/agent-assistant-ask';
import { modelListCommand } from './commands/model-list';
import { modelGetCommand } from './commands/model-get';
import { modelSyncCommand } from './commands/model-sync';
import { modelValidateCommand } from './commands/model-validate';
import { secretSetCommand } from './commands/secret-set';
import { secretListCommand } from './commands/secret-list';
import { secretDeleteCommand } from './commands/secret-delete';
import { auditListCommand } from './commands/audit-list';
import { taskListCommand } from './commands/task-list';
import { taskGetCommand } from './commands/task-get';
import { taskContextCommand } from './commands/task-context';
import { taskClaimCommand } from './commands/task-claim';
import { taskCompleteCommand } from './commands/task-complete';
import { coworkGetCommand } from './commands/cowork-get';
import { coworkGetByInstanceCommand } from './commands/cowork-get-by-instance';
import { coworkListCommand } from './commands/cowork-list';
import { coworkChatCommand } from './commands/cowork-chat';
import { usersMeCommand } from './commands/users-me';
import { usersClearMustChangePasswordCommand } from './commands/users-clear-must-change-password';
import { usersInviteCommand } from './commands/users-invite';
import { namespaceGetCommand } from './commands/namespace-get';
import { namespaceListMembersCommand } from './commands/namespace-list-members';
import { namespaceCreateCommand } from './commands/namespace-create';
import { agentRunListCommand } from './commands/agent-run-list';
import { agentRunGetCommand } from './commands/agent-run-get';
import { agentRunTrajectoryCommand } from './commands/agent-run-trajectory';
import { scoreListCommand } from './commands/score-list';
import { evalBriefGetCommand, evalBriefSetCommand } from './commands/eval-brief';
import {
  evalEvaluatorApproveCommand,
  evalEvaluatorArchiveCommand,
  evalEvaluatorProductionCommand,
  evalDriftCommand,
  evalEvaluatorCreateCommand,
  evalEvaluatorListCommand,
  evalEvaluatorPreviewCommand,
  evalEvaluatorVersionCommand,
} from './commands/eval-evaluators';
import {
  evalCaseAddCommand,
  evalCaseArchiveCommand,
  evalCaseEditCommand,
  evalRunIoCommand,
  evalAgentRunsCommand,
  evalCaseFromRunCommand,
  evalCaseListCommand,
  evalCasePerturbCommand,
  evalDatasetSaveCommand,
  evalDatasetListCommand,
  evalMcpPolicyGetCommand,
  evalMcpPolicySetCommand,
} from './commands/eval-cases';
import {
  evalRunCancelCommand,
  evalRunFailuresCommand,
  evalJudgeReviewCommand,
  evalRunGetCommand,
  evalRunListCommand,
  evalRunEstimateCommand,
  evalRunPrepareCommand,
  evalRunStartCommand,
  evalTrialCommand,
} from './commands/eval-runs';
import {
  evalApplyVariantCommand,
  evalCompareCancelCommand,
  evalCompareGetCommand,
  evalCompareListCommand,
  evalComparePrepareCommand,
  evalCompareStartCommand,
} from './commands/eval-compare';
import { evalAskCommand } from './commands/eval-ask';
import { evalCriteriaGetCommand, evalCriteriaSetCommand, evalQualificationCommand, evalValidationCommand } from './commands/eval-qualification';
import { namespaceUpdateCommand } from './commands/namespace-update';
import { namespaceDeleteCommand } from './commands/namespace-delete';
import { namespaceResetCommand } from './commands/namespace-reset';
import { namespaceLeaveCommand } from './commands/namespace-leave';
import { namespaceRemoveMemberCommand } from './commands/namespace-remove-member';
import { namespaceSetMemberRoleCommand } from './commands/namespace-set-member-role';
import { namespaceSetMemberRolesCommand } from './commands/namespace-set-member-roles';
import { namespaceSetMyModelSettingsCommand } from './commands/namespace-set-my-model-settings';
import { namespaceCreateJoinLinkCommand } from './commands/namespace-create-join-link';
import { namespaceListJoinLinksCommand } from './commands/namespace-list-join-links';
import { namespaceRevokeJoinLinkCommand } from './commands/namespace-revoke-join-link';
import { tokenListCommand } from './commands/token-list';
import { tokenRevokeCommand } from './commands/token-revoke';
import {
  webhookSubscriptionCreateCommand,
  webhookSubscriptionDeleteCommand,
  webhookSubscriptionDeliveriesCommand,
  webhookSubscriptionDisableCommand,
  webhookSubscriptionEnableCommand,
  webhookSubscriptionListCommand,
  webhookSubscriptionTestCommand,
} from './commands/webhook-subscription';
import { processesAgentEventsCommand } from './commands/processes-agent-events';
import { configSetCommand } from './commands/config-set';
import { configGetCommand } from './commands/config-get';
import { configTestWebhookCommand } from './commands/config-test-webhook';
import { type CommandFn } from './define-command';
import { consoleOutput, type OutputSink } from './output';

export interface RunCliInput {
  argv: string[];
  env: Record<string, string | undefined>;
  output?: OutputSink;
}

interface LeafEntry {
  description: string;
  fn: CommandFn;
}

interface BranchEntry {
  description: string;
  leaves: Record<string, LeafEntry>;
}

export const TREE: Record<string, BranchEntry> = {
  assistant: {
    description: "Canvas-first workflow designer's AI Assistant (ADR-0011)",
    leaves: {
      ask: { description: 'Ask the assistant a question given the current canvas state', fn: assistantAskCommand },
      'instructions-get': {
        description: 'Show the standing instructions the assistant reads in a workspace',
        fn: assistantInstructionsGetCommand,
      },
      'instructions-set': {
        description: 'Replace them, usually from a file (--file)',
        fn: assistantInstructionsSetCommand,
      },
      'conversations-list': {
        description: 'List your saved conversations with any assistant (needs a personal access token)',
        fn: assistantConversationsListCommand,
      },
      'conversations-get': { description: 'Show one saved conversation with its messages', fn: assistantConversationsGetCommand },
      'conversations-delete': { description: 'Delete one saved conversation', fn: assistantConversationsDeleteCommand },
      'conversations-link': { description: 'Link a saved conversation to the workflow or agent it created', fn: assistantConversationsLinkCommand },
    },
  },
  workflow: {
    description: 'Workflow definitions (register, list, get, copy, archive, delete, visibility, access)',
    leaves: {
      register: { description: 'Register a workflow definition from a JSON file', fn: workflowRegisterCommand },
      validate: { description: 'Validate a workflow definition JSON file against the schema', fn: workflowValidateCommand },
      schema: { description: 'Fetch the live WorkflowDefinition JSON Schema from the platform', fn: workflowSchemaCommand },
      import: { description: 'Import a workflow from a GitHub repo (one-time copy)', fn: workflowImportCommand },
      list: { description: 'List registered workflow definitions', fn: workflowListCommand },
      'list-versions': {
        description: 'List metadata for every version of a workflow',
        fn: workflowListVersionsCommand,
      },
      get: { description: 'Fetch a workflow definition', fn: workflowGetCommand },
      'set-visibility': { description: 'Set workflow visibility (public|private)', fn: workflowSetVisibilityCommand },
      'set-default-version': {
        description: 'Set the version unpinned runs execute',
        fn: workflowSetDefaultVersionCommand,
      },
      access: { description: 'Show who may run and who may edit a workflow', fn: workflowAccessCommand },
      'set-access': { description: 'Set who may run and who may edit a workflow', fn: workflowSetAccessCommand },
      copy: { description: 'Copy workflow to another namespace', fn: workflowCopyCommand },
      archive: { description: 'Archive/unarchive workflow versions', fn: workflowArchiveCommand },
      delete: { description: 'Soft-delete a workflow + cascade', fn: workflowDeleteCommand },
      'trigger-list': { description: 'List triggers attached to a workflow', fn: workflowTriggerListCommand },
      'trigger-add': { description: 'Add a cron or webhook trigger to a workflow', fn: workflowTriggerAddCommand },
      'trigger-update': { description: 'Change a cron trigger schedule', fn: workflowTriggerUpdateCommand },
      'trigger-start': { description: 'Start (enable) a trigger', fn: workflowTriggerStartCommand },
      'trigger-stop': { description: 'Stop (disable) a trigger', fn: workflowTriggerStopCommand },
      'trigger-remove': { description: 'Delete a trigger', fn: workflowTriggerRemoveCommand },
      'trigger-export': { description: 'Export a workflow\'s triggers to a portable file', fn: workflowTriggerExportCommand },
      'trigger-import': { description: 'Import triggers from a portable file (--replace to overwrite)', fn: workflowTriggerImportCommand },
    },
  },
  run: {
    description: 'Workflow runs (list, start, get, watch, logs, files, download, cancel, retry, archive, bulk)',
    leaves: {
      list: { description: 'List recent runs', fn: runListCommand },
      start: { description: 'Start a new run (manual trigger)', fn: runStartCommand },
      get: { description: "Fetch a single run's status", fn: runGetCommand },
      watch: { description: 'Watch a run until terminal, streaming step events', fn: runWatchCommand },
      logs: { description: 'Show audit events and step executions for a run', fn: runLogsCommand },
      files: { description: "List a run's Output Files", fn: runFilesCommand },
      download: { description: "Download a run's Output Files (one or all)", fn: runDownloadCommand },
      cancel: { description: 'Cancel a running or paused run', fn: runCancelCommand },
      retry: { description: 'Retry a failed or escalated step of a paused run', fn: runRetryCommand },
      archive: { description: 'Soft-archive (or restore) a run', fn: runArchiveCommand },
      'bulk-cancel': { description: 'Cancel multiple runs in one call', fn: runBulkCancelCommand },
      'bulk-archive': { description: 'Archive multiple runs in one call', fn: runBulkArchiveCommand },
    },
  },
  task: {
    description: 'Human tasks (list, get, context, claim, complete)',
    leaves: {
      list: { description: 'List tasks by role or instance', fn: taskListCommand },
      get: { description: 'Fetch a single task', fn: taskGetCommand },
      context: { description: 'Fetch a task\'s decision context and completion schema', fn: taskContextCommand },
      claim: { description: 'Claim a pending task', fn: taskClaimCommand },
      complete: { description: 'Complete a human task with a payload', fn: taskCompleteCommand },
    },
  },
  cowork: {
    description: 'Cowork sessions (list, get, get-by-instance, chat)',
    leaves: {
      list: { description: 'List cowork sessions by role or caller scope', fn: coworkListCommand },
      get: { description: 'Fetch a single cowork session', fn: coworkGetCommand },
      'get-by-instance': {
        description: 'Fetch the active cowork session for a process instance',
        fn: coworkGetByInstanceCommand,
      },
      chat: { description: 'Send a chat message to a cowork session', fn: coworkChatCommand },
    },
  },
  agent: {
    description: 'Agent definitions (list, get, versions, create, delete, visibility, image)',
    leaves: {
      list: { description: 'List agent definitions', fn: agentListCommand },
      get: { description: 'Fetch an agent definition', fn: agentGetCommand },
      versions: { description: 'List an agent\'s versions', fn: agentVersionsCommand },
      create: { description: 'Create an agent from a JSON file', fn: agentCreateCommand },
      delete: { description: 'Delete an agent definition', fn: agentDeleteCommand },
      'set-visibility': { description: 'Set agent visibility (public|private)', fn: agentSetVisibilityCommand },
      'set-skills': { description: 'Replace the Skills an agent holds', fn: agentSetSkillsCommand },
      'set-image': { description: 'Set the image an agent runs in', fn: agentSetImageCommand },
      'assistant-ask': { description: 'Ask the Agent catalog\'s AI Assistant a single question', fn: agentAssistantAskCommand },
      share: { description: 'Share a private Agent with another workspace', fn: agentShareCommand },
      unshare: { description: 'Revoke a workspace\'s access to a shared Agent', fn: agentUnshareCommand },
      'list-shares': { description: 'List the workspaces an Agent is shared with', fn: agentListSharesCommand },
    },
  },
  'tool-catalog': {
    description: 'MCP servers an agent can bind to (list, add, discover)',
    leaves: {
      list: { description: 'List a workspace Tool Catalog', fn: toolCatalogListCommand },
      add: { description: 'Add a stdio or HTTP MCP server from a JSON file', fn: toolCatalogAddCommand },
      discover: { description: 'List the tools an MCP server exposes', fn: toolCatalogDiscoverCommand },
    },
  },
  skill: {
    description: 'Skills — Claude Code skill folders a workspace owns (list, get, create, update, delete, import)',
    leaves: {
      list: { description: 'List a workspace\'s Skills', fn: skillListCommand },
      get: { description: 'Show a Skill and its files', fn: skillGetCommand },
      create: { description: 'Create a Skill from a local skill folder', fn: skillCreateCommand },
      update: { description: 'Replace a Skill\'s files or change its visibility', fn: skillUpdateCommand },
      delete: { description: 'Delete a Skill', fn: skillDeleteCommand },
      import: { description: 'Create or update Skills from a GitHub repo\'s skill folders', fn: skillImportCommand },
      share: { description: 'Share a private Skill with another workspace', fn: skillShareCommand },
      unshare: { description: 'Revoke a workspace\'s access to a shared Skill', fn: skillUnshareCommand },
      'list-shares': { description: 'List the workspaces a Skill is shared with', fn: skillListSharesCommand },
    },
  },
  'agent-run': {
    description: 'Agent runs (list, get, trajectory) — single agent invocations inside workflow runs',
    leaves: {
      list: { description: 'List recent agent runs', fn: agentRunListCommand },
      get: { description: 'Fetch a single agent run', fn: agentRunGetCommand },
      trajectory: { description: 'Print an agent run\'s tool calls and results', fn: agentRunTrajectoryCommand },
    },
  },
  score: {
    description: 'Scores — quality judgments on agent runs (list)',
    leaves: {
      list: { description: 'List Scores, newest first', fn: scoreListCommand },
    },
  },
  eval: {
    description: 'Step and Agent Evaluation (ADR-0023, ADR-0029) — Briefs, Evaluators, Eval Cases, Datasets, MCP eval policy, Acceptance Criteria, Eval Runs, Qualification',
    leaves: {
      'brief-get': { description: 'Print a step\'s Evaluation Brief', fn: evalBriefGetCommand },
      'brief-set': { description: 'Write a new Evaluation Brief version', fn: evalBriefSetCommand },
      'evaluator-list': { description: 'List a step\'s Evaluators', fn: evalEvaluatorListCommand },
      'evaluator-create': { description: 'Create an Evaluator from a JSON file', fn: evalEvaluatorCreateCommand },
      'evaluator-version': { description: 'Add an Evaluator version from a JSON file', fn: evalEvaluatorVersionCommand },
      'evaluator-approve': { description: 'Approve a code Evaluator\'s source', fn: evalEvaluatorApproveCommand },
      'evaluator-preview': { description: 'Run a draft check against recent outputs', fn: evalEvaluatorPreviewCommand },
      'evaluator-archive': { description: 'Archive or restore an Evaluator', fn: evalEvaluatorArchiveCommand },
      'evaluator-production': { description: 'Run an Evaluator in production (--on) or stop (--off)', fn: evalEvaluatorProductionCommand },
      'case-list': { description: 'List a step\'s Eval Cases', fn: evalCaseListCommand },
      'case-add': { description: 'Add a hand-written Eval Case', fn: evalCaseAddCommand },
      'case-from-run': { description: 'Add a production Agent Run to the eval set', fn: evalCaseFromRunCommand },
      'case-perturb': { description: 'Synthesize a case from a run with deliberate changes', fn: evalCasePerturbCommand },
      'case-archive': { description: 'Archive or restore an Eval Case', fn: evalCaseArchiveCommand },
      'case-edit': { description: 'Edit an Eval Case (a new case replaces it)', fn: evalCaseEditCommand },
      'run-io': { description: 'Show an Agent Run\'s input and output', fn: evalRunIoCommand },
      'agent-runs': { description: 'List the production runs of the steps that use an agent', fn: evalAgentRunsCommand },
      'dataset-list': { description: 'List saved Eval Dataset versions', fn: evalDatasetListCommand },
      'dataset-save': { description: 'Save the live cases as a Dataset version', fn: evalDatasetSaveCommand },
      'mcp-policy-get': { description: 'Show the step\'s MCP eval policy', fn: evalMcpPolicyGetCommand },
      'mcp-policy-set': { description: 'Replace the step\'s MCP eval policy', fn: evalMcpPolicySetCommand },
      'run-estimate': { description: 'Print what an Eval Run would cost, without preparing it', fn: evalRunEstimateCommand },
      'run-prepare': { description: 'Prepare an Eval Run and print its cost estimate', fn: evalRunPrepareCommand },
      'run-start': { description: 'Start a prepared Eval Run, confirming its budget', fn: evalRunStartCommand },
      'run-list': { description: 'List a step\'s Eval Runs', fn: evalRunListCommand },
      'run-cancel': { description: 'Cancel an Eval Run', fn: evalRunCancelCommand },
      'compare-prepare': { description: 'Prepare a Comparison of a baseline and up to four Variants', fn: evalComparePrepareCommand },
      'compare-start': { description: 'Start a prepared Comparison, confirming its budget', fn: evalCompareStartCommand },
      'compare-get': { description: 'Print a Comparison: each Variant against the baseline, case by case', fn: evalCompareGetCommand },
      'compare-list': { description: 'List a step\'s or an Agent\'s Comparisons', fn: evalCompareListCommand },
      'compare-cancel': { description: 'Cancel a Comparison and its unfinished runs', fn: evalCompareCancelCommand },
      'apply-variant': { description: 'Apply a Comparison\'s winning Variant for real', fn: evalApplyVariantCommand },
      report: { description: 'Print an Eval Run and its report', fn: evalRunGetCommand },
      failures: { description: 'Print one variant\'s failing trials in an Eval Run', fn: evalRunFailuresCommand },
      trial: { description: 'Print one trial of an Eval Run with every Evaluator\'s grade and what its judge read', fn: evalTrialCommand },
      'judge-review': { description: 'Accept or deny one judge verdict in an Eval Run', fn: evalJudgeReviewCommand },
      'criteria-get': { description: 'Print a step\'s Acceptance Criteria', fn: evalCriteriaGetCommand },
      'criteria-set': { description: 'Set a step\'s Acceptance Criteria from a JSON file', fn: evalCriteriaSetCommand },
      qualification: { description: 'Print a step\'s qualification: Qualified, Stale or Not qualified', fn: evalQualificationCommand },
      validation: { description: 'Print whether each version of a workflow is verified, step by step', fn: evalValidationCommand },
      drift: { description: 'Print drift alerts: production Evaluators whose rolling Score mean dropped', fn: evalDriftCommand },
      ask: { description: 'Ask the step\'s Evaluation Assistant (proposals are printed, not applied)', fn: evalAskCommand },
    },
  },
  model: {
    description: 'Foundation model registry (list, get, sync, validate)',
    leaves: {
      list: { description: 'List models in registry', fn: modelListCommand },
      get: { description: 'Fetch a model from registry', fn: modelGetCommand },
      sync: { description: 'Sync models from OpenRouter', fn: modelSyncCommand },
      validate: { description: 'Validate model IDs against registry', fn: modelValidateCommand },
    },
  },
  secret: {
    description: 'Workflow secrets (set, list, delete)',
    leaves: {
      set: { description: 'Set a secret', fn: secretSetCommand },
      list: { description: 'List secret keys', fn: secretListCommand },
      delete: { description: 'Delete a secret', fn: secretDeleteCommand },
    },
  },
  audit: {
    description: 'Workspace audit trail (list) — including a deleted workspace\'s, for a system key',
    leaves: {
      list: { description: 'List a workspace\'s audit events, newest first', fn: auditListCommand },
    },
  },
  users: {
    description: 'User identity + workspace memberships',
    leaves: {
      me: { description: 'Show the signed-in user + their workspaces', fn: usersMeCommand },
      invite: { description: 'Invite someone to a workspace by email', fn: usersInviteCommand },
      'clear-must-change-password': {
        description: 'Acknowledge a forced password change',
        fn: usersClearMustChangePasswordCommand,
      },
    },
  },
  namespace: {
    description: 'Workspaces (get, create, update, delete, reset, leave, members)',
    leaves: {
      get: { description: 'Fetch a namespace + member list', fn: namespaceGetCommand },
      'list-members': { description: 'List members with their process roles (reviewer, PI, …)', fn: namespaceListMembersCommand },
      create: { description: 'Create an organization namespace', fn: namespaceCreateCommand },
      update: { description: 'Edit display name / bio / icon / branding / model settings', fn: namespaceUpdateCommand },
      delete: { description: 'Delete a workspace (owner only, cascades members; not personal)', fn: namespaceDeleteCommand },
      reset: { description: 'Delete every workflow in a workspace, keep the workspace', fn: namespaceResetCommand },
      leave: { description: 'Leave a workspace (self-remove)', fn: namespaceLeaveCommand },
      'remove-member': { description: 'Remove a member from a workspace', fn: namespaceRemoveMemberCommand },
      'set-member-role': { description: 'Flip a member to admin|member (workspace membership)', fn: namespaceSetMemberRoleCommand },
      'set-member-roles': { description: 'Set a member\'s process roles (reviewer, PI, …)', fn: namespaceSetMemberRolesCommand },
      'set-my-model-settings': { description: 'Set your own default model, output budget and reasoning effort, overriding the workspace', fn: namespaceSetMyModelSettingsCommand },
      'create-join-link': { description: 'Mint a join link (printed once — the token is never recoverable)', fn: namespaceCreateJoinLinkCommand },
      'list-join-links': { description: 'List join links, live and spent', fn: namespaceListJoinLinksCommand },
      'revoke-join-link': { description: 'Revoke a join link (removes nobody who already joined)', fn: namespaceRevokeJoinLinkCommand },
    },
  },
  token: {
    description: 'Personal access tokens — credentials that act as a user (ADR-0032)',
    leaves: {
      list: { description: 'List personal access tokens, live and spent (system API key: --uid)', fn: tokenListCommand },
      revoke: { description: 'Revoke a personal access token by id (system API key only)', fn: tokenRevokeCommand },
    },
  },
  'webhook-subscription': {
    description: 'Outbound event webhooks — signed POSTs when a task or run needs attention (ADR-0033)',
    leaves: {
      list: { description: "List a workspace's webhook subscriptions", fn: webhookSubscriptionListCommand },
      create: { description: 'Subscribe a URL to events (prints the signing secret once)', fn: webhookSubscriptionCreateCommand },
      enable: { description: 'Enable a subscription', fn: webhookSubscriptionEnableCommand },
      disable: { description: 'Disable a subscription (no new deliveries)', fn: webhookSubscriptionDisableCommand },
      delete: { description: 'Delete a subscription and its queued deliveries', fn: webhookSubscriptionDeleteCommand },
      test: { description: 'Send one signed ping now and print the answer', fn: webhookSubscriptionTestCommand },
      deliveries: { description: 'List deliveries: pending, delivered, dead', fn: webhookSubscriptionDeliveriesCommand },
    },
  },
  processes: {
    description: 'Process instances (read-only diagnostics)',
    leaves: {
      'agent-events': {
        description: 'Dump the agent-event feed for a process instance',
        fn: processesAgentEventsCommand,
      },
    },
  },
  system: {
    description: 'Docker infrastructure, deployment admins + OpenRouter credits',
    leaves: {
      status: { description: 'Full infrastructure status', fn: systemStatusCommand },
      images: { description: 'List raw Docker images on the host (ops view; see `mediforce images` for the catalog)', fn: systemImagesCommand },
      rmi: { description: 'Remove a Docker image by ID or name:tag', fn: systemRmiCommand },
      'prune-images': { description: 'Delete workflow images nothing needs any more (--dry-run to preview)', fn: systemPruneImagesCommand },
      disk: { description: 'Docker disk usage breakdown', fn: systemDiskCommand },
      credits: { description: 'OpenRouter credit balance for a workspace', fn: systemCreditsCommand },
      'deployment-admin': {
        description: 'grant|revoke <email> — who may remove daemon images and read email status (system API key only)',
        fn: systemDeploymentAdminCommand,
      },
    },
  },
  images: {
    description: 'Image Catalog — the images a namespace offers for steps (ADR-0022)',
    leaves: {
      list: { description: 'List the entries a namespace offers', fn: imagesListCommand },
      show: { description: 'Show one entry and its versions on the daemon', fn: imagesShowCommand },
      create: { description: 'Catalogue an image (--repo, --reference or --workflow, plus --intent)', fn: imagesCreateCommand },
      update: {
        description: "Change an entry's name, intent or source (source re-keys it)",
        fn: imagesUpdateCommand,
      },
      delete: {
        description: 'Delete an entry and its images (admin/owner; blocked by live pins)',
        fn: imagesDeleteCommand,
      },
      build: { description: 'Build a version from --repo/--commit, no workflow run', fn: imagesBuildCommand },
      publish: { description: "Publish a workflow's carried image as an image of its own", fn: imagesPublishCommand },
      pull: { description: 'Pull a registry image onto the deployment and catalogue it', fn: imagesPullCommand },
      seed: {
        description: "Catalogue the images a step falls back to when it names none (idempotent)",
        fn: imagesSeedCommand,
      },
      'check-command': {
        description: 'Check whether an image provides a command (e.g. uvx for an MCP server)',
        fn: imagesCheckCommandCommand,
      },
    },
  },
  email: {
    description: 'Email provider status',
    leaves: {
      status: { description: 'Show configured email provider', fn: emailStatusCommand },
    },
  },
  config: {
    description: 'Platform configuration',
    leaves: {
      set: { description: 'Set a config value', fn: configSetCommand },
      get: { description: 'Get a config value or all values matching a prefix', fn: configGetCommand },
      'test-webhook': { description: 'Send a test webhook notification', fn: configTestWebhookCommand },
    },
  },
};

function renderTopHelp(): string {
  const lines: string[] = ['Usage: mediforce <command> <subcommand> [options]', '', 'Commands:'];
  for (const [branch, def] of Object.entries(TREE)) {
    lines.push(`  ${branch.padEnd(10)} ${def.description}`);
  }
  lines.push('');
  lines.push('Common flags:');
  lines.push('  --base-url <url>   API base URL (default: http://localhost:9003,');
  lines.push('                     or MEDIFORCE_BASE_URL env var)');
  lines.push('  --json             Emit JSON instead of human-readable output');
  lines.push('  --help, -h         Show this help text');
  lines.push('');
  lines.push('Authentication:');
  lines.push('  Set MEDIFORCE_API_KEY (or PLATFORM_API_KEY) in the environment.');
  lines.push('');
  lines.push('Run `mediforce <command> --help` for subcommands of a group.');
  lines.push('Run `mediforce <command> <subcommand> --help` for command-specific flags.');
  return lines.join('\n');
}

function renderBranchHelp(branch: string, def: BranchEntry): string {
  const lines: string[] = [`Usage: mediforce ${branch} <subcommand> [options]`, '', def.description, '', 'Subcommands:'];
  const width = Math.max(...Object.keys(def.leaves).map((n) => n.length));
  for (const [name, leaf] of Object.entries(def.leaves)) {
    lines.push(`  ${name.padEnd(width)}  ${leaf.description}`);
  }
  lines.push('');
  lines.push(`Run \`mediforce ${branch} <subcommand> --help\` for command-specific flags.`);
  return lines.join('\n');
}

export async function runCli(input: RunCliInput): Promise<number> {
  const output = input.output ?? consoleOutput;
  const args = input.argv;

  if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
    output.stdout(renderTopHelp());
    return 0;
  }

  const [branch, leaf, ...rest] = args;
  const branchDef = branch !== undefined ? TREE[branch] : undefined;

  if (branchDef === undefined) {
    output.stderr(`Unknown command: ${branch ?? ''}`);
    output.stderr('');
    output.stderr(renderTopHelp());
    return 2;
  }

  // `mediforce <branch> --help` → render the branch help on stdout, exit 0.
  if (leaf === '--help' || leaf === '-h') {
    output.stdout(renderBranchHelp(branch!, branchDef));
    return 0;
  }

  // `mediforce <branch>` with no leaf → render branch help on stderr, exit 2.
  if (leaf === undefined) {
    output.stderr(`mediforce ${branch!}: missing subcommand`);
    output.stderr('');
    output.stderr(renderBranchHelp(branch!, branchDef));
    return 2;
  }

  const leafDef = branchDef.leaves[leaf];
  if (leafDef === undefined) {
    output.stderr(`Unknown command: ${branch!} ${leaf}`);
    output.stderr('');
    output.stderr(renderBranchHelp(branch!, branchDef));
    return 2;
  }

  return leafDef.fn({ argv: rest, env: input.env, output });
}
