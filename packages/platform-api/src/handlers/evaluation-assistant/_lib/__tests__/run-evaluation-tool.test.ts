import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { z } from 'zod';
import type { CallerScope } from '../../../../repositories/index';
import { EVALUATION_ASSISTANT_PLATFORM_TOOLS, type StoredAgentTrajectoryEntry } from '@mediforce/platform-core';
import { InMemoryAgentTrajectoryRepository, InMemoryResourceShareRepository, InMemorySkillRepository, buildAgentOutputEnvelope, buildAgentRun, buildProcessInstance, buildWorkflowDefinition } from '@mediforce/platform-core/testing';
import { createTestScope } from '../../../../repositories/__tests__/create-test-scope';
import { loadEvaluationSubject } from '../../../evaluation/_lib/evaluation-subject';
import { createEvalCase } from '../../../evaluation/eval-cases';
import { createEvaluator } from '../../../evaluation/evaluators';
import { saveEvalDataset } from '../../../evaluation/eval-datasets';
import { prepareEvalRun } from '../../../evaluation/eval-runs';
import { setAcceptanceCriteria } from '../../../evaluation/acceptance-criteria';
import { recordScore } from '../../../scores/record-score';
import { createSkill } from '../../../skills/create-skill';
import { executeEvaluationTool, type UnattendedGrant } from '../run-evaluation-tool';
import { addAgentWorkflowRun, addStepRun, evaluationFixture, GRADED_RUN, NAMESPACE, STEP, UNGRADED_RUN, WORKFLOW } from '../../../evaluation/__tests__/fixture';
import { gitWorkspace } from '../../../evaluation/__tests__/git-workspace';
import { evalScenario, finishEvalRun } from '../../../evaluation/__tests__/finished-eval-run';
import { userCaller } from '../../../../repositories/__tests__/create-test-scope';

type ListedWorkflowRuns = {
  workflowRuns: Array<{ workflowRunId: string; rounds: Array<{ agentRunId: string; reviewVerdict: unknown }> }>;
};

async function setup(entries?: StoredAgentTrajectoryEntry[]) {
  const fixture = await evaluationFixture();
  let scope = fixture.scope();
  if (entries !== undefined) {
    const agentTrajectoryRepo = new InMemoryAgentTrajectoryRepository(fixture.agentRunRepo);
    await agentTrajectoryRepo.append(GRADED_RUN, entries);
    scope = createTestScope({ ...fixture, agentTrajectoryRepo, caller: scope.caller });
  }
  const { definition, step, agent } = await loadEvaluationSubject(scope, STEP, 'read');
  return { fixture, scope, context: { step: STEP, definition, workflowStep: step, agent } };
}

describe('executeEvaluationTool', () => {
  describe('get_trajectory', () => {
    const source = `${'print("driver step")\n'.repeat(100)}print("driver complete")\n`;
    const entries: StoredAgentTrajectoryEntry[] = Array.from({ length: 273 }, (_, seq) => ({
      seq,
      ts: '2026-09-22T09:00:00.000Z',
      ...(seq === 202
        ? { type: 'tool_use', tool_name: 'Write', input: { file_path: 'driver.py', content: source } }
        : { type: seq % 2 === 0 ? 'system' : 'thinking', text: `Entry ${seq}` }),
    }));
    const pageSchema = z.object({
      entries: z.array(z.unknown()),
      total: z.number(),
      nextOffset: z.number().nullable(),
    });

    it('retrieves all 273 entries in default pages, including the complete Write source at seq 202', async () => {
      const { scope, context } = await setup(entries);
      const collected: unknown[] = [];
      for (const offset of [0, 50, 100, 150, 200, 250]) {
        const args = offset === 0 ? { agentRunId: GRADED_RUN } : { agentRunId: GRADED_RUN, offset };
        const page = pageSchema.parse(await executeEvaluationTool('get_trajectory', args, scope, context));
        expect(page).toEqual({
          entries: entries.slice(offset, offset + 50),
          total: 273,
          nextOffset: offset === 250 ? null : offset + 50,
        });
        collected.push(...page.entries);
      }
      expect(collected).toEqual(entries);
      expect(collected[202]).toMatchObject({ input: { content: source } });
    });

    it('supports the maximum page size and a shorter final page', async () => {
      const { scope, context } = await setup(entries);
      expect(await executeEvaluationTool('get_trajectory', { agentRunId: GRADED_RUN, limit: 150 }, scope, context))
        .toEqual({ entries: entries.slice(0, 150), total: 273, nextOffset: 150 });
      expect(await executeEvaluationTool('get_trajectory', { agentRunId: GRADED_RUN, offset: 150, limit: 150 }, scope, context))
        .toEqual({ entries: entries.slice(150), total: 273, nextOffset: null });
    });

    it.each([272, 273, 300])('ends pagination at offset %i without dropping the last entry', async (offset) => {
      const { scope, context } = await setup(entries);
      expect(await executeEvaluationTool('get_trajectory', { agentRunId: GRADED_RUN, offset, limit: 1 }, scope, context))
        .toEqual({ entries: entries.slice(offset, offset + 1), total: 273, nextOffset: null });
    });

    it('returns an explicit end for an empty trajectory', async () => {
      const { scope, context } = await setup([]);
      expect(await executeEvaluationTool('get_trajectory', { agentRunId: GRADED_RUN }, scope, context))
        .toEqual({ entries: [], total: 0, nextOffset: null });
    });

    it.each([
      { offset: -1 }, { offset: 1.5 }, { offset: '1' }, { offset: null },
      { limit: 0 }, { limit: -1 }, { limit: 151 }, { limit: 1.5 }, { limit: '50' }, { limit: null },
    ])('rejects invalid pagination %j', async (pagination) => {
      const { scope, context } = await setup();
      const args = { agentRunId: GRADED_RUN, ...pagination };
      expect(EVALUATION_ASSISTANT_PLATFORM_TOOLS.get_trajectory.safeParse(args).success).toBe(false);
      await expect(executeEvaluationTool('get_trajectory', args, scope, context)).rejects.toThrow();
    });

    it('exposes pagination instructions and defaults in the model-visible schema', () => {
      const schema = z.toJSONSchema(EVALUATION_ASSISTANT_PLATFORM_TOOLS.get_trajectory, { io: 'input' });
      expect(schema.description).toContain('nextOffset');
      expect(schema.description).toContain('null');
      expect(schema.properties).toMatchObject({
        offset: { type: 'integer', minimum: 0, default: 0, description: expect.stringContaining('zero-based') },
        limit: { type: 'integer', minimum: 1, maximum: 150, default: 50, description: expect.any(String) },
      });
    });

    it.each([
      { namespace: 'pharma-b' }, { workflowName: 'another-workflow' }, { stepId: 'another-step' },
    ])('refuses a trajectory outside the evaluated step: %j', async (mismatch) => {
      const { scope, context } = await setup(entries);
      await expect(executeEvaluationTool('get_trajectory', { agentRunId: GRADED_RUN, offset: 200 }, scope, {
        ...context, step: { ...STEP, ...mismatch },
      })).rejects.toThrow('is not a run of step');
    });
  });

  it('describes what an evaluation plan reads: agent, I/O, MCP servers in production and in trials, upstream steps', async () => {
    const { scope, context } = await setup();
    const workflowStep = {
      ...context.workflowStep,
      agent: { ...context.workflowStep.agent, outputSchema: { required: ['findings'] } },
      mcpRestrictions: { edc: { denyTools: ['write_record'] } },
    };
    const result = await executeEvaluationTool('get_step', {}, scope, { ...context, workflowStep });

    expect(result).toMatchObject({
      agent: { name: 'AE grader', inputDescription: 'Extracted AEs', outputDescription: 'Graded AEs' },
      outputSchema: { required: ['findings'] },
      mcpServers: [
        { name: 'edc', inProduction: ['read_record'], inEvalTrials: { mode: 'live', defaulted: true } },
        { name: 'email', inProduction: 'all tools', inEvalTrials: { mode: 'live', defaulted: true } },
      ],
      upstreamSteps: [{ id: 'extract-aes', name: 'Extract AEs', executor: 'script' }],
    });
  });

  it('reports MCP access exactly as production resolves it, refusals included', async () => {
    const { scope, context } = await setup();
    const mcpServersWith = async (mcpRestrictions: Record<string, { disable?: boolean; denyTools?: string[] }>) =>
      ((await executeEvaluationTool('get_step', {}, scope, { ...context, workflowStep: { ...context.workflowStep, mcpRestrictions } })) as {
        mcpServers: Array<{ name: string; inProduction: unknown }>;
      }).mcpServers.map(({ name, inProduction }) => [name, inProduction]);

    expect(await mcpServersWith({ edc: { denyTools: ['read_record', 'write_record'] }, email: { disable: true } })).toEqual([
      ['edc', 'none — disabled, or every tool denied, for this step'],
      ['email', 'none — disabled, or every tool denied, for this step'],
    ]);
    expect(await mcpServersWith({ email: { denyTools: ['send'] } })).toEqual([
      ['edc', expect.stringMatching(/^the step does not start: .*email.*no allowedTools/)],
      ['email', expect.stringMatching(/^the step does not start: /)],
    ]);
    expect(await mcpServersWith({ githuub: { disable: true } })).toEqual([
      ['edc', expect.stringContaining('"githuub" which is not defined on the agent')],
      ['email', expect.stringContaining('"githuub" which is not defined on the agent')],
    ]);
  });

  it('lists runs with the reviewer\'s verdict, so the outputs worth labelling can be picked', async () => {
    const { scope, context } = await setup();
    await recordScore({
      subject: { type: 'agent_run', id: UNGRADED_RUN }, name: 'human_verdict', value: 0, label: 'reject', comment: 'No grades.',
      source: 'human', createdBy: 'reviewer-1', metadata: null, namespace: NAMESPACE, processInstanceId: null,
      stepId: 'grade-aes', evaluatorId: null, supersedes: null, basis: 'test',
    }, scope);
    const { workflowRuns } = await executeEvaluationTool('list_step_runs', {}, scope, context) as ListedWorkflowRuns;
    expect(workflowRuns.map(({ rounds }) => rounds.map((round) => [round.agentRunId, round.reviewVerdict]))).toEqual([
      [[UNGRADED_RUN, { verdict: 'reject', comment: 'No grades.', paramValues: {} }]],
      [[GRADED_RUN, null]],
    ]);
  });

  it('lists the param values a reviewer sent a run back with, which say why when there is no comment', async () => {
    const { scope, context } = await setup();
    await recordScore({
      subject: { type: 'agent_run', id: UNGRADED_RUN }, name: 'human_verdict', value: 0.5, label: 'revise', comment: null,
      source: 'human', createdBy: 'reviewer-1', metadata: { paramValues: { Reason: 'Grade the sepsis event', Proposition: '' } }, namespace: NAMESPACE, processInstanceId: null,
      stepId: 'grade-aes', evaluatorId: null, supersedes: null, basis: 'test',
    }, scope);
    const { workflowRuns } = await executeEvaluationTool('list_step_runs', {}, scope, context) as ListedWorkflowRuns;
    expect(workflowRuns[0]?.rounds[0]?.reviewVerdict).toEqual({ verdict: 'revise', comment: null, paramValues: { Reason: 'Grade the sepsis event' } });
  });

  it('lists every review round of a Workflow Run oldest first, so a request for changes and the output approved after it read together', async () => {
    const { fixture, scope, context } = await setup();
    await addStepRun(fixture, { instanceId: 'run-revised', agentRunId: 'agent-run-round-1', result: { findings: [] }, at: '2026-09-23T09:00:00.000Z' });
    await fixture.agentRunRepo.create(buildAgentRun({
      id: 'agent-run-round-2',
      processInstanceId: 'run-revised',
      stepId: 'grade-aes',
      startedAt: '2026-09-23T10:00:00.000Z',
      envelope: buildAgentOutputEnvelope({ result: { findings: [{ term: 'Sepsis', grade: 5 }] } }),
    }));
    const verdict = (agentRunId: string, label: string, value: number, comment: string | null) => recordScore({
      subject: { type: 'agent_run', id: agentRunId }, name: 'human_verdict', value, label, comment,
      source: 'human', createdBy: 'reviewer-1', metadata: null, namespace: NAMESPACE, processInstanceId: 'run-revised',
      stepId: 'grade-aes', evaluatorId: null, supersedes: null, basis: 'test',
    }, scope);
    await verdict('agent-run-round-1', 'revise', 0.5, 'Sepsis with a fatal outcome is Grade 5.');
    await verdict('agent-run-round-2', 'approve', 1, null);

    const { workflowRuns } = await executeEvaluationTool('list_step_runs', { limit: 1 }, scope, context) as ListedWorkflowRuns;
    expect(workflowRuns).toEqual([{
      workflowRunId: 'run-revised',
      rounds: [
        expect.objectContaining({ agentRunId: 'agent-run-round-1', reviewVerdict: { verdict: 'revise', comment: 'Sepsis with a fatal outcome is Grade 5.', paramValues: {} }, result: { findings: [] } }),
        expect.objectContaining({ agentRunId: 'agent-run-round-2', reviewVerdict: { verdict: 'approve', comment: null, paramValues: {} } }),
      ],
    }]);
  });

  it('lists and reads the workspace a run started from', async () => {
    const { fixture, scope, context } = await setup();
    const workspace = gitWorkspace({ 'data/ae.csv': 'AETERM,AETOXGR\nSepsis,5\n' });
    try {
      await addStepRun(fixture, {
        instanceId: 'run-with-files', agentRunId: 'agent-run-with-files', result: {}, at: '2026-09-22T11:00:00.000Z',
        gitMetadata: { repoUrl: workspace.repoPath, commitSha: workspace.stepCommit },
      });
      expect(await executeEvaluationTool('list_workspace_files', { agentRunId: 'agent-run-with-files' }, scope, context))
        .toEqual({ commit: workspace.seedCommit, files: [{ path: 'data/ae.csv', size: 24 }], total: 1 });
      expect(await executeEvaluationTool('read_workspace_file', { agentRunId: 'agent-run-with-files', path: 'data/ae.csv' }, scope, context))
        .toEqual({ path: 'data/ae.csv', size: 24, content: 'AETERM,AETOXGR\nSepsis,5\n' });
      await expect(executeEvaluationTool('read_workspace_file', { agentRunId: 'agent-run-with-files', path: 'graded.json' }, scope, context))
        .rejects.toThrow("has no file 'graded.json' in the workspace it started from");
      expect(await executeEvaluationTool('list_workspace_files', { agentRunId: GRADED_RUN }, scope, context))
        .toMatchObject({ files: [], note: expect.stringContaining('no workspace') });
      await expect(executeEvaluationTool('read_workspace_file', { agentRunId: GRADED_RUN, path: 'data/ae.csv' }, scope, context))
        .rejects.toThrow(`Agent Run '${GRADED_RUN}' had no workspace`);
    } finally {
      workspace.remove();
    }
  });

  it('lists and reads the workspace a run left behind, with the files it wrote', async () => {
    const { fixture, scope, context } = await setup();
    const workspace = gitWorkspace({ 'data/ae.csv': 'AETERM,AETOXGR\nSepsis,5\n' });
    try {
      await addStepRun(fixture, {
        instanceId: 'run-with-files', agentRunId: 'agent-run-with-files', result: {}, at: '2026-09-22T11:00:00.000Z',
        gitMetadata: { repoUrl: workspace.repoPath, commitSha: workspace.stepCommit },
      });
      expect(await executeEvaluationTool('list_workspace_files', { agentRunId: 'agent-run-with-files', at: 'end' }, scope, context))
        .toEqual({ commit: workspace.stepCommit, files: [{ path: 'data/ae.csv', size: 24 }, { path: 'graded.json', size: 15 }], total: 2 });
      expect(await executeEvaluationTool('read_workspace_file', { agentRunId: 'agent-run-with-files', path: 'graded.json', at: 'end' }, scope, context))
        .toEqual({ path: 'graded.json', size: 15, content: '{"findings":[]}' });
    } finally {
      workspace.remove();
    }
  });

  it('refuses the workspace of a run that gave no result', async () => {
    const { fixture, scope, context } = await setup();
    await fixture.agentRunRepo.create(buildAgentRun({
      id: 'agent-run-cancelled', processInstanceId: 'run-graded', stepId: STEP.stepId, status: 'escalated', envelope: null, startedAt: '2026-09-22T11:00:00.000Z',
    }));
    for (const tool of ['list_workspace_files', 'read_workspace_file'] as const) {
      await expect(executeEvaluationTool(tool, { agentRunId: 'agent-run-cancelled', path: 'data/ae.csv' }, scope, context))
        .rejects.toThrow("Agent Run 'agent-run-cancelled' gave no result");
    }
  });

  it('reads a production run\'s input and result', async () => {
    const { scope, context } = await setup();
    const result = await executeEvaluationTool('get_agent_run', { agentRunId: GRADED_RUN }, scope, context);
    expect(result).toMatchObject({ agentRunId: GRADED_RUN, result: { findings: [{ term: 'Sepsis', grade: 5 }] } });
  });

  it('previews a draft check through the preview handler', async () => {
    const { scope, context } = await setup();
    const result = await executeEvaluationTool('preview_evaluator', {
      check: { kind: 'schema', schema: { required: ['findings'] } },
      agentRunIds: [GRADED_RUN],
    }, scope, context);
    expect(result).toEqual({ cases: [], results: [{ agentRunId: GRADED_RUN, passed: true, value: 1, label: 'pass', confidence: null, agreement: null, comment: null, error: null }] });
  });

  it('offers no preview of a judge, so the assistant spends no model call on two outputs', () => {
    const preview = EVALUATION_ASSISTANT_PLATFORM_TOOLS.preview_evaluator;
    expect(preview.safeParse({ check: { kind: 'llm_judge', rubric: 'Is every AE graded?' } }).success).toBe(false);
    expect(preview.safeParse({ check: { kind: 'schema', schema: { required: ['findings'] } } }).success).toBe(true);
  });

  it('lists the catalog Skills the step is offered with their SKILL.md, and none for a step offered none', async () => {
    const { scope, context } = await setup();
    const skillMd = '---\nname: grade-aes\ndescription: Grade AEs by CTCAE v5\n---\nGrade by CTCAE v5.';
    await createSkill({ namespace: context.definition.namespace, files: [{ path: 'SKILL.md', contents: skillMd }] }, scope);
    const withSkill = {
      ...context.workflowStep,
      agent: { ...context.workflowStep.agent, skills: [{ namespace: context.definition.namespace, id: 'grade-aes' }] },
    };

    const skilled = await executeEvaluationTool('get_step', {}, scope, { ...context, workflowStep: withSkill });
    const plain = await executeEvaluationTool('get_step', {}, scope, context);

    expect(skilled).toMatchObject({
      skills: [{ namespace: context.definition.namespace, id: 'grade-aes', description: 'Grade AEs by CTCAE v5', instructions: skillMd }],
    });
    expect(plain).toMatchObject({ skills: [] });
  });

  it('offers a private Skill shared from another workspace, without the caller needing write there', async () => {
    const fixture = await evaluationFixture();
    const skillRepo = new InMemorySkillRepository();
    const resourceShareRepo = new InMemoryResourceShareRepository();
    const ownerNamespace = 'owner-ws';
    const skillMd = '---\nname: ctcae-grading\ndescription: Grade AEs by CTCAE v5\n---\nGrade by CTCAE v5.';

    const ownerScope = fixture.scope(userCaller('owner-1', [ownerNamespace]), { skillRepo, resourceShareRepo });
    await createSkill({ namespace: ownerNamespace, visibility: 'private', files: [{ path: 'SKILL.md', contents: skillMd }] }, ownerScope);
    await ownerScope.shares.grant({ resourceKind: 'skill', ownerNamespace, resourceId: 'ctcae-grading', targetNamespace: NAMESPACE, grantedBy: 'owner-1' });

    const scope = fixture.scope(undefined, { skillRepo, resourceShareRepo });
    const { definition, step, agent } = await loadEvaluationSubject(scope, STEP, 'read');
    const withSkill = { ...step, agent: { ...step.agent, skills: [{ namespace: ownerNamespace, id: 'ctcae-grading' }] } };

    const result = await executeEvaluationTool('get_step', {}, scope, { step: STEP, definition, workflowStep: withSkill, agent });

    expect(result).toMatchObject({
      skills: [{ namespace: ownerNamespace, id: 'ctcae-grading', description: 'Grade AEs by CTCAE v5', instructions: skillMd }],
    });
  });

  it('refuses the report of an Eval Run of the same step in another namespace', async () => {
    const { scope, context } = await setup();
    await createEvaluator({ ...STEP, name: 'findings-present', rule: 'The result lists findings.', check: { kind: 'schema', schema: { required: ['findings'] } }, origin: 'user' }, scope);
    await createEvalCase({
      ...STEP,
      name: 'Grade 5 sepsis',
      input: { triggerPayload: {}, previousStepOutputs: {} },
      workspaceSeedCommit: null,
      expectation: 'positive',
      expectedOutput: null, comparison: 'exact', agreementInstructions: null, evaluatorIds: null,
      split: 'dev',
      containsProductionData: false,
      origin: 'user',
    }, scope);
    await saveEvalDataset(STEP, scope);
    const { evalRun } = await prepareEvalRun({ ...STEP, trialsPerCase: 1, concurrency: 1, budgetUsd: 1, suiteFromAgent: false }, scope);

    await expect(executeEvaluationTool('get_eval_run_report', { evalRunId: evalRun.id }, scope, {
      ...context, step: { ...STEP, namespace: 'pharma-b' },
    })).rejects.toThrow('is not a run of this step');
  });

  it('prepares a run of the step as the version it reads has it, under the Acceptance Criteria set now', async () => {
    const { fixture, scope, context } = await setup();
    await setAcceptanceCriteria({ ...STEP, criteria: { minPassRate: 0.9 }, origin: 'user' }, scope);
    await createEvaluator({ ...STEP, name: 'findings-present', rule: 'The result lists findings.', check: { kind: 'schema', schema: { required: ['findings'] } }, origin: 'user' }, scope);
    await createEvalCase({
      ...STEP,
      name: 'Grade 5 sepsis',
      input: { triggerPayload: {}, previousStepOutputs: {} },
      workspaceSeedCommit: null,
      expectation: 'positive',
      expectedOutput: null, comparison: 'exact', agreementInstructions: null, evaluatorIds: null,
      split: 'dev',
      containsProductionData: false,
      origin: 'user',
    }, scope);
    await saveEvalDataset(STEP, scope);

    await fixture.processRepo.saveWorkflowDefinition(buildWorkflowDefinition({ ...context.definition, version: 2 }));
    await fixture.processRepo.setDefaultWorkflowVersion(NAMESPACE, WORKFLOW, 2);

    const prepared = await executeEvaluationTool('prepare_eval_run', { trialsPerCase: 2, budgetUsd: 2 }, scope, context) as { prepared: { evalRunId: string } };
    expect(prepared).toMatchObject({
      prepared: { trials: 2, budgetUsd: 2, acceptanceCriteria: { minPassRate: 0.9 } },
    });
    expect((await scope.evaluation.getEvalRun(prepared.prepared.evalRunId))?.definitionVersion).toBe(1);
  });

  it('reads the step\'s qualification and the Acceptance Criteria set now', async () => {
    const { scope, context } = await setup();
    await setAcceptanceCriteria({ ...STEP, criteria: { minPassRate: 0.95, minPassHatK: 0.9 }, origin: 'user' }, scope);

    expect(await executeEvaluationTool('get_qualification', {}, scope, context)).toEqual({
      validation: { status: 'not_verified', evalRunId: null, reason: 'No Eval Run of version 1 has finished yet.', runInProgress: false },
      status: 'not_qualified',
      changedSinceQualified: [],
      evaluatorsChanged: [],
      qualification: null,
      acceptanceCriteria: { version: 1, minPassRate: 0.95, minPassHatK: 0.9 },
    });
  });

  describe('the fix loop', () => {
    let previousAllowLocal: string | undefined;
    beforeEach(() => {
      previousAllowLocal = process.env.ALLOW_LOCAL_AGENTS;
      process.env.ALLOW_LOCAL_AGENTS = 'true';
    });
    afterEach(() => {
      if (previousAllowLocal === undefined) delete process.env.ALLOW_LOCAL_AGENTS;
      else process.env.ALLOW_LOCAL_AGENTS = previousAllowLocal;
    });

    async function scenarioContext() {
      const fixture = await evaluationFixture();
      const scenario = await evalScenario(fixture);
      const { definition, step, agent } = await loadEvaluationSubject(scenario.scope, STEP, 'read');
      return { fixture, scenario, scope: scenario.scope, context: { step: STEP, definition, workflowStep: step, agent } };
    }

    it('reads a run\'s failing trials with their cases, and only of this step\'s runs', async () => {
      const { fixture, scenario, scope, context } = await scenarioContext();
      const evalRunId = await finishEvalRun(fixture, scenario, { trialsPerCase: 1, budgetUsd: 5 },
        (trial) => trial.caseId === scenario.caseIds['Grade 4 neutropenia'] ? { summary: 'none' } : { findings: ['ok'] });

      expect(await executeEvaluationTool('get_failures', { evalRunId }, scope, context)).toMatchObject({
        total: 1,
        failures: [{ caseName: 'Grade 4 neutropenia', split: 'dev', evaluators: [{ name: 'findings-present', outcome: 'failed', counted: true }] }],
      });
      await expect(executeEvaluationTool('get_failures', { evalRunId }, scope, { ...context, step: { ...STEP, stepId: 'extract-aes' } }))
        .rejects.toThrow('is not a run of this step');
    });

    async function preparedRunId(scope: CallerScope, context: Parameters<typeof executeEvaluationTool>[3], budgetUsd: number) {
      const prepared = await executeEvaluationTool('prepare_eval_run', { trialsPerCase: 1, budgetUsd }, scope, context) as { prepared: { evalRunId: string } };
      return prepared.prepared.evalRunId;
    }

    it('refuses to start a run without an unattended grant', async () => {
      const { scope, context } = await scenarioContext();
      const evalRunId = await preparedRunId(scope, context, 1);
      await expect(executeEvaluationTool('start_eval_run', { evalRunId }, scope, context)).rejects.toThrow('a person must confirm that budget');
    });

    it('starts a prepared run whose budget fits the grant, spends it down, and refuses the one that no longer fits', async () => {
      const { fixture, scope, context } = await scenarioContext();
      const grant: UnattendedGrant = { remainingUsd: 3, started: [] };
      const first = await preparedRunId(scope, context, 2);
      const second = await preparedRunId(scope, context, 2);

      expect(await executeEvaluationTool('start_eval_run', { evalRunId: first }, scope, { ...context, unattended: grant }))
        .toMatchObject({ started: { evalRunId: first, status: 'running', budgetUsd: 2 }, unattendedBudgetLeftUsd: 1 });
      expect((await fixture.evaluationRepo.getEvalRun(first))?.status).toBe('running');
      expect(grant).toEqual({ remainingUsd: 1, started: [{ evalRunId: first, budgetUsd: 2 }] });

      await expect(executeEvaluationTool('start_eval_run', { evalRunId: second }, scope, { ...context, unattended: grant }))
        .rejects.toThrow('only $1.00 is left of the unattended budget');
      expect((await fixture.evaluationRepo.getEvalRun(second))?.status).toBe('prepared');
      expect(grant.started).toHaveLength(1);
    });

    it('does not start a run of another step under the grant', async () => {
      const { scope, context } = await scenarioContext();
      const evalRunId = await preparedRunId(scope, context, 1);
      await expect(executeEvaluationTool('start_eval_run', { evalRunId }, scope, {
        ...context, step: { ...STEP, stepId: 'extract-aes' }, unattended: { remainingUsd: 10, started: [] },
      })).rejects.toThrow('is not a run of this step');
    });

    it('does not start a run for a caller without the run verb', async () => {
      const { fixture, scope, context } = await scenarioContext();
      const evalRunId = await preparedRunId(scope, context, 1);
      await fixture.processRepo.setWorkflowAccess(STEP.namespace, STEP.workflowName, { run: ['someone-else'], edit: ['author-1'] });
      const viewer = fixture.scope(userCaller('author-1', [STEP.namespace]));
      await expect(executeEvaluationTool('start_eval_run', { evalRunId }, viewer, { ...context, unattended: { remainingUsd: 10, started: [] } }))
        .rejects.toThrow();
    });
  });

  describe('for an Agent evaluated on its own (ADR-0029)', () => {
    const AGENT = { kind: 'agent', namespace: NAMESPACE, agentId: 'ae-grader' } as const;

    async function agentSetup() {
      const fixture = await evaluationFixture();
      const grader = (await fixture.agentDefinitionRepo.getById('ae-grader'))!;
      await fixture.agentDefinitionRepo.upsert('ae-grader', { ...grader, runtimeId: 'claude-code-agent' });
      // v2 gives the step another agent: its runs are not the AE grader's.
      await fixture.processRepo.saveWorkflowDefinition(buildWorkflowDefinition({
        name: WORKFLOW,
        namespace: NAMESPACE,
        version: 2,
        steps: [
          { id: 'grade-aes', name: 'Grade AEs', type: 'creation', executor: 'agent', agentId: 'other-grader', agent: {} },
          { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
        ],
        transitions: [{ from: 'grade-aes', to: 'done' }],
      }));
      await fixture.instanceRepo.create(buildProcessInstance({ id: 'run-v2', namespace: NAMESPACE, definitionName: WORKFLOW, definitionVersion: '2' }));
      await fixture.agentRunRepo.create(buildAgentRun({ id: 'agent-run-v2', processInstanceId: 'run-v2', stepId: 'grade-aes', startedAt: '2026-09-22T11:00:00.000Z' }));
      const scope = fixture.scope();
      const { definition, step, agent } = await loadEvaluationSubject(scope, AGENT, 'read');
      return { scope, context: { step: AGENT, definition, workflowStep: step, agent } };
    }

    it('reads the Agent itself, with the MCP servers and Skills it runs with', async () => {
      const { scope, context } = await agentSetup();
      expect(await executeEvaluationTool('get_agent', {}, scope, context)).toMatchObject({
        agent: { name: 'AE grader', runtimeId: 'claude-code-agent', image: 'mediforce-golden-image', systemPrompt: 'You grade adverse events.', inputDescription: 'Extracted AEs' },
        mcpServers: [expect.objectContaining({ name: 'edc' }), expect.objectContaining({ name: 'email' })],
        skills: [],
      });
    });

    it('lists the param values a reviewer sent an Agent\'s run back with', async () => {
      const { scope, context } = await agentSetup();
      await recordScore({
        subject: { type: 'agent_run', id: GRADED_RUN }, name: 'human_verdict', value: 0.5, label: 'revise', comment: null,
        source: 'human', createdBy: 'reviewer-1', metadata: { paramValues: { Reason: 'Grade the sepsis event' } }, namespace: NAMESPACE, processInstanceId: null,
        stepId: 'grade-aes', evaluatorId: null, supersedes: null, basis: 'test',
      }, scope);
      const { runs } = await executeEvaluationTool('list_agent_production_runs', {}, scope, context) as { runs: { agentRunId: string; reviewVerdict: unknown }[] };
      expect(runs.find((run) => run.agentRunId === GRADED_RUN)?.reviewVerdict).toEqual({ verdict: 'revise', comment: null, paramValues: { Reason: 'Grade the sepsis event' } });
    });

    it('lists the production runs of the Steps that ran with the Agent, with what each Step adds to it', async () => {
      const { scope, context } = await agentSetup();
      expect(await executeEvaluationTool('list_agent_production_runs', {}, scope, context)).toEqual({
        steps: [{ workflowName: WORKFLOW, stepId: 'grade-aes', stepName: 'Grade AEs', versions: [1], stepAgentConfig: { prompt: 'Grade each AE.' } }],
        runs: [UNGRADED_RUN, GRADED_RUN].map((agentRunId) => expect.objectContaining({
          agentRunId, workflowName: WORKFLOW, stepId: 'grade-aes', triggerPayload: { studyId: 'CDISCPILOT01' }, changedFromAgent: ['step prompt'], outputSchemaDiffers: false,
        })),
      });
    });

    it('reads one of those runs, and refuses a run of a version that gave the Step another agent', async () => {
      const { scope, context } = await agentSetup();
      expect(await executeEvaluationTool('get_agent_run', { agentRunId: GRADED_RUN }, scope, context)).toMatchObject({
        agentRunId: GRADED_RUN, triggerPayload: { studyId: 'CDISCPILOT01' }, result: { findings: [{ term: 'Sepsis', grade: 5 }] },
      });
      await expect(executeEvaluationTool('get_trajectory', { agentRunId: 'agent-run-v2' }, scope, context))
        .rejects.toThrow('neither an eval trial of this agent nor a production run of a step that uses it');
    });

    it('does not show the output of a run under another output schema', async () => {
      const fixture = await evaluationFixture();
      const grader = (await fixture.agentDefinitionRepo.getById('ae-grader'))!;
      await fixture.agentDefinitionRepo.upsert('ae-grader', { ...grader, runtimeId: 'claude-code-agent' });
      await addAgentWorkflowRun(fixture, { workflowName: 'other-schema', step: { agent: { outputSchema: { type: 'object', required: ['grades'] } } }, agentRunId: 'run-other', result: { grades: [] }, at: '2026-10-03T10:00:00.000Z' });
      const scope = fixture.scope();
      const { definition, step, agent } = await loadEvaluationSubject(scope, AGENT, 'read');
      const context = { step: AGENT, definition, workflowStep: step, agent };
      await recordScore({
        subject: { type: 'agent_run', id: 'run-other' }, name: 'human_verdict', value: 0.5, label: 'revise', comment: 'Use grades.',
        source: 'human', createdBy: 'reviewer-1', metadata: { paramValues: { grades: [1] } }, namespace: NAMESPACE, processInstanceId: null,
        stepId: 'grade-aes', evaluatorId: null, supersedes: null, basis: 'test',
      }, scope);
      const listed = await executeEvaluationTool('list_agent_production_runs', {}, scope, context) as { runs: { agentRunId: string; result: unknown; outputSchemaDiffers: boolean }[] };
      expect(listed.runs.find((run) => run.agentRunId === 'run-other')).toMatchObject({ result: null, reviewVerdict: null, outputSchemaDiffers: true });
      expect(await executeEvaluationTool('get_agent_run', { agentRunId: 'run-other' }, scope, context)).toMatchObject({
        result: null, confidence: null, reasoningSummary: null, changedFromAgent: ['output schema'], outputSchemaDiffers: true, caseInput: { previousStepOutputs: {} },
      });
      const agentTrajectoryRepo = new InMemoryAgentTrajectoryRepository(fixture.agentRunRepo);
      await agentTrajectoryRepo.append('run-other', [{ seq: 0, ts: '2026-10-03T10:00:00.000Z', type: 'result', content: { grades: [] } }]);
      expect(await executeEvaluationTool('get_trajectory', { agentRunId: 'run-other' }, fixture.scope(undefined, { agentTrajectoryRepo }), context)).toMatchObject({ entries: [], total: 0 });
    });

    it('previews a check on the Agent\'s Eval Cases, and refuses naming a production run', async () => {
      const { scope, context } = await agentSetup();
      const check = { kind: 'schema', schema: { required: ['findings'] } };
      expect(await executeEvaluationTool('preview_evaluator', { check }, scope, context)).toEqual({ cases: [], results: [] });
      await expect(executeEvaluationTool('preview_evaluator', { check, agentRunIds: [GRADED_RUN] }, scope, context)).rejects.toThrow('not on production runs');
    });

    it('is refused for a Step, which reads itself and its own runs', async () => {
      const { scope, context } = await setup();
      await expect(executeEvaluationTool('get_agent', {}, scope, context)).rejects.toThrow('read it with get_step');
      await expect(executeEvaluationTool('list_agent_production_runs', {}, scope, context)).rejects.toThrow('a step lists its runs');
    });
  });
});
