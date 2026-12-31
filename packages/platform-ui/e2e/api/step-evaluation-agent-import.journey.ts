import { randomUUID } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import {
  EvalCaseOutputSchema,
  EvalRunOutputSchema,
  EvaluatorOutputSchema,
  GetStepQualificationOutputSchema,
  SignStepQualificationOutputSchema,
  type EvalRunOutput,
} from '@mediforce/platform-api/contract';
import { test, expect } from '../helpers/test-fixtures';
import { TEST_ORG_HANDLE } from '../helpers/constants';
import { pollUntil } from '../helpers/poll-until';
import { AUTH_HEADERS, JSON_HEADERS, agentStepWorkflow } from '../helpers/agent-step-runs';
import { sessionCookieHeaders, setupMultiNamespaceCallers } from '../helpers/multi-namespace';

/**
 * API E2E for ADR-0029 D10: a Step that changes its Agent imports the
 * Agent's Evaluator and Eval Case as its own (`origin: 'agent'`), decoupled
 * from then on, extends them with a case of its own, and validates on that
 * suite alone — never the Agent's.
 *
 * MOCK_AGENT=true: the mock agent's result is `{ mock, summary }`.
 */

async function post(request: APIRequestContext, path: string, data: Record<string, unknown>, status = 200) {
  const res = await request.post(path, { headers: JSON_HEADERS, data });
  expect(res.status(), await res.text()).toBe(status);
  return res.json();
}

async function getJson(request: APIRequestContext, path: string) {
  const res = await request.get(path, { headers: AUTH_HEADERS });
  expect(res.status(), await res.text()).toBe(200);
  return res.json();
}

async function createAgent(request: APIRequestContext, name: string): Promise<string> {
  const { agent } = await post(request, '/api/agents', {
    name,
    iconName: 'Bot',
    description: 'Grades adverse events',
    runtimeId: 'claude-code-agent',
    foundationModel: 'anthropic/claude-sonnet-4',
    systemPrompt: 'You grade adverse events by CTCAE v5.',
    inputDescription: 'Extracted AEs',
    outputDescription: 'Graded AEs',
    namespace: TEST_ORG_HANDLE,
  }, 201) as { agent: { id: string } };
  return agent.id;
}

test.describe('Importing Evaluators and Eval Cases from the Agent — API E2E', () => {
  test('copies the Agent\'s suite onto a Step that changes it, decoupled, extends it, and validates on its own', async ({ request }) => {
    test.setTimeout(120_000);
    const { member } = await setupMultiNamespaceCallers();
    const agentId = await createAgent(request, `AE grader ${randomUUID().slice(0, 8)}`);
    const agentSubject = { namespace: TEST_ORG_HANDLE, agentId };

    const { evaluator } = EvaluatorOutputSchema.parse(await post(request, '/api/evaluation/evaluators', {
      ...agentSubject, name: 'summary-present', rule: 'The result carries a summary.',
      check: { kind: 'schema', schema: { required: ['summary'] } },
    }, 201));
    const { evalCase } = EvalCaseOutputSchema.parse(await post(request, '/api/evaluation/cases', {
      ...agentSubject, name: 'Grade 4 neutropenia', expectation: 'positive',
      input: { triggerPayload: { events: [{ term: 'Neutropenia', anc: 0.4 }] }, previousStepOutputs: {} },
    }, 201));

    const workflowName = `e2e-agent-import-${agentId.slice(0, 8)}`;
    const registered = await request.post(`/api/workflow-definitions?namespace=${TEST_ORG_HANDLE}`, {
      headers: JSON_HEADERS,
      data: agentStepWorkflow(workflowName, { autonomyLevel: 'L4', agentId, agent: { prompt: 'Grade each AE.' } }),
    });
    expect(registered.status(), await registered.text()).toBe(201);
    const step = { namespace: TEST_ORG_HANDLE, workflowName, stepId: 'grade-aes' };
    const query = `namespace=${step.namespace}&workflowName=${step.workflowName}&stepId=${step.stepId}`;

    const { evaluator: imported } = EvaluatorOutputSchema.parse(await post(request, '/api/evaluation/evaluators', {
      ...step, name: evaluator.name, rule: evaluator.latest.rule, check: evaluator.latest.check, origin: 'agent',
    }, 201));
    expect(imported).toMatchObject({ workflowName, stepId: 'grade-aes', agentId: null, latest: { origin: 'agent', check: evaluator.latest.check } });

    const { evalCase: importedCase } = EvalCaseOutputSchema.parse(await post(request, '/api/evaluation/cases', {
      ...step, name: evalCase.name, input: evalCase.input, expectedOutput: evalCase.expectedOutput,
      expectation: evalCase.expectation, comparison: evalCase.comparison, split: evalCase.split,
      containsProductionData: evalCase.containsProductionData, origin: 'agent',
    }, 201));
    expect(importedCase).toMatchObject({ workflowName, stepId: 'grade-aes', agentId: null, origin: 'agent', input: evalCase.input });

    await post(request, '/api/evaluation/cases', {
      ...step, name: 'Mild rash, grade 1', expectation: 'positive',
      input: { triggerPayload: { events: [{ term: 'Rash maculo-papular', severity: 'mild' }] }, previousStepOutputs: {} },
    }, 201);

    const { evaluator: edited } = EvaluatorOutputSchema.parse(await post(request, `/api/evaluation/evaluators/${imported.id}/versions`, {
      rule: 'The result is a complete summary — checked only on this Step.',
    }, 201));
    expect(edited.latest.version).toBe(2);
    const agentsStill = EvaluatorOutputSchema.parse(await getJson(request, `/api/evaluation/evaluators/${evaluator.id}`));
    expect(agentsStill.evaluator.latest).toMatchObject({ version: 1, rule: 'The result carries a summary.' });

    await post(request, '/api/evaluation/acceptance-criteria', { ...step, criteria: { minPassRate: 1 } }, 201);
    await post(request, '/api/evaluation/datasets', step, 201);

    const prepared = EvalRunOutputSchema.parse(await post(request, '/api/evaluation/runs', { ...step, trialsPerCase: 1, concurrency: 2, budgetUsd: 1 }, 201));
    expect(prepared.evalRun.evaluators.map((entry) => entry.name)).toEqual(['summary-present']);
    expect(prepared.trials).toHaveLength(2);
    await post(request, `/api/evaluation/runs/${prepared.evalRun.id}/start`, { confirmedBudgetUsd: 1 });

    const finished: EvalRunOutput = await pollUntil(
      async () => {
        const body = EvalRunOutputSchema.parse(await getJson(request, `/api/evaluation/runs/${prepared.evalRun.id}`));
        return body.evalRun.status === 'completed' ? body : null;
      },
      { description: `Eval Run ${prepared.evalRun.id} to complete`, timeoutMs: 90_000 },
    );
    expect(finished.evalRun.acceptance?.status).toBe('met');

    const signed = await request.post('/api/evaluation/qualification', {
      headers: sessionCookieHeaders(member), data: { evalRunId: prepared.evalRun.id, decision: 'confirmed' },
    });
    expect(signed.status(), await signed.text()).toBe(201);
    expect(SignStepQualificationOutputSchema.parse(await signed.json()).qualification).toMatchObject({ decision: 'confirmed' });

    const qualification = GetStepQualificationOutputSchema.parse(await getJson(request, `/api/evaluation/qualification?${query}`));
    expect(qualification.validation).toMatchObject({ status: 'passed', evalRunId: prepared.evalRun.id });
  });
});
