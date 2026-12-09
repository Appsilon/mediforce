import { defineCommand, parsePositiveIntArg } from '../define-command';
import { printError, printJson } from '../output';

export const auditListCommand = defineCommand({
  name: 'mediforce audit list',
  description: 'List a workspace\'s audit trail, newest first. A system key also reads a deleted workspace\'s trail.',
  args: {
    namespace: { type: 'string', required: true, description: 'Workspace handle' },
    limit: { type: 'string', description: 'Max results (1-100, server default: 20)' },
    cursor: { type: 'string', description: 'Opaque pagination token from prior nextCursor' },
  },
  async run({ args, output, mediforce, jsonMode }) {
    const limit = parsePositiveIntArg(args.limit);
    if (limit === 'invalid' || (limit !== undefined && limit > 100)) {
      printError(output, { error: `--limit must be an integer from 1 to 100, got '${String(args.limit)}'` }, jsonMode);
      return 2;
    }
    const result = await mediforce.processes.listNamespaceAuditEvents({
      namespace: args.namespace,
      ...(limit !== undefined ? { limit } : {}),
      ...(args.cursor !== undefined ? { cursor: args.cursor } : {}),
    });
    if (jsonMode) {
      printJson(output, result);
      return 0;
    }
    if (result.events.length === 0) {
      output.stdout(`No audit events for workspace ${args.namespace}.`);
      return 0;
    }
    for (const event of result.events) {
      const time = event.timestamp.replace('T', ' ').replace(/\.\d+Z$/, 'Z');
      output.stdout(`${time}  ${event.action}  ${event.actorId}  ${event.description}`);
    }
    if (result.nextCursor !== undefined) {
      output.stdout(`\nNext page: --cursor ${result.nextCursor}`);
    }
    return 0;
  },
});
