import { AssistantKindSchema } from '@mediforce/platform-core';
import { defineCommand, enumArg } from '../define-command';
import { columnWidth, printJson, printKv } from '../output';

/**
 * The caller's own saved assistant conversations (#1940). They belong to a
 * user, so run these with a personal access token: the system API key owns
 * none and lists nothing.
 */
export const assistantConversationsListCommand = defineCommand({
  name: 'mediforce assistant conversations-list',
  description: 'List your saved assistant conversations in a workspace, newest first.',
  args: {
    namespace: { type: 'string', required: true, description: 'Workspace handle' },
    kind: enumArg(AssistantKindSchema.options, { description: 'Only one assistant' }),
    'workflow-name': { type: 'string', description: 'Only conversations about this workflow' },
    'step-id': { type: 'string', description: 'Only conversations about this step' },
    'agent-id': { type: 'string', description: 'Only conversations about this agent' },
    limit: { type: 'string', description: 'Page size (default 50, max 200)' },
    cursor: { type: 'string', description: 'nextCursor from the previous page' },
  },
  async run({ args, output, mediforce, jsonMode }) {
    const result = await mediforce.assistant.listConversations({
      namespace: args.namespace,
      kind: args.kind,
      workflowName: args['workflow-name'],
      stepId: args['step-id'],
      agentId: args['agent-id'],
      limit: args.limit === undefined ? undefined : Number(args.limit),
      cursor: args.cursor,
    });

    if (jsonMode) {
      printJson(output, result);
      return 0;
    }
    if (result.conversations.length === 0) {
      output.stdout('No saved assistant conversations.');
      return 0;
    }
    const rows = result.conversations.map((conversation) => ({
      id: conversation.id,
      kind: conversation.kind,
      about: [conversation.workflowName, conversation.stepId, conversation.agentId].filter((link) => link !== null).join('/') || '-',
      updated: conversation.updatedAt,
      title: conversation.title,
    }));
    const widths = [
      columnWidth('ID', rows, (row) => row.id),
      columnWidth('KIND', rows, (row) => row.kind),
      columnWidth('ABOUT', rows, (row) => row.about),
      columnWidth('UPDATED', rows, (row) => row.updated),
    ];
    const line = (cells: readonly string[]): string =>
      `  ${cells.map((cell, index) => cell.padEnd(widths[index] ?? 0)).join('  ')}`.trimEnd();
    output.stdout(line(['ID', 'KIND', 'ABOUT', 'UPDATED', 'TITLE']));
    for (const row of rows) output.stdout(line([row.id, row.kind, row.about, row.updated, row.title]));
    if (result.nextCursor !== undefined) output.stdout(`Next page: --cursor ${result.nextCursor}`);
    return 0;
  },
});

export const assistantConversationsGetCommand = defineCommand({
  name: 'mediforce assistant conversations-get',
  description: 'Show one of your saved assistant conversations with its messages.',
  args: {
    id: { type: 'positional', required: true, description: 'Conversation id (from conversations-list)' },
    namespace: { type: 'string', required: true, description: 'Workspace handle' },
  },
  async run({ args, output, mediforce, jsonMode }) {
    const { conversation } = await mediforce.assistant.getConversation({ namespace: args.namespace, id: args.id });
    if (jsonMode) {
      printJson(output, { conversation });
      return 0;
    }
    printKv(output, [
      ['id', conversation.id],
      ['kind', conversation.kind],
      ['title', conversation.title],
      ['workflow', conversation.workflowName ?? ''],
      ['step', conversation.stepId ?? ''],
      ['agent', conversation.agentId ?? ''],
      ['updated', conversation.updatedAt],
    ]);
    for (const message of conversation.messages) output.stdout(`\n[${message.role}] ${message.content}`);
    return 0;
  },
});

export const assistantConversationsDeleteCommand = defineCommand({
  name: 'mediforce assistant conversations-delete',
  description: 'Delete one of your saved assistant conversations.',
  args: {
    id: { type: 'positional', required: true, description: 'Conversation id (from conversations-list)' },
    namespace: { type: 'string', required: true, description: 'Workspace handle' },
  },
  async run({ args, output, mediforce, jsonMode }) {
    const result = await mediforce.assistant.deleteConversation({ namespace: args.namespace, id: args.id });
    if (jsonMode) {
      printJson(output, result);
      return 0;
    }
    output.stdout(`Deleted assistant conversation ${args.id}`);
    return 0;
  },
});

export const assistantConversationsLinkCommand = defineCommand({
  name: 'mediforce assistant conversations-link',
  description: 'Link one of your saved assistant conversations to the workflow or agent it created.',
  args: {
    id: { type: 'positional', required: true, description: 'Conversation id (from conversations-list)' },
    namespace: { type: 'string', required: true, description: 'Workspace handle' },
    'workflow-name': { type: 'string', description: 'Workflow a Workflow Assistant conversation created' },
    'agent-id': { type: 'string', description: 'Agent an Agent Assistant conversation created' },
  },
  async run({ args, output, mediforce, jsonMode }) {
    const { conversation } = await mediforce.assistant.linkConversation({
      namespace: args.namespace,
      id: args.id,
      workflowName: args['workflow-name'],
      agentId: args['agent-id'],
    });
    if (jsonMode) {
      printJson(output, { conversation });
      return 0;
    }
    output.stdout(`Linked assistant conversation ${conversation.id} to ${conversation.workflowName ?? conversation.agentId}`);
    return 0;
  },
});
