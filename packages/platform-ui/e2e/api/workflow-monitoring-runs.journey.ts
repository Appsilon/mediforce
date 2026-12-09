import { randomUUID } from 'node:crypto';
import { GetWorkflowMonitoringRunsOutputSchema } from '@mediforce/platform-api/contract';
import { test, expect } from '../helpers/test-fixtures';
import { TEST_ORG_HANDLE } from '../helpers/constants';
import { AUTH_HEADERS, agentStepWorkflow, awaitFinishedAgentRun, startRun } from '../helpers/agent-step-runs';

/**
 * L3 API E2E for `GET /api/workflow-monitoring/runs` — proves the real
 * Postgres join that resolves each row's `agentRunId` (#1782: "Add to Eval
 * Cases" on a Monitoring run), on top of the handler test
 * (`get-workflow-monitoring-runs.test.ts`), which stubs the repositories.
 */
test.describe('GET /api/workflow-monitoring/runs — API E2E', () => {
  test('a run\'s row carries the Agent Run id its step actually produced', async ({ request }) => {
    const workflowName = `e2e-monitoring-runs-${randomUUID().slice(0, 8)}`;
    const runId = await startRun(request, agentStepWorkflow(workflowName, { autonomyLevel: 'L4', agent: { prompt: 'Grade each AE.' } }));
    const agentRun = await awaitFinishedAgentRun(request, runId);

    const search = new URLSearchParams({ namespace: TEST_ORG_HANDLE, workflowName, stepId: 'grade-aes' });
    const res = await request.get(`/api/workflow-monitoring/runs?${search.toString()}`, { headers: AUTH_HEADERS });
    expect(res.status(), await res.text()).toBe(200);

    const body = GetWorkflowMonitoringRunsOutputSchema.parse(await res.json());
    const row = body.runs.find((candidate) => candidate.instance.id === runId);
    expect(row).toBeDefined();
    expect(row!.agentRunId).toBe(agentRun.id);
  });
});
