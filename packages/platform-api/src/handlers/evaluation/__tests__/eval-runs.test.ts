import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { WorkflowEngine } from '@mediforce/workflow-engine';
import { evalRunAcceptance } from '@mediforce/platform-core';
import { buildAgentOutputEnvelope, buildAgentRun, buildStepExecution, buildWorkflowDefinition } from '@mediforce/platform-core/testing';
import { noopRunKicker, type NoopRunKicker } from '../../../runtime/run-kicker';
import { ConflictError, NotFoundError, ValidationError } from '../../../errors';
import type { CallerScope } from '../../../repositories/index';
import { createEvaluator } from '../evaluators';
import { createEvalCase } from '../eval-cases';
import { saveEvalDataset } from '../eval-datasets';
import { setMcpEvalPolicy } from '../mcp-eval-policy';
import { listStepAgentRuns } from '../step-agent-runs';
import { advanceEvalRunOfInstance, cancelEvalRun, getEvalRun, listEvalRuns, prepareEvalRun, startEvalRun } from '../eval-runs';
import { setEvaluationBrief } from '../briefs';
import { setAcceptanceCriteria } from '../acceptance-criteria';
import { getStepQualification } from '../step-qualification';
import { evaluationFixture, GRADED_RUN, NAMESPACE, STEP, UNGRADED_RUN, WORKFLOW, type EvaluationFixture } from './fixture';

describe('Eval Runs (ADR-0023 D4, D10)', () => {
  let fixture: EvaluationFixture;
  let kicker: NoopRunKicker;
  let scope: CallerScope;
  let previousAllowLocal: string | undefined;

  afterEach(() => {
    vi.unstubAllGlobals();
    if (previousAllowLocal === undefined) delete process.env.ALLOW_LOCAL_AGENTS;
    else process.env.ALLOW_LOCAL_AGENTS = previousAllowLocal;
  });

  beforeEach(async () => {
    previousAllowLocal = process.env.ALLOW_LOCAL_AGENTS;
    process.env.ALLOW_LOCAL_AGENTS = 'true';
    fixture = await evaluationFixture();
    kicker = noopRunKicker();
    scope = fixture.scope();
    Object.assign(scope.system, {
      engine: new WorkflowEngine(fixture.processRepo, fixture.instanceRepo, fixture.auditRepo),
      runKicker: kicker,
    });

    await createEvaluator({ ...STEP, name: 'findings-present', rule: 'The result lists findings.', check: { kind: 'schema', schema: { required: ['findings'] } }, origin: 'user' }, scope);
    await createEvaluator({ ...STEP, name: 'fatal-flagged', rule: 'A fatal AE is flagged.', check: { kind: 'code', runtime: 'python', source: 'print(1)' }, origin: 'assistant' }, scope);
    for (const name of ['Grade 5 sepsis', 'Grade 4 neutropenia']) {
      await createEvalCase({
        ...STEP,
        name,
        input: { triggerPayload: { studyId: 'CDISCPILOT01' }, previousStepOutputs: { 'extract-aes': { events: [{ term: name }] } } },
        workspaceSeedCommit: 'a1b2c3d4',
        expectation: 'positive',
        expectedOutput: null, comparison: 'exact', agreementInstructions: null, evaluatorIds: null,
        split: 'dev',
        containsProductionData: false,
        origin: 'user',
      }, scope);
    }
    await saveEvalDataset(STEP, scope);
  });

  /** Plays the auto-runner: the trial's agent step ran and produced `result` at `costUsd`. */
  async function finishTrial(instanceId: string, result: Record<string, unknown>, costUsd: number) {
    const startedAt = new Date().toISOString();
    await fixture.instanceRepo.addStepExecution(instanceId, buildStepExecution({
      instanceId,
      stepId: 'grade-aes',
      startedAt,
      agentOutput: {
        confidence: 0.9, confidence_rationale: null, reasoning: null, model: 'anthropic/claude-sonnet-4',
        duration_ms: 4200, gitMetadata: null,
        tokenUsage: { inputTokens: 1000, outputTokens: 200 },
        estimatedCostUsd: costUsd,
      },
    }));
    await fixture.agentRunRepo.create(buildAgentRun({
      processInstanceId: instanceId, stepId: 'grade-aes', startedAt, envelope: buildAgentOutputEnvelope({ result }),
    }));
    await fixture.instanceRepo.update(instanceId, { status: 'completed', currentStepId: null });
    await advanceEvalRunOfInstance(scope, instanceId);
  }

  it('freezes the Evaluators with whether they count, runs MCP live and needs 100% pass by default, and needs a budget without an estimate', async () => {
    await expect(prepareEvalRun({ ...STEP, trialsPerCase: 2, concurrency: 2, suiteFromAgent: false }, scope)).rejects.toThrow(/set budgetUsd/);

    const { evalRun, trials, report } = await prepareEvalRun({ ...STEP, trialsPerCase: 2, concurrency: 2, budgetUsd: 5, suiteFromAgent: false }, scope);

    expect(evalRun).toMatchObject({ status: 'prepared', trialsPerCase: 2, budgetUsd: 5, definitionVersion: 1 });
    expect(evalRun.evaluators.map((evaluator) => [evaluator.name, evaluator.counted, evaluator.reason])).toEqual([
      ['fatal-flagged', false, 'source not approved'],
      ['findings-present', true, undefined],
    ]);
    expect(evalRun.mcpPolicy).toEqual({ edc: { mode: 'live' }, email: { mode: 'live' } });
    expect(evalRun.acceptanceCriteria).toEqual({ minPassRate: 1 });
    expect(evalRun.estimate).toMatchObject({ perTrialUsd: null, totalUsd: null, basis: 'unknown', sampleSize: 0 });
    expect(trials).toHaveLength(4);
    expect(report.trials).toMatchObject({ total: 4, inProgress: 4 });
  });

  it('ignores suiteFromAgentPreviousStepOutputs when suiteFromAgent is not true', async () => {
    const { evalRun } = await prepareEvalRun({
      ...STEP, trialsPerCase: 2, concurrency: 2, budgetUsd: 5, suiteFromAgent: false,
      suiteFromAgentPreviousStepOutputs: { extractedAes: [{ term: 'Sepsis' }] },
    }, scope);

    expect(evalRun.previousStepOutputs).toBeNull();
  });

  it('runs the step over every case with its Fingerprint, freezing the criteria in force — and no Brief', async () => {
    await setEvaluationBrief({ ...STEP, text: 'Grades AEs for the DSMB.', origin: 'user' }, scope);
    await setAcceptanceCriteria({ ...STEP, criteria: { minPassRate: 0.9 }, origin: 'user' }, scope);

    const { evalRun, trials } = await prepareEvalRun({ ...STEP, trialsPerCase: 2, concurrency: 2, budgetUsd: 5, suiteFromAgent: false }, scope);

    expect(evalRun.fingerprint).not.toBeNull();
    expect(evalRun).toMatchObject({ acceptanceCriteria: { minPassRate: 0.9 } });
    expect(evalRun).not.toHaveProperty('briefVersion');
    expect(trials).toHaveLength(2 * 2);
  });

  describe('refuses a step whose model is a moving alias (ADR-0023 D5)', () => {
    const run = { ...STEP, trialsPerCase: 1, concurrency: 1, budgetUsd: 5, suiteFromAgent: false };
    const ALIAS = '~anthropic/claude-sonnet-latest';

    async function setGraderModel(foundationModel: string) {
      const agent = await fixture.agentDefinitionRepo.getById('ae-grader');
      await fixture.agentDefinitionRepo.upsert('ae-grader', { ...agent!, foundationModel });
    }

    async function setStepModel(model: string) {
      await fixture.processRepo.saveWorkflowDefinition(buildWorkflowDefinition({
        name: WORKFLOW,
        namespace: NAMESPACE,
        version: 2,
        steps: [
          { id: 'extract-aes', name: 'Extract AEs', type: 'creation', executor: 'script', script: { runtime: 'python', inlineScript: 'print(1)' } },
          { id: 'grade-aes', name: 'Grade AEs', type: 'creation', executor: 'agent', agentId: 'ae-grader', agent: { prompt: 'Grade each AE.', model } },
          { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
        ],
        transitions: [{ from: 'extract-aes', to: 'grade-aes' }, { from: 'grade-aes', to: 'done' }],
      }));
      await fixture.processRepo.setDefaultWorkflowVersion(NAMESPACE, WORKFLOW, 2);
    }

    it('inherited from its Agent', async () => {
      await setGraderModel(ALIAS);
      await expect(prepareEvalRun(run, scope)).rejects.toThrow(ALIAS);
    });

    it('inherited from its Agent through a blank step model', async () => {
      await setGraderModel(ALIAS);
      await setStepModel('');
      await expect(prepareEvalRun(run, scope)).rejects.toThrow(ALIAS);
    });

    it('set on the step', async () => {
      await setStepModel(ALIAS);
      await expect(prepareEvalRun(run, scope)).rejects.toThrow(ALIAS);
    });
  });

  it('runs an Agent\'s trials with the step env its Evaluation holds', async () => {
    const agent = await fixture.agentDefinitionRepo.getById('ae-grader');
    await fixture.agentDefinitionRepo.upsert('ae-grader', { ...agent!, runtimeId: 'claude-code-agent' });
    const AGENT = { kind: 'agent', namespace: STEP.namespace, workflowName: null, stepId: null, agentId: 'ae-grader' } as const;
    await createEvaluator({ ...AGENT, name: 'findings-present', rule: 'The result lists findings.', check: { kind: 'schema', schema: { required: ['findings'] } }, origin: 'user' }, scope);
    await createEvalCase({
      ...AGENT,
      name: 'Grade 5 sepsis',
      input: { triggerPayload: {}, previousStepOutputs: {} },
      workspaceSeedCommit: null,
      expectation: 'positive',
      expectedOutput: null, comparison: 'exact', agreementInstructions: null, evaluatorIds: null,
      split: 'dev',
      containsProductionData: false,
      origin: 'user',
    }, scope);
    await saveEvalDataset(AGENT, scope);
    const env = { ANTHROPIC_BASE_URL: 'https://openrouter.ai/api', OPENROUTER_API_KEY: '{{OPENROUTER_API_KEY}}' };

    await setMcpEvalPolicy({ ...AGENT, env }, scope);

    const { evalRun } = await prepareEvalRun({ ...AGENT, trialsPerCase: 1, concurrency: 1, budgetUsd: 5, suiteFromAgent: false }, scope);
    expect(evalRun.env).toEqual(env);
    await startEvalRun({ evalRunId: evalRun.id, confirmedBudgetUsd: 5 }, scope);

    const trial = await fixture.instanceRepo.getById(kicker.kicks[0]!.instanceId);
    expect(trial?.evalDefinition?.steps[0]).toMatchObject({ plugin: 'claude-code-agent', env });
  });

  it('reads an Agent\'s Fingerprint with the trial env its Eval Runs ran with, so an unchanged agent stays unchanged', async () => {
    const agent = await fixture.agentDefinitionRepo.getById('ae-grader');
    await fixture.agentDefinitionRepo.upsert('ae-grader', { ...agent!, runtimeId: 'claude-code-agent' });
    const AGENT = { kind: 'agent', namespace: STEP.namespace, workflowName: null, stepId: null, agentId: 'ae-grader' } as const;
    await createEvaluator({ ...AGENT, name: 'findings-present', rule: 'The result lists findings.', check: { kind: 'schema', schema: { required: ['findings'] } }, origin: 'user' }, scope);
    await createEvalCase({
      ...AGENT,
      name: 'Grade 5 sepsis',
      input: { triggerPayload: {}, previousStepOutputs: {} },
      workspaceSeedCommit: null,
      expectation: 'positive',
      expectedOutput: null, comparison: 'exact', agreementInstructions: null, evaluatorIds: null,
      split: 'dev',
      containsProductionData: false,
      origin: 'user',
    }, scope);
    await saveEvalDataset(AGENT, scope);
    await setMcpEvalPolicy({ ...AGENT, env: { ANTHROPIC_BASE_URL: 'https://openrouter.ai/api' } }, scope);

    const { evalRun } = await prepareEvalRun({ ...AGENT, trialsPerCase: 1, concurrency: 1, budgetUsd: 5, suiteFromAgent: false }, scope);

    expect((await getStepQualification(AGENT, scope)).fingerprint.hash).toBe(evalRun.fingerprint?.hash);
  });

  it('refuses to start without the person confirming the budget', async () => {
    const { evalRun } = await prepareEvalRun({ ...STEP, trialsPerCase: 1, concurrency: 1, budgetUsd: 5, suiteFromAgent: false }, scope);

    await expect(startEvalRun({ evalRunId: evalRun.id }, scope)).rejects.toBeInstanceOf(ValidationError);
    await expect(startEvalRun({ evalRunId: evalRun.id, confirmedBudgetUsd: 4 }, scope)).rejects.toBeInstanceOf(ValidationError);
    expect((await getEvalRun({ evalRunId: evalRun.id }, scope)).evalRun.status).toBe('prepared');
    expect(kicker.kicks).toEqual([]);
  });

  it('runs every trial as a single-step run, scores it, and reports the Scores', async () => {
    const { evalRun } = await prepareEvalRun({ ...STEP, trialsPerCase: 2, concurrency: 2, budgetUsd: 5, suiteFromAgent: false }, scope);
    const started = await startEvalRun({ evalRunId: evalRun.id, confirmedBudgetUsd: 5 }, scope);

    expect(started.evalRun.status).toBe('running');
    expect(kicker.kicks).toHaveLength(2);
    const firstTrial = await fixture.instanceRepo.getById(kicker.kicks[0]!.instanceId);
    expect(firstTrial).toMatchObject({
      status: 'running',
      currentStepId: 'grade-aes',
      evalRunId: evalRun.id,
      workspaceStartCommit: 'a1b2c3d4',
      triggerPayload: { studyId: 'CDISCPILOT01' },
    });

    // Three trials produce findings, one does not.
    const results = [{ findings: ['sepsis: 5'] }, { findings: [] }, { summary: 'no findings' }, { findings: ['neutropenia: 4'] }];
    for (let index = 0; index < results.length; index++) {
      await finishTrial(kicker.kicks[index]!.instanceId, results[index]!, 0.25);
    }

    const { evalRun: finished, trials, report } = await getEvalRun({ evalRunId: evalRun.id }, scope);
    expect(finished.status).toBe('completed');
    expect(finished.acceptance).toMatchObject({ status: 'missed' });
    expect((await listEvalRuns(STEP, scope)).evalRuns[0]!.acceptance).toEqual(finished.acceptance);
    expect(finished.spentUsd).toBeCloseTo(1, 10);
    expect(trials.every((trial) => trial.status === 'scored')).toBe(true);

    const findings = report.evaluators.find((evaluator) => evaluator.name === 'findings-present')!;
    expect(findings).toMatchObject({ passes: 3, failures: 1, errors: 0, passRate: 0.75, counted: true });
    expect(findings.wilsonLower).toBeCloseTo(0.3006, 3);
    expect(findings.passAtK! + findings.passHatK!).toBeGreaterThan(0);
    expect(report).toMatchObject({ costUsd: 1, inputTokens: 4000, outputTokens: 800, meanCostUsd: 0.25, meanDurationMs: 4200 });

    // The code check writes no result.json: every trial is an error for it, never a failure.
    const code = report.evaluators.find((evaluator) => evaluator.name === 'fatal-flagged')!;
    expect(code).toMatchObject({ passes: 0, failures: 0, errors: 4, passRate: null, counted: false });

    const scores = await fixture.scoreRepo.list({ name: 'findings-present', limit: 50 });
    expect(scores).toHaveLength(4);
    expect(scores[0]).toMatchObject({ source: 'deterministic', metadata: { evalRunId: evalRun.id, evaluatorVersion: 1, counted: true } });
  });

  it('stops starting trials once spend reaches the budget', async () => {
    const { evalRun } = await prepareEvalRun({ ...STEP, trialsPerCase: 2, concurrency: 1, budgetUsd: 1, suiteFromAgent: false }, scope);
    await startEvalRun({ evalRunId: evalRun.id, confirmedBudgetUsd: 1 }, scope);

    await finishTrial(kicker.kicks[0]!.instanceId, { findings: [] }, 0.6);
    await finishTrial(kicker.kicks[1]!.instanceId, { findings: [] }, 0.6);

    const { evalRun: stopped, report } = await getEvalRun({ evalRunId: evalRun.id }, scope);
    expect(kicker.kicks).toHaveLength(2);
    expect(stopped.status).toBe('budget_exceeded');
    expect(report.trials).toMatchObject({ scored: 2, skipped: 2, inProgress: 0 });
  });

  it('cancels: pending trials are skipped and a cancelled run cannot be cancelled again', async () => {
    const { evalRun } = await prepareEvalRun({ ...STEP, trialsPerCase: 1, concurrency: 1, budgetUsd: 5, suiteFromAgent: false }, scope);
    const { evalRun: cancelled, report } = await cancelEvalRun({ evalRunId: evalRun.id }, scope);

    expect(cancelled.status).toBe('cancelled');
    expect(report.trials.skipped).toBe(2);
    await expect(cancelEvalRun({ evalRunId: evalRun.id }, scope)).rejects.toBeInstanceOf(ConflictError);
  });

  it('runs, stops and reads a step only an older version has; an unpinned run takes the runnable version, an archived one none', async () => {
    await fixture.processRepo.saveWorkflowDefinition(buildWorkflowDefinition({
      name: WORKFLOW,
      namespace: NAMESPACE,
      version: 2,
      steps: [
        { id: 'extract-aes', name: 'Extract AEs', type: 'creation', executor: 'script', script: { runtime: 'python', inlineScript: 'print(1)' } },
        { id: 'grade-events', name: 'Grade events', type: 'creation', executor: 'agent', agentId: 'ae-grader', agent: { prompt: 'Grade each event.' } },
        { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
      ],
      transitions: [{ from: 'extract-aes', to: 'grade-events' }, { from: 'grade-events', to: 'done' }],
    }));
    await fixture.processRepo.setDefaultWorkflowVersion(NAMESPACE, WORKFLOW, 2);

    await expect(prepareEvalRun({ ...STEP, trialsPerCase: 1, concurrency: 1, budgetUsd: 5, suiteFromAgent: false }, scope)).rejects.toBeInstanceOf(NotFoundError);
    const { evalRun: prepared } = await prepareEvalRun({ ...STEP, definitionVersion: 1, trialsPerCase: 1, concurrency: 1, budgetUsd: 5, suiteFromAgent: false }, scope);
    const { evalRun: started } = await startEvalRun({ evalRunId: prepared.id, confirmedBudgetUsd: 5 }, scope);
    expect(started).toMatchObject({ definitionVersion: 1, status: 'running' });
    expect((await cancelEvalRun({ evalRunId: prepared.id }, scope)).evalRun.status).toBe('cancelled');
    expect((await listEvalRuns(STEP, scope)).evalRuns.map((run) => run.id)).toEqual([prepared.id]);

    await fixture.processRepo.setVersionArchived(NAMESPACE, WORKFLOW, 1, true);
    await expect(prepareEvalRun({ ...STEP, definitionVersion: 1, trialsPerCase: 1, concurrency: 1, budgetUsd: 5, suiteFromAgent: false }, scope)).rejects.toThrow(/v1 is archived/);
  });

  it('still scores and charges a trial that was running when the run was cancelled', async () => {
    const { evalRun } = await prepareEvalRun({ ...STEP, trialsPerCase: 2, concurrency: 1, budgetUsd: 5, suiteFromAgent: false }, scope);
    await startEvalRun({ evalRunId: evalRun.id, confirmedBudgetUsd: 5 }, scope);
    const storeAcceptance = vi.spyOn(fixture.evaluationRepo, 'setEvalRunAcceptance');
    const { evalRun: justCancelled } = await cancelEvalRun({ evalRunId: evalRun.id }, scope);
    expect(justCancelled.acceptance).toMatchObject({ status: 'not_judged' });
    expect(storeAcceptance).toHaveBeenCalledTimes(1);
    expect(await fixture.evaluationRepo.listEvalRunIdsToDrive()).toEqual([evalRun.id]);

    await finishTrial(kicker.kicks[0]!.instanceId, { findings: [] }, 0.25);

    const { evalRun: cancelled, report } = await getEvalRun({ evalRunId: evalRun.id }, scope);
    expect(cancelled.status).toBe('cancelled');
    // The late trial's grades rewrite the stored acceptance.
    expect(storeAcceptance).toHaveBeenCalledTimes(2);
    expect(cancelled.acceptance).toEqual(evalRunAcceptance(cancelled, report));
    expect(cancelled.spentUsd).toBeCloseTo(0.25, 10);
    expect(report.trials).toMatchObject({ scored: 1, skipped: 3, inProgress: 0 });
    expect(await fixture.evaluationRepo.listEvalRunIdsToDrive()).toEqual([]);
    expect(kicker.kicks).toHaveLength(1);
  });

  /** Adds an LLM judge Evaluator whose every call spends 4000 tokens in and 500 out, priced as `prices` says. */
  async function withJudge(prices: ReadonlyArray<{ id: string; pricing: { input: number; output: number } }>) {
    await createEvaluator({
      ...STEP, name: 'grades-present', rule: 'Every AE carries a grade.', origin: 'user',
      check: { kind: 'llm_judge', model: 'anthropic/claude-haiku-4.5', rubric: 'Every AE carries a grade.', minConfidence: 0.7 },
    }, scope);
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify({
      choices: [{ message: { content: '{"rationale": "Every AE is graded.", "passed": true, "confidence": 0.75}' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 4000, completion_tokens: 500 },
    }))));
    Object.assign(scope, {
      workspaceSecrets: { getSecrets: async () => ({ OPENROUTER_API_KEY: 'sk-test' }) },
      models: { list: async () => prices, getById: async (id: string) => prices.find((entry) => entry.id === id) ?? null },
    });
  }

  it('charges each LLM judge call to its trial and to the run\'s spend, and keeps it on the Score', async () => {
    await withJudge([{ id: 'anthropic/claude-haiku-4.5', pricing: { input: 0.000001, output: 0.000005 } }]);
    const { evalRun } = await prepareEvalRun({ ...STEP, trialsPerCase: 1, concurrency: 2, budgetUsd: 5, suiteFromAgent: false }, scope);
    await startEvalRun({ evalRunId: evalRun.id, confirmedBudgetUsd: 5 }, scope);

    for (const kick of kicker.kicks) await finishTrial(kick.instanceId, { findings: [] }, 0.25);

    // 4000 × $0.000001 + 500 × $0.000005 = $0.0065 per judge call.
    const { evalRun: finished, trials, report } = await getEvalRun({ evalRunId: evalRun.id }, scope);
    expect(trials).toHaveLength(2);
    for (const trial of trials) expect(trial.costUsd).toBeCloseTo(0.2565, 10);
    expect(finished.spentUsd).toBeCloseTo(0.513, 10);
    expect(report.costUsd).toBeCloseTo(0.513, 10);
    const [judgeScore] = await fixture.scoreRepo.list({ name: 'grades-present', limit: 50 });
    expect(judgeScore?.metadata?.judgeCostUsd).toBeCloseTo(0.0065, 10);
    expect(judgeScore).toMatchObject({ comment: 'Every AE is graded.', metadata: { judgeConfidence: 0.75, judgeMinConfidence: 0.7 } });
    expect(report.judgeVerdicts.map((verdict) => [verdict.passed, verdict.confidence, verdict.counts])).toEqual([[true, 0.75, true], [true, 0.75, true]]);
  });

  it('says so on the trial when the judge\'s model has no registry price', async () => {
    await withJudge([]);
    const { evalRun } = await prepareEvalRun({ ...STEP, trialsPerCase: 1, concurrency: 1, budgetUsd: 5, suiteFromAgent: false }, scope);
    await startEvalRun({ evalRunId: evalRun.id, confirmedBudgetUsd: 5 }, scope);

    await finishTrial(kicker.kicks[0]!.instanceId, { findings: [] }, 0.25);

    const [trial] = (await getEvalRun({ evalRunId: evalRun.id }, scope)).trials.filter((candidate) => candidate.status === 'scored');
    expect(trial?.costUsd).toBeCloseTo(0.25, 10);
    expect(trial?.error).toContain("grades-present: judge model 'anthropic/claude-haiku-4.5' has no registry price");
  });

  it('keeps trial Agent Runs out of the step\'s production runs', async () => {
    const { evalRun } = await prepareEvalRun({ ...STEP, trialsPerCase: 1, concurrency: 1, budgetUsd: 5, suiteFromAgent: false }, scope);
    await startEvalRun({ evalRunId: evalRun.id, confirmedBudgetUsd: 5 }, scope);
    await finishTrial(kicker.kicks[0]!.instanceId, { findings: [] }, 0.1);

    const { runs } = await listStepAgentRuns({ ...STEP, limit: 20 }, scope);
    expect(runs.map((run) => run.id).sort()).toEqual([GRADED_RUN, UNGRADED_RUN].sort());
  });

  describe('running the entry Step\'s Agent\'s suite (ADR-0029 D10)', () => {
    const AGENT = { kind: 'agent', namespace: NAMESPACE, workflowName: null, stepId: null, agentId: 'ae-grader' } as const;
    const ENTRY_WORKFLOW = 'ae-grading-entry';
    const ENTRY_STEP = { kind: 'step', namespace: NAMESPACE, workflowName: ENTRY_WORKFLOW, stepId: 'grade', agentId: null } as const;

    beforeEach(async () => {
      const agent = await fixture.agentDefinitionRepo.getById('ae-grader');
      await fixture.agentDefinitionRepo.upsert('ae-grader', { ...agent!, runtimeId: 'claude-code-agent' });
      await fixture.processRepo.saveWorkflowDefinition(buildWorkflowDefinition({
        name: ENTRY_WORKFLOW,
        namespace: NAMESPACE,
        steps: [
          { id: 'grade', name: 'Grade', type: 'creation', executor: 'agent', agentId: 'ae-grader', agent: { prompt: 'Grade each AE, briefly.' } },
          { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
        ],
        transitions: [{ from: 'grade', to: 'done' }],
      }));
      await createEvaluator({ ...AGENT, name: 'agent-findings-present', rule: 'The result lists findings.', check: { kind: 'schema', schema: { required: ['findings'] } }, origin: 'user' }, scope);
      await createEvalCase({
        ...AGENT,
        name: 'Agent case',
        input: { triggerPayload: { studyId: 'CDISCPILOT01' }, previousStepOutputs: {} },
        workspaceSeedCommit: null,
        expectation: 'positive',
        expectedOutput: null, comparison: 'exact', agreementInstructions: null, evaluatorIds: null,
        split: 'dev',
        containsProductionData: false,
        origin: 'user',
      }, scope);
      await saveEvalDataset(AGENT, scope);
      await setAcceptanceCriteria({ ...AGENT, criteria: { minPassRate: 0.9 }, origin: 'user' }, scope);
    });

    it('prepares the Step\'s own run from its Agent\'s suite, the verdict still the Step\'s own', async () => {
      const { evalRun } = await prepareEvalRun({ ...ENTRY_STEP, trialsPerCase: 1, concurrency: 1, budgetUsd: 5, suiteFromAgent: true }, scope);

      expect(evalRun).toMatchObject({ workflowName: ENTRY_WORKFLOW, stepId: 'grade', agentId: null, agentVersion: null, definitionVersion: 1 });
      expect(evalRun.evaluators.map((evaluator) => evaluator.name)).toEqual(['agent-findings-present']);
      expect(evalRun.acceptanceCriteria).toMatchObject({ minPassRate: 0.9 });
    });

    it('refuses a Step that is not its workflow\'s entry step', async () => {
      await expect(prepareEvalRun({ ...STEP, trialsPerCase: 1, concurrency: 1, budgetUsd: 5, suiteFromAgent: true }, scope))
        .rejects.toThrow(/entry step/);
    });

    it('prepares a non-entry Step\'s run from its Agent\'s suite when given previousStepOutputs', async () => {
      const { evalRun } = await prepareEvalRun({
        ...STEP, trialsPerCase: 1, concurrency: 1, budgetUsd: 5, suiteFromAgent: true,
        suiteFromAgentPreviousStepOutputs: { extractedAes: [{ term: 'Sepsis' }] },
      }, scope);

      expect(evalRun).toMatchObject({ workflowName: WORKFLOW, stepId: 'grade-aes', previousStepOutputs: { extractedAes: [{ term: 'Sepsis' }] } });
      expect(evalRun.evaluators.map((evaluator) => evaluator.name)).toEqual(['agent-findings-present']);
    });

    it('refuses an Agent subject, which already runs its own suite', async () => {
      await expect(prepareEvalRun({ ...AGENT, trialsPerCase: 1, concurrency: 1, budgetUsd: 5, suiteFromAgent: true }, scope))
        .rejects.toThrow(/already runs its own suite/);
    });
  });
});
