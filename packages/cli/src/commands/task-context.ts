import { defineCommand } from '../define-command';
import { printJson, printKv } from '../output';

export const taskContextCommand = defineCommand({
  name: 'mediforce task context',
  description: 'Fetch what a reviewer needs to decide a task: previous output, agent output, files and the completion schema.',
  args: {
    taskId: { type: 'positional', required: true, description: 'Task id' },
  },
  async run({ args, output, mediforce, jsonMode }) {
    const context = await mediforce.tasks.context({ taskId: args.taskId });
    if (jsonMode) {
      printJson(output, context);
      return 0;
    }
    const { task, run } = context;
    output.stdout(`Task ${task.id}`);
    printKv(output, [
      ['status', task.status],
      ['step', task.stepId],
      ['run', `${run.id} (${run.definitionName} v${run.definitionVersion}, ${run.status})`],
      ['allowedRoles', task.allowedRoles === null ? '(any member)' : task.allowedRoles.join(', ')],
      ['previousStep', context.previousStepOutput?.stepId],
      ['agentOutput', context.agentOutput === null ? undefined : `run ${context.agentOutput.agentRunId ?? '(unknown)'}`],
      ['files', context.files.length],
      ['completion', context.completion?.kind],
    ]);
    if (context.completion !== null) {
      output.stdout('');
      output.stdout('Completion payload schema:');
      output.stdout(JSON.stringify(context.completion.schema, null, 2));
    }
    return 0;
  },
});
