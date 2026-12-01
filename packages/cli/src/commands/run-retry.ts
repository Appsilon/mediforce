import { defineCommand } from '../define-command';
import { printJson, printKv } from '../output';

export const runRetryCommand = defineCommand({
  name: 'mediforce run retry',
  description:
    'Retry a failed or escalated step of a paused run — the "Retry" button on the run page. ' +
    'Refused when the step\'s agent changed since it last ran, unless --allow-agent-drift.',
  args: {
    runId: {
      type: 'positional',
      required: true,
      description: 'Run ID',
    },
    step: { type: 'string', required: true, description: 'Step id to retry (the run\'s currentStepId)' },
    'allow-agent-drift': {
      type: 'boolean',
      description: 'Retry on the agent as it is now, even if it changed since this step last ran',
    },
  },
  async run({ args, output, mediforce, jsonMode }) {
    const result = await mediforce.runs.retryStep({
      runId: args.runId,
      stepId: args.step,
      ...(args['allow-agent-drift'] === true ? { allowAgentDrift: true } : {}),
    });
    if (jsonMode) {
      printJson(output, result);
      return 0;
    }
    output.stdout(`Run ${result.run.id}: step ${args.step} retried`);
    printKv(output, [
      ['status', result.run.status],
      ['currentStepId', result.run.currentStepId],
    ]);
    return 0;
  },
});
