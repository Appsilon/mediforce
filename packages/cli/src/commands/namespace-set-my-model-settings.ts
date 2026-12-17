import { OutputBudgetSchema, ReasoningEffortSchema, type OutputBudget, type ReasoningEffort } from '@mediforce/platform-core';
import { defineCommand } from '../define-command';
import { printJson, printKv } from '../output';

export const namespaceSetMyModelSettingsCommand = defineCommand({
  name: 'mediforce namespace set-my-model-settings',
  description: 'Set your own default model, LLM output budget and reasoning effort in a workspace you belong to, overriding the workspace.',
  args: {
    handle: { type: 'string', required: true, description: 'Workspace handle' },
    'output-budget': {
      type: 'string',
      description: 'low | default | high | max, or "workspace" to follow the workspace budget',
    },
    'reasoning-effort': {
      type: 'string',
      description: 'default | low | medium | high, or "workspace" to follow the workspace effort',
    },
    'default-model': {
      type: 'string',
      description: 'Model id, e.g. anthropic/claude-sonnet-5.5, or "workspace" to follow the workspace default',
    },
  },
  async run({ args, output, mediforce, jsonMode }) {
    if (args['output-budget'] === undefined && args['reasoning-effort'] === undefined && args['default-model'] === undefined) {
      output.stderr('Pass at least one of --output-budget, --reasoning-effort, --default-model');
      return 2;
    }

    const input: Parameters<typeof mediforce.namespaces.setMyModelSettings>[0] = { handle: args.handle };
    if (args['output-budget'] !== undefined) {
      let outputBudget: OutputBudget | null = null;
      if (args['output-budget'] !== 'workspace') {
        const parsed = OutputBudgetSchema.safeParse(args['output-budget']);
        if (parsed.success === false) {
          output.stderr(`Invalid output budget '${args['output-budget']}' — expected low, default, high, max, or workspace`);
          return 2;
        }
        outputBudget = parsed.data;
      }
      input.outputBudget = outputBudget;
    }
    if (args['reasoning-effort'] !== undefined) {
      let reasoningEffort: ReasoningEffort | null = null;
      if (args['reasoning-effort'] !== 'workspace') {
        const parsed = ReasoningEffortSchema.safeParse(args['reasoning-effort']);
        if (parsed.success === false) {
          output.stderr(`Invalid reasoning effort '${args['reasoning-effort']}' — expected default, low, medium, high, or workspace`);
          return 2;
        }
        reasoningEffort = parsed.data;
      }
      input.reasoningEffort = reasoningEffort;
    }
    if (args['default-model'] !== undefined) {
      input.defaultModel = args['default-model'] === 'workspace' ? null : args['default-model'];
    }

    const result = await mediforce.namespaces.setMyModelSettings(input);

    if (jsonMode) {
      printJson(output, result);
      return 0;
    }

    output.stdout(`Updated your model settings in ${args.handle}`);
    printKv(output, [
      ['outputBudget', result.member.outputBudget ?? 'workspace'],
      ['reasoningEffort', result.member.reasoningEffort ?? 'workspace'],
      ['defaultModel', result.member.defaultModel ?? 'workspace'],
    ]);
    return 0;
  },
});
