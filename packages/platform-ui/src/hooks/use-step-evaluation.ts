'use client';

import { useMemo } from 'react';
import { keepPreviousData, skipToken, useInfiniteQuery, useMutation, useQueries, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { EvaluationSubject } from '@mediforce/platform-core';
import { mediforce } from '@/lib/mediforce';
import { queryKeys } from '@/lib/query-keys';
import { stopRetryOn4xx } from '@/lib/retry';

type Section =
  | 'agent-production-runs'
  | 'brief'
  | 'evaluators'
  | 'evaluators-with-archived'
  | 'cases'
  | 'datasets'
  | 'runs'
  | 'agent-runs'
  | 'criteria'
  | 'mcp-policy'
  | 'drift'
  | 'comparisons'
  | `qualification:${number | 'runnable'}`
  | `estimate:${number}:${number}:${boolean}:${string}`
  | `comparison:${string}`;

const STEP_AGENT_RUNS_PAGE = 20;

function sectionKey(step: EvaluationSubject, section: Section) {
  return queryKeys.evaluation.section(step, section);
}

/** What one Agent Run's step was given and what it returned; fetched only while `agentRunId` is set. */
export function useAgentRunIo(agentRunId: string | null, subject?: EvaluationSubject) {
  const agent = subject?.kind === 'agent' ? { namespace: subject.namespace, agentId: subject.agentId } : {};
  return useQuery({
    queryKey: [...queryKeys.agentRunIo(agentRunId ?? ''), agent] as const,
    queryFn: () => mediforce.evaluation.getAgentRunIo({ agentRunId: agentRunId!, ...agent }),
    enabled: agentRunId !== null,
    staleTime: Number.POSITIVE_INFINITY,
    retry: stopRetryOn4xx,
  });
}

/** The Step's live Evaluators with whether each counts. */
export function useStepEvaluators(step: EvaluationSubject) {
  return useQuery({
    queryKey: sectionKey(step, 'evaluators'),
    queryFn: () => mediforce.evaluation.listEvaluators(step),
    retry: stopRetryOn4xx,
  });
}

/**
 * Every Evaluator the Step ever had, archived ones too, with all their
 * versions — what an Eval Run froze may since have been archived.
 */
export function useStepEvaluatorHistory(step: EvaluationSubject) {
  return useQuery({
    queryKey: sectionKey(step, 'evaluators-with-archived'),
    queryFn: () => mediforce.evaluation.listEvaluators({ ...step, includeArchived: 'true' }),
    retry: stopRetryOn4xx,
  });
}

/** The Agent's eval policy: the step env its trials run with. */
export function useAgentEvalPolicy(step: EvaluationSubject) {
  return useQuery({ queryKey: sectionKey(step, 'mcp-policy'), queryFn: () => mediforce.evaluation.getMcpPolicy(step), retry: stopRetryOn4xx });
}

/** The Step's saved Dataset versions, newest first. */
export function useStepDatasets(step: EvaluationSubject) {
  return useQuery({ queryKey: sectionKey(step, 'datasets'), queryFn: () => mediforce.evaluation.listDatasets(step), retry: stopRetryOn4xx });
}

/**
 * The Step's qualification badge (ADR-0023 D11) — for its runnable version, or
 * for `definitionVersion`, what a run of that version ran. Nothing is fetched
 * while `step` is null.
 */
export function useStepQualification(step: EvaluationSubject | null, definitionVersion?: number) {
  return useQuery({
    queryKey: step === null ? ['qualification', 'none'] : sectionKey(step, `qualification:${definitionVersion ?? 'runnable'}`),
    queryFn: step === null
      ? skipToken
      : () => mediforce.evaluation.getQualification({ ...step, ...(definitionVersion === undefined ? {} : { definitionVersion }) }),
    retry: stopRetryOn4xx,
    // The validation is read from the newest finished Eval Run; poll until a running one ends.
    refetchInterval: (query) => (query.state.data?.validation.runInProgress === true ? 5000 : false),
  });
}

/**
 * Each listed Agent's validation status, by agent id — one request per
 * namespace instead of one per agent.
 */
export function useAgentValidationStatuses(agents: Array<{ namespace: string; agentId: string }>) {
  const namespaces = [...new Set(agents.map((agent) => agent.namespace))];
  return useQueries({
    queries: namespaces.map((namespace) => ({
      queryKey: queryKeys.agentValidations(namespace),
      queryFn: () => mediforce.evaluation.listAgentValidations({ namespace }),
      retry: stopRetryOn4xx,
    })),
    combine: (results) => new Map(results.flatMap((result) => Object.entries(result.data?.statuses ?? {}))),
  });
}

/**
 * Whether each version of the workflow is verified, one agent step at a time —
 * polled while an Eval Run of any step is running.
 */
export function useWorkflowValidation(namespace: string, workflowName: string) {
  return useQuery({
    queryKey: queryKeys.workflowValidation(namespace, workflowName),
    queryFn: () => mediforce.evaluation.getWorkflowValidation({ namespace, workflowName }),
    retry: stopRetryOn4xx,
    refetchInterval: (query) => (
      query.state.data?.versions.some((version) => version.steps.some((step) => step.validation.runInProgress)) === true ? 5000 : false
    ),
  });
}

/**
 * What an Eval Run of `definitionVersion` would cost at `trialsPerCase` — off
 * while the trial count is not valid; the last estimate stays shown while the
 * next one loads.
 */
export function useEvalRunEstimate(
  step: EvaluationSubject,
  definitionVersion: number | null,
  trialsPerCase: number | null,
  suiteFromAgent = false,
  suiteFromAgentPreviousStepOutputs?: Record<string, unknown>,
) {
  return useQuery({
    queryKey: sectionKey(step, `estimate:${definitionVersion ?? 0}:${trialsPerCase ?? 0}:${suiteFromAgent}:${JSON.stringify(suiteFromAgentPreviousStepOutputs ?? null)}`),
    queryFn: () => mediforce.evaluation.estimateRun({
      ...step,
      ...(definitionVersion === null ? {} : { definitionVersion }),
      trialsPerCase: trialsPerCase!,
      ...(suiteFromAgent ? { suiteFromAgent: true } : {}),
      ...(suiteFromAgentPreviousStepOutputs !== undefined ? { suiteFromAgentPreviousStepOutputs } : {}),
    }),
    enabled: trialsPerCase !== null,
    placeholderData: keepPreviousData,
    retry: stopRetryOn4xx,
  });
}

/**
 * Every read the Evaluation tab shows for one agent Step (ADR-0023), its
 * validation in `definitionVersion` — or for an Agent on its own (ADR-0029),
 * which reads the runs of the Steps that use it, has no drift, and no version to pick.
 */
export function useStepEvaluation(step: EvaluationSubject, definitionVersion: number | null) {
  const options = { retry: stopRetryOn4xx } as const;
  const production = step.kind === 'step';
  return {
    brief: useQuery({ queryKey: sectionKey(step, 'brief'), queryFn: () => mediforce.evaluation.getBrief(step), ...options }),
    evaluators: useStepEvaluators(step),
    cases: useQuery({ queryKey: sectionKey(step, 'cases'), queryFn: () => mediforce.evaluation.listCases(step), ...options }),
    datasets: useStepDatasets(step),
    runs: useQuery({ queryKey: sectionKey(step, 'runs'), queryFn: () => mediforce.evaluation.listRuns(step), ...options }),
    criteria: useQuery({ queryKey: sectionKey(step, 'criteria'), queryFn: () => mediforce.evaluation.getAcceptanceCriteria(step), ...options }),
    qualification: useStepQualification(step, definitionVersion ?? undefined),
    drift: useQuery({
      queryKey: sectionKey(step, 'drift'),
      queryFn: () => mediforce.evaluation.getDrift(stepOnly(step)),
      enabled: production,
      ...options,
    }),
    agentRuns: useInfiniteQuery({
      queryKey: sectionKey(step, 'agent-runs'),
      queryFn: ({ pageParam }) => mediforce.evaluation.listStepAgentRuns({ ...stepOnly(step), limit: STEP_AGENT_RUNS_PAGE, cursor: pageParam }),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (page) => page.nextCursor,
      enabled: production,
      ...options,
    }),
    agentProductionRuns: useInfiniteQuery({
      queryKey: sectionKey(step, 'agent-production-runs'),
      queryFn: ({ pageParam }) => mediforce.evaluation.listAgentProductionRuns({ ...agentOnly(step), limit: STEP_AGENT_RUNS_PAGE, cursor: pageParam }),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (page) => page.nextCursor,
      enabled: production === false,
      ...options,
    }),
  };
}

/**
 * A write on the Step's Evaluation. Every one refreshes the whole Step: an
 * accepted proposal, a saved Dataset or a prepared run each changes what
 * more than one section shows.
 */
export function useStepEvaluationMutation<TInput, TOutput>(
  step: EvaluationSubject,
  write: (input: TInput) => Promise<TOutput>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSuccess: () => invalidateSubject(queryClient, step),
  });
}

/** Refreshes every section of the subject's Evaluation, and a Step's workflow validation. */
export function invalidateSubject(queryClient: QueryClient, step: EvaluationSubject) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.evaluation.subject(step) }),
    step.kind === 'step'
      ? queryClient.invalidateQueries({ queryKey: queryKeys.workflowValidation(step.namespace, step.workflowName) })
      : queryClient.invalidateQueries({ queryKey: queryKeys.agentVersions(step.agentId) }),
  ]);
}

/** The Agent whose Steps' runs a read is about; a Step never runs one (`enabled` keeps it off). */
function agentOnly(step: EvaluationSubject): { namespace: string; agentId: string } {
  if (step.kind === 'step') throw new Error(`Step '${step.stepId}' reads its own production runs`);
  return { namespace: step.namespace, agentId: step.agentId };
}

/** The Step a production-only read is about; an Agent's never runs one (`enabled` keeps it off). */
function stepOnly(step: EvaluationSubject): Extract<EvaluationSubject, { kind: 'step' }> {
  if (step.kind === 'agent') throw new Error(`Agent '${step.agentId}' has no production runs`);
  return step;
}

/** A write that changes one Eval Run's report: refreshes the run, and the Step's sections its validation shows in. */
export function useEvalRunMutation<TInput, TOutput>(
  step: EvaluationSubject,
  evalRunId: string,
  write: (input: TInput) => Promise<TOutput>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.evalRun(evalRunId) }),
      invalidateSubject(queryClient, step),
    ]),
  });
}

/** A running Eval Run, or a cancelled one whose trials are still running or being scored. */
function isEvalRunActive({ evalRun, trials }: { evalRun: { status: string }; trials: readonly { status: string }[] }): boolean {
  return evalRun.status === 'running'
    || trials.some((trial) => trial.status === 'running' || trial.status === 'scoring');
}

/** One Eval Run, polled while it has trials in flight. */
export function useEvalRun(evalRunId: string | null) {
  return useQuery({
    queryKey: queryKeys.evalRun(evalRunId ?? '__none__'),
    queryFn: () => mediforce.evaluation.getRun({ evalRunId: evalRunId! }),
    enabled: evalRunId !== null,
    retry: stopRetryOn4xx,
    refetchInterval: (query) => (query.state.data !== undefined && isEvalRunActive(query.state.data) ? 3000 : false),
  });
}

/**
 * One trial of an Eval Run with everything its Evaluators read and gave,
 * polled until it is scored. Under the run's key, so a review of one of its
 * verdicts refreshes it.
 */
export function useEvalTrial(evalRunId: string, trialId: string) {
  return useQuery({
    queryKey: queryKeys.evalTrial(evalRunId, trialId),
    queryFn: () => mediforce.evaluation.getTrial({ evalRunId, trialId }),
    retry: stopRetryOn4xx,
    refetchInterval: (query) => {
      const status = query.state.data?.trial.status;
      return status === 'pending' || status === 'running' || status === 'scoring' ? 3000 : false;
    },
  });
}

/** The subject's Comparisons, newest first (ADR-0024). */
export function useComparisons(step: EvaluationSubject) {
  return useQuery({ queryKey: sectionKey(step, 'comparisons'), queryFn: () => mediforce.evaluation.listComparisons(step), retry: stopRetryOn4xx });
}

/** Each listed Comparison's full report, in order — the list view's variants/best-call/spend columns. */
export function useComparisonOutputs(step: EvaluationSubject, comparisons: readonly { id: string }[]) {
  return useQueries({
    queries: comparisons.map((comparison) => ({
      queryKey: sectionKey(step, `comparison:${comparison.id}`),
      queryFn: () => mediforce.evaluation.getComparison({ comparisonId: comparison.id }),
      retry: stopRetryOn4xx,
    })),
  });
}

/** Each named Eval Run with its trials and report, in order — a Comparison's per-case drill-down. */
export function useEvalRuns(evalRunIds: readonly string[]) {
  return useQueries({
    queries: evalRunIds.map((evalRunId) => ({
      queryKey: queryKeys.evalRun(evalRunId),
      queryFn: () => mediforce.evaluation.getRun({ evalRunId }),
      retry: stopRetryOn4xx,
    })),
  });
}

/** One Comparison with each run and its report; polled while it is still running. */
export function useComparison(step: EvaluationSubject, comparisonId: string | null) {
  return useQuery({
    queryKey: comparisonId === null ? ['comparison', 'none'] : sectionKey(step, `comparison:${comparisonId}`),
    queryFn: comparisonId === null ? skipToken : () => mediforce.evaluation.getComparison({ comparisonId }),
    enabled: comparisonId !== null,
    retry: stopRetryOn4xx,
    refetchInterval: (query) => (query.state.data?.comparison.status === 'running' ? 5000 : false),
  });
}

/** The Agent definition itself, by id; off while `agentId` is undefined. */
export function useAgentDefinition(agentId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.agentDefinition(agentId ?? ''),
    queryFn: () => mediforce.agents.get({ id: agentId! }),
    enabled: agentId !== undefined,
    retry: stopRetryOn4xx,
  });
}

/** The Agent's versions, newest first, and the one it has now (ADR-0029). */
export function useAgentVersions(agentId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.agentVersions(agentId ?? ''),
    queryFn: () => mediforce.agents.listVersions({ id: agentId ?? '' }),
    enabled: agentId !== undefined,
    retry: stopRetryOn4xx,
  });
}

/** Each Agent's current version (ADR-0029) — so a run pinned to an older one can be flagged, wherever it's shown. */
export function useCurrentAgentVersions(agentIds: readonly string[]): Map<string, number | null> {
  const distinct = [...new Set(agentIds)];
  const results = useQueries({
    queries: distinct.map((agentId) => ({
      queryKey: queryKeys.agentVersions(agentId),
      queryFn: () => mediforce.agents.listVersions({ id: agentId }),
      retry: stopRetryOn4xx,
    })),
  });
  const fingerprint = distinct.map((id, i) => `${id}:${results[i]?.data?.current ?? ''}`).join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => {
    const map = new Map<string, number | null>();
    distinct.forEach((agentId, i) => map.set(agentId, results[i]?.data?.current ?? null));
    return map;
  }, [fingerprint]);
}
