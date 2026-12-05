import { test, expect } from '../helpers/test-fixtures';
import {
  apiKeyHeaders,
  sessionCookieHeaders,
  setupMultiNamespaceCallers,
  TEST_ORG_HANDLE,
  type MultiNamespaceFixture,
} from '../helpers/multi-namespace';

/**
 * L3 API E2E for `GET /api/workflow-monitoring/{stats,timeline}` — the
 * Monitoring tab's per-step run count / first-time acceptance rate / mean
 * duration and its time-bucketed history. The handler tests
 * (`get-workflow-monitoring-stats.test.ts` / `get-workflow-monitoring-timeline.test.ts`)
 * stub the repository, so they cannot prove the real Postgres aggregate SQL,
 * the route adapter, or auth middleware — only this journey does.
 *
 * Fixture: `Monitoring Stats Journey Workflow` (seed-data.ts) — a dedicated,
 * single-use definition with one review step (`quality-review`, autonomyLevel
 * L3) and 3 completed runs: 2 approved on the first decision, 1 revised.
 * Unique `definitionName` isolates these 3 rows from whatever parallel
 * journeys are doing to the shared `test` namespace, so the counts below are
 * exact, not lower bounds (same convention as `runs-page.journey.ts`).
 */

const WORKFLOW_NAME = 'Monitoring Stats Journey Workflow';
const STEP_ID = 'quality-review';

interface StepStat {
  stepId: string;
  runCount: number;
  acceptanceRate: number | null;
  meanDurationMs: number | null;
}

interface TimelineBucket {
  bucketStart: string;
  runCount: number;
  acceptanceRate: number | null;
  meanDurationMs: number | null;
}

function statsUrl(params: Record<string, string> = {}): string {
  const search = new URLSearchParams({ namespace: TEST_ORG_HANDLE, workflowName: WORKFLOW_NAME, ...params });
  return `/api/workflow-monitoring/stats?${search.toString()}`;
}

function timelineUrl(params: Record<string, string> = {}): string {
  const search = new URLSearchParams({
    namespace: TEST_ORG_HANDLE,
    workflowName: WORKFLOW_NAME,
    stepId: STEP_ID,
    bucketUnit: 'month',
    ...params,
  });
  return `/api/workflow-monitoring/timeline?${search.toString()}`;
}

test.describe('GET /api/workflow-monitoring/stats — API E2E', () => {
  let callers: MultiNamespaceFixture;

  test.beforeAll(async () => {
    callers = await setupMultiNamespaceCallers();
  });

  test('api-key caller: exact run count and acceptance rate for the fixture step', async ({ request }) => {
    const res = await request.get(statsUrl(), { headers: apiKeyHeaders() });
    expect(res.status(), await res.text()).toBe(200);

    const body = (await res.json()) as { steps: StepStat[] };
    const step = body.steps.find((candidate) => candidate.stepId === STEP_ID);
    expect(step).toBeDefined();
    expect(step!.runCount).toBe(3);
    // 2 approved on iteration 1, 1 revised: 2/3, not a rounded display value.
    expect(step!.acceptanceRate).toBeCloseTo(2 / 3, 10);
    expect(step!.meanDurationMs).not.toBeNull();
    expect(step!.meanDurationMs!).toBeGreaterThan(0);
  });

  test('unauthenticated request is rejected (401)', async ({ request }) => {
    const res = await request.get(statsUrl());
    expect(res.status()).toBe(401);
  });

  test('non-member caller with explicit namespace: no steps, NOT a 403 (intersection semantics)', async ({ request }) => {
    const res = await request.get(statsUrl(), { headers: sessionCookieHeaders(callers.outsider) });
    expect(res.status(), await res.text()).toBe(200);
    const body = (await res.json()) as { steps: StepStat[] };
    expect(body.steps.find((candidate) => candidate.stepId === STEP_ID)).toBeUndefined();
  });
});

test.describe('GET /api/workflow-monitoring/timeline — API E2E', () => {
  test('buckets the same 3 runs by month, with the same exact acceptance rate', async ({ request }) => {
    const res = await request.get(timelineUrl(), { headers: apiKeyHeaders() });
    expect(res.status(), await res.text()).toBe(200);

    const body = (await res.json()) as { buckets: TimelineBucket[] };
    expect(body.buckets.length).toBeGreaterThan(0);

    const totalRuns = body.buckets.reduce((sum, bucket) => sum + bucket.runCount, 0);
    expect(totalRuns).toBe(3);

    // All 3 fixture runs were created within hours of each other, so a
    // month-wide bucket holds every one of them in a single row.
    const bucket = body.buckets.find((candidate) => candidate.runCount === 3);
    expect(bucket).toBeDefined();
    expect(bucket!.acceptanceRate).toBeCloseTo(2 / 3, 10);
  });

  test('unauthenticated request is rejected (401)', async ({ request }) => {
    const res = await request.get(timelineUrl());
    expect(res.status()).toBe(401);
  });
});
