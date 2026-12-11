import { randomUUID } from 'node:crypto';
import type { EvalRunOutput, ListEvalRunsInput, RegisterWorkflowBody } from '@mediforce/platform-api/contract';
import { ApiError, Mediforce } from '@mediforce/platform-api/client';
import { test, expect } from '../helpers/test-fixtures';
import { TEST_ORG_HANDLE } from '../helpers/constants';
import { pollUntil } from '../helpers/poll-until';
import { agentStepAfterExtractWorkflow, agentStepWorkflow } from '../helpers/agent-step-runs';

/**
 * API E2E for ADR-0029 D10: a Step that changes its Agent can still prepare
 * its own Eval Run from the Agent's suite — Evaluators, Eval Cases and
 * Acceptance Criteria read from the Agent and frozen on the run, while the
 * Fingerprint, Definition and verdict stay the Step's own. Refused on a Step
 * that is not its workflow's entry step, and on an Agent subject (which
 * already runs its own suite).
 */

function apiClient(baseURL: string | undefined): Mediforce {
  if (baseURL === undefined) throw new Error('Playwright baseURL is not configured — cannot build an API client');
  return new Mediforce({ apiKey: process.env.PLATFORM_API_KEY ?? 'test-api-key', baseUrl: baseURL });
}

async function createAgent(mediforce: Mediforce, name: string): Promise<string> {
  const { agent } = await mediforce.agents.create({
    name,
    iconName: 'Bot',
    description: 'Grades adverse events',
    runtimeId: 'claude-code-agent',
    foundationModel: 'anthropic/claude-sonnet-4',
    systemPrompt: 'You grade adverse events by CTCAE v5.',
    inputDescription: 'Extracted AEs',
    outputDescription: 'Graded AEs',
    namespace: TEST_ORG_HANDLE,
  });
  return agent.id;
}

/** A summary-present Evaluator, one written case and a saved Dataset with Acceptance Criteria: enough to prepare an Eval Run. */
async function seedSuite(mediforce: Mediforce, subject: ListEvalRunsInput) {
  await mediforce.evaluation.createEvaluator({
    ...subject, name: 'summary-present', rule: 'The result carries a summary.',
    check: { kind: 'schema', schema: { required: ['summary'] } },
  });
  await mediforce.evaluation.createCase({
    ...subject, name: 'Grade 4 neutropenia', expectation: 'positive',
    input: { triggerPayload: { events: [{ term: 'Neutropenia', anc: 0.4 }] }, previousStepOutputs: {} },
  });
  await mediforce.evaluation.saveDataset(subject);
  await mediforce.evaluation.setAcceptanceCriteria({ ...subject, criteria: { minPassRate: 0.9 } });
}

test.describe('Running a Step\'s Agent\'s suite — API E2E', () => {
  test('prepares the entry Step\'s own run from its Agent\'s suite; the verdict stays the Step\'s own', async ({ baseURL }) => {
    test.setTimeout(120_000);
    const mediforce = apiClient(baseURL);
    const suffix = randomUUID().slice(0, 8);
    const agentId = await createAgent(mediforce, `AE grader ${suffix}`);
    const workflowName = `e2e-agent-suite-${suffix}`;
    await mediforce.workflows.register(
      agentStepWorkflow(workflowName, { autonomyLevel: 'L4', agentId, agent: { prompt: 'Grade each AE.' } }) as RegisterWorkflowBody,
      { namespace: TEST_ORG_HANDLE },
    );
    const step = { namespace: TEST_ORG_HANDLE, workflowName, stepId: 'grade-aes' };
    await seedSuite(mediforce, { namespace: TEST_ORG_HANDLE, agentId });

    const prepared = await mediforce.evaluation.prepareRun({ ...step, trialsPerCase: 1, budgetUsd: 1, suiteFromAgent: true });
    expect(prepared.evalRun).toMatchObject({
      namespace: TEST_ORG_HANDLE, workflowName, stepId: 'grade-aes', agentId: null, agentVersion: null,
    });
    expect(prepared.evalRun.definitionVersion).not.toBeNull();
    expect(prepared.evalRun.evaluators.map((evaluator) => evaluator.name)).toEqual(['summary-present']);
    expect(prepared.evalRun.acceptanceCriteria).toMatchObject({ minPassRate: 0.9 });

    await mediforce.evaluation.startRun({ evalRunId: prepared.evalRun.id, confirmedBudgetUsd: 1 });
    const finished: EvalRunOutput = await pollUntil(
      async () => {
        const run = await mediforce.evaluation.getRun({ evalRunId: prepared.evalRun.id });
        return run.evalRun.status === 'completed' ? run : null;
      },
      { description: `Eval Run ${prepared.evalRun.id} to complete`, timeoutMs: 90_000 },
    );
    expect(finished.trials).toHaveLength(1);
    expect(finished.trials[0]?.status).toBe('scored');
    // The trial ran the real Step, not the Agent's synthetic single-step Definition.
    const trialRun = await mediforce.processes.get({ instanceId: finished.trials[0]!.processInstanceId! });
    expect(trialRun.definitionName).toBe(workflowName);
  });

  test('refuses a Step that is not its workflow\'s entry step', async ({ baseURL }) => {
    const mediforce = apiClient(baseURL);
    const suffix = randomUUID().slice(0, 8);
    const agentId = await createAgent(mediforce, `AE grader ${suffix}`);
    const workflowName = `e2e-agent-suite-not-entry-${suffix}`;
    await mediforce.workflows.register(
      agentStepAfterExtractWorkflow(workflowName, { autonomyLevel: 'L4', agentId, agent: { prompt: 'Grade each AE.' } }) as RegisterWorkflowBody,
      { namespace: TEST_ORG_HANDLE },
    );
    const step = { namespace: TEST_ORG_HANDLE, workflowName, stepId: 'grade-aes' };
    await seedSuite(mediforce, { namespace: TEST_ORG_HANDLE, agentId });

    const refused = await mediforce.evaluation.prepareRun({ ...step, trialsPerCase: 1, budgetUsd: 1, suiteFromAgent: true })
      .then(() => null, (error: unknown) => error);
    expect(refused).toBeInstanceOf(ApiError);
    expect((refused as ApiError).status).toBe(400);
    expect((refused as ApiError).message).toContain('entry step');
  });

  test('refuses an Agent subject, which already runs its own suite', async ({ baseURL }) => {
    const mediforce = apiClient(baseURL);
    const agentId = await createAgent(mediforce, `AE grader ${randomUUID().slice(0, 8)}`);
    const subject = { namespace: TEST_ORG_HANDLE, agentId };
    await seedSuite(mediforce, subject);

    const refused = await mediforce.evaluation.prepareRun({ ...subject, trialsPerCase: 1, budgetUsd: 1, suiteFromAgent: true })
      .then(() => null, (error: unknown) => error);
    expect(refused).toBeInstanceOf(ApiError);
    expect((refused as ApiError).status).toBe(400);
    expect((refused as ApiError).message).toContain('already runs its own suite');
  });
});
