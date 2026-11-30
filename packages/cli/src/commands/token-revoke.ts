import { defineCommand } from '../define-command';
import { printJson, printKv } from '../output';

/**
 * Revoke a personal access token (ADR-0032); the next request presenting it
 * gets 401. A token cannot revoke tokens, so this runs with the system API key
 * — the operator's answer to a leaked token. Users revoke their own from
 * workspace settings.
 */
export const tokenRevokeCommand = defineCommand({
  name: 'mediforce token revoke',
  description: 'Revoke a personal access token by id (needs the system API key; a token cannot revoke tokens).',
  args: {
    id: { type: 'positional', required: true, description: 'Token id (from `token list`)' },
  },
  async run({ args, output, mediforce, jsonMode }) {
    const result = await mediforce.tokens.revoke({ id: args.id });

    if (jsonMode) {
      printJson(output, result);
      return 0;
    }

    output.stdout(`Revoked personal access token ${result.token.id}`);
    printKv(output, [
      ['name', result.token.name],
      ['user', result.token.uid],
      ['token', `${result.token.tokenPrefix}…`],
      ['revoked at', result.token.revokedAt ?? ''],
    ]);
    return 0;
  },
});
