import { defineCommand } from '../define-command';
import { columnWidth, printJson } from '../output';

/**
 * Personal access tokens (ADR-0032), newest first — revoked and expired too,
 * so "is the token we gave the integration still live, and when did it last
 * call?" has an answer. Run with a token, it lists that token's user; run with
 * the system API key, name the user with `--uid`.
 *
 * Only the prefix is shown: the platform holds hashes, never tokens.
 */
export const tokenListCommand = defineCommand({
  name: 'mediforce token list',
  description: 'List personal access tokens (yours; with the system API key, pass --uid).',
  args: {
    uid: { type: 'string', description: 'User whose tokens to list (required with the system API key)' },
  },
  async run({ args, output, mediforce, jsonMode }) {
    const result = await mediforce.tokens.list(args.uid !== undefined ? { uid: args.uid } : {});

    if (jsonMode) {
      printJson(output, result);
      return 0;
    }

    if (result.tokens.length === 0) {
      output.stdout('No personal access tokens.');
      return 0;
    }

    const rows = result.tokens.map((token) => ({
      id: token.id,
      name: token.name,
      prefix: `${token.tokenPrefix}…`,
      status: token.status,
      workspace: token.namespace ?? 'all',
      lastUsed: token.lastUsedAt ?? 'never',
      expires: token.expiresAt ?? 'never',
    }));

    output.stdout(`Personal access tokens (${rows.length}):`);
    const idWidth = columnWidth('ID', rows, (row) => row.id);
    const nameWidth = columnWidth('NAME', rows, (row) => row.name);
    const prefixWidth = columnWidth('TOKEN', rows, (row) => row.prefix);
    const statusWidth = columnWidth('STATUS', rows, (row) => row.status);
    const workspaceWidth = columnWidth('WORKSPACE', rows, (row) => row.workspace);
    const lastUsedWidth = columnWidth('LAST USED', rows, (row) => row.lastUsed);
    const widths = [idWidth, nameWidth, prefixWidth, statusWidth, workspaceWidth, lastUsedWidth];
    const line = (cells: readonly string[]): string =>
      `  ${cells.map((cell, index) => cell.padEnd(widths[index] ?? 0)).join('  ')}`.trimEnd();

    output.stdout(line(['ID', 'NAME', 'TOKEN', 'STATUS', 'WORKSPACE', 'LAST USED', 'EXPIRES']));
    for (const row of rows) {
      output.stdout(line([row.id, row.name, row.prefix, row.status, row.workspace, row.lastUsed, row.expires]));
    }
    return 0;
  },
});
