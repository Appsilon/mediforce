import { defineCommand } from '../define-command';
import { printJson } from '../output';

export const agentShareCommand = defineCommand({
  name: 'mediforce agent share',
  description: 'Share a private Agent with another workspace, without making it public (ADR-0032).',
  args: {
    id: { type: 'positional', required: true, description: 'Agent definition ID' },
    'target-namespace': { type: 'string', required: true, description: 'Workspace handle to share with' },
  },
  async run({ args, output, mediforce, jsonMode }) {
    const result = await mediforce.agents.share({ id: args.id, targetNamespace: args['target-namespace'] });
    if (jsonMode) {
      printJson(output, result);
      return 0;
    }
    output.stdout(`Shared agent '${args.id}' with '${args['target-namespace']}'.`);
    return 0;
  },
});

export const agentUnshareCommand = defineCommand({
  name: 'mediforce agent unshare',
  description: 'Revoke a workspace\'s access to a shared Agent (ADR-0032).',
  args: {
    id: { type: 'positional', required: true, description: 'Agent definition ID' },
    'target-namespace': { type: 'string', required: true, description: 'Workspace handle to revoke' },
  },
  async run({ args, output, mediforce, jsonMode }) {
    const result = await mediforce.agents.unshare({ id: args.id, targetNamespace: args['target-namespace'] });
    if (jsonMode) {
      printJson(output, result);
      return 0;
    }
    output.stdout(`Unshared agent '${args.id}' with '${args['target-namespace']}'.`);
    return 0;
  },
});

export const agentListSharesCommand = defineCommand({
  name: 'mediforce agent list-shares',
  description: 'List the workspaces an Agent has been shared with (ADR-0032).',
  args: {
    id: { type: 'positional', required: true, description: 'Agent definition ID' },
  },
  async run({ args, output, mediforce, jsonMode }) {
    const result = await mediforce.agents.listShares({ id: args.id });
    if (jsonMode) {
      printJson(output, result);
      return 0;
    }
    if (result.shares.length === 0) {
      output.stdout(`Agent '${args.id}' is not shared with any workspace.`);
      return 0;
    }
    output.stdout(`Agent '${args.id}' is shared with:`);
    for (const share of result.shares) {
      output.stdout(`  ${share.targetNamespace}  (granted ${share.grantedAt})`);
    }
    return 0;
  },
});
