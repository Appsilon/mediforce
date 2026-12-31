'use client';

import * as React from 'react';
import { skipToken, useQuery } from '@tanstack/react-query';
import { Workflow } from 'lucide-react';
import type { WorkflowStep } from '@mediforce/platform-core';
import { mediforce } from '@/lib/mediforce';
import { queryKeys } from '@/lib/query-keys';
import { useWorkflowVersion, useWorkflowVersions } from '@/hooks/use-workflow-versions';
import { useWorkflowMonitoringStats } from '@/hooks/use-workflow-monitoring-stats';
import { useWorkflowMonitoringTimeline } from '@/hooks/use-workflow-monitoring-timeline';
import { useWorkflowMonitoringRuns } from '@/hooks/use-workflow-monitoring-runs';
import { cn } from '@/lib/utils';
import { WorkflowDiagram } from '@/components/workflows/workflow-diagram';
import { RunsTable, type RunSortField } from '@/components/processes/runs-table';
import { WorkflowMonitoringAssistantPanel } from './workflow-monitoring-assistant-panel';
import { WorkflowMonitoringTimeline } from './workflow-monitoring-timeline';
import { AddRunToEvalCase } from './add-run-to-eval-case';

const PERIODS = [
  { label: 'Last 30 days', days: 30, bucketUnit: 'week' },
  { label: 'Last 90 days', days: 90, bucketUnit: 'week' },
  { label: 'All time', days: null, bucketUnit: 'month' },
] as const;

function periodSince(days: number | null): string | undefined {
  if (days === null) return undefined;
  const since = new Date();
  since.setDate(since.getDate() - days);
  return since.toISOString();
}

function formatRate(rate: number | null | undefined): string {
  return rate === null || rate === undefined ? '—' : `${Math.round(rate * 100)}%`;
}

function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '—';
  const minutes = ms / 60_000;
  if (minutes < 1) return `${Math.round(ms / 1000)}s`;
  if (minutes < 60) return `${minutes.toFixed(1)}m`;
  return `${(minutes / 60).toFixed(1)}h`;
}

const selectClass = 'h-8 rounded-md border bg-background px-2 text-sm text-foreground';

/** The metric label and gate subtitle a step's card shows, following the
 *  design doc's own wording exactly — not ours. An agent step needing a
 *  human's go-ahead every time (L1–L3) is "accepted on the first draft",
 *  judged in its own review; L4 runs unattended and only escalates when
 *  unsure, so it's "done without a person". A step with no autonomy level
 *  (human/script/action) never produced a verdict, so it gets no gate text —
 *  the design has no card for that case. */
function stepKindLabels(step: WorkflowStep): { metricLabel: string; gate?: string } {
  if (step.autonomyLevel === 'L4') {
    return { metricLabel: 'done without a person', gate: 'No review step, people answer escalations' };
  }
  if (step.autonomyLevel !== undefined) {
    const reviewer = step.allowedRoles?.[0];
    return { metricLabel: 'accepted on the first draft', gate: reviewer === undefined ? 'Judged in review' : `Judged in ${reviewer} review` };
  }
  return { metricLabel: 'accepted first time' };
}

function needsHumanAttention(step: WorkflowStep): boolean {
  if (step.autonomyLevel !== undefined) return true;
  return step.executor === 'human' && step.type === 'review';
}

/** The Monitoring tab: header (version + period + a not-yet-wired export
 *  button), a step picker, that step's run count / acceptance rate / mean
 *  duration, and a read-only assistant scoped to the selected step. */
export function WorkflowMonitoringTab({ handle, workflowName, mayEdit }: { handle: string; workflowName: string; mayEdit: boolean }) {
  const { versions, defaultVersion, latestVersion } = useWorkflowVersions(workflowName, handle);
  const [version, setVersion] = React.useState<number | 'all'>('all');
  const [periodIndex, setPeriodIndex] = React.useState(0);
  const [selectedStepId, setSelectedStepId] = React.useState<string | null>(null);
  const [diagramOpen, setDiagramOpen] = React.useState(false);

  const stepListVersion = defaultVersion ?? latestVersion ?? null;
  const { definition } = useWorkflowVersion(workflowName, handle, stepListVersion);
  // periodSince() reads the current time — computing it on every render would
  // change the query key each time, since always differing by a few ms, and loop forever.
  const since = React.useMemo(() => periodSince(PERIODS[periodIndex].days), [periodIndex]);
  const resolvedVersion = version === 'all' ? undefined : version;

  const { steps: stats, loading } = useWorkflowMonitoringStats({
    namespace: handle,
    workflowName,
    version: resolvedVersion,
    since,
  });

  const statsByStep = React.useMemo(() => new Map(stats.map((stat) => [stat.stepId, stat])), [stats]);
  const steps = (definition?.steps ?? []).filter(needsHumanAttention);
  // Only the steps a human acts on get a bar in the diagram too — same filter, same list.
  const stepAcceptance = React.useMemo(() => {
    const reviewStepIds = new Set(steps.map((step) => step.id));
    return new Map(
      stats.filter((stat) => reviewStepIds.has(stat.stepId)).map((stat) => [stat.stepId, { rate: stat.acceptanceRate, runs: stat.runCount }]),
    );
  }, [stats, steps]);
  const selectedStep = steps.find((step) => step.id === selectedStepId) ?? steps[0];
  const selectedStats = selectedStep === undefined ? undefined : statsByStep.get(selectedStep.id);
  const selectedStepLabels = React.useMemo(
    () => (selectedStep === undefined ? { metricLabel: 'accepted first time' } : stepKindLabels(selectedStep)),
    [selectedStep],
  );
  // Every step in `steps` already passed needsHumanAttention — an agent step
  // gated by autonomyLevel, or a human review step with verdicts of its own —
  // so each one does produce a verdict and has a real acceptanceRate to show.
  const tracksAcceptance = selectedStep !== undefined;

  // shortcut: runCount * (1 - rate) mixes a per-run count with a per-decision
  // rate (a run looping revise→revise→approve is 1 run but 3 decisions), so
  // this overstates revisions on any step with multi-iteration runs — the
  // error grows with iteration count, it's not just rounding noise. Exact
  // per-run counts need `decisions` exposed through the contract (see
  // getStepMonitoringStats's own shortcut note) and a per-run, not per-decision, aggregate.
  const revisedCount = selectedStepLabels.metricLabel === 'accepted on the first draft' && selectedStats?.acceptanceRate != null
    ? Math.round(selectedStats.runCount * (1 - selectedStats.acceptanceRate))
    : undefined;

  const { buckets: timeline, loading: timelineLoading } = useWorkflowMonitoringTimeline({
    namespace: handle,
    workflowName,
    stepId: selectedStep?.id ?? '',
    version: resolvedVersion,
    since,
    bucketUnit: PERIODS[periodIndex].bucketUnit,
  });
  const { runs: monitoringRuns, loading: monitoringRunsLoading } = useWorkflowMonitoringRuns({
    namespace: handle,
    workflowName,
    stepId: selectedStep?.id ?? '',
    version: resolvedVersion,
    since,
  });
  const agentRunIdByInstance = React.useMemo(
    () => new Map(monitoringRuns.map((row) => [row.instance.id, row.agentRunId])),
    [monitoringRuns],
  );
  const stepSubject = selectedStep === undefined ? null : { kind: 'step' as const, namespace: handle, workflowName, stepId: selectedStep.id };
  const { data: stepEvalCases } = useQuery({
    queryKey: stepSubject === null ? ['eval-cases', 'none'] : queryKeys.evaluation.section(stepSubject, 'cases'),
    queryFn: stepSubject === null ? skipToken : () => mediforce.evaluation.listCases(stepSubject),
  });
  // A run already turned into a case: re-clicking "Add to Eval Cases" after a
  // step switch resets the button's local state, and would otherwise create a duplicate.
  const casedAgentRunIds = React.useMemo(
    () => new Set((stepEvalCases?.cases ?? []).filter((evalCase) => evalCase.archived === false).map((evalCase) => evalCase.sourceAgentRunId)),
    [stepEvalCases],
  );
  const [runsSortField, setRunsSortField] = React.useState<RunSortField>('started');
  const [runsSortDirection, setRunsSortDirection] = React.useState<'asc' | 'desc'>('desc');
  const sortedRunInstances = React.useMemo(() => {
    const instances = monitoringRuns.map((row) => row.instance);
    const factor = runsSortDirection === 'asc' ? 1 : -1;
    return [...instances].sort((a, b) => {
      if (runsSortField === 'cost') {
        return ((a.totalCostUsd ?? -1) - (b.totalCostUsd ?? -1)) * factor;
      }
      return (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * factor;
    });
  }, [monitoringRuns, runsSortField, runsSortDirection]);
  // Version-start markers only mean something when every version is pooled into one series.
  const versionMarkers = version === 'all'
    ? versions.filter((v): v is typeof v & { createdAt: string } => v.createdAt !== undefined).map((v) => ({ version: v.version, createdAt: v.createdAt }))
    : undefined;
  // Real trend from the fetched timeline (not fabricated): first vs. last
  // bucket that actually has a rate. Design shows "76% under v4, up from 43%
  // under v2" — same idea, phrased against the window shown instead of named
  // versions, since a window can span zero or several of them.
  const acceptanceTrend = React.useMemo(() => {
    const rated = timeline.filter((b) => b.acceptanceRate !== null);
    if (rated.length < 2) return undefined;
    const firstPct = Math.round((rated[0].acceptanceRate as number) * 100);
    const lastPct = Math.round((rated[rated.length - 1].acceptanceRate as number) * 100);
    if (firstPct === lastPct) return `${lastPct}% all window, no change`;
    const dir = lastPct > firstPct ? 'up' : 'down';
    return `${lastPct}% now, ${dir} from ${firstPct}% at the start of this window`;
  }, [timeline]);

  return (
    <div className="flex flex-col gap-5" data-tour="workflow-monitoring">
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          Version
          <select value={version} onChange={(event) => setVersion(event.target.value === 'all' ? 'all' : Number(event.target.value))} className={selectClass}>
            <option value="all">All versions</option>
            {versions.map((v) => (
              <option key={v.version} value={v.version}>{`v${v.version}${v.version === defaultVersion ? ' (default)' : ''}`}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          Period
          <select value={periodIndex} onChange={(event) => setPeriodIndex(Number(event.target.value))} className={selectClass}>
            {PERIODS.map((period, index) => <option key={period.label} value={index}>{period.label}</option>)}
          </select>
        </label>
      </div>

      {definition !== null && (
        <section className="rounded-lg border">
          <button
            type="button"
            onClick={() => setDiagramOpen((current) => !current)}
            aria-expanded={diagramOpen}
            className="flex w-full items-center gap-2 p-3 text-left text-sm font-medium"
          >
            <Workflow className="h-4 w-4 text-muted-foreground" />
            {diagramOpen ? 'Hide workflow diagram' : 'View workflow diagram'}
            <span className="text-xs font-normal text-muted-foreground">acceptance per step, with where it sits in the flow</span>
          </button>
          {diagramOpen && (
            <div aria-label="Workflow diagram with historical acceptance per step" className="h-72 border-t">
              <WorkflowDiagram
                definition={definition}
                className="w-full"
                style={{ height: '100%' }}
                selectedStepId={selectedStep?.id ?? null}
                stepAcceptance={stepAcceptance}
                onNodeClick={(stepId) => setSelectedStepId(stepId)}
              />
            </div>
          )}
        </section>
      )}

      <section aria-label="Agent steps in this workflow" className="flex flex-col gap-2">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
          {steps.map((step) => {
            const stat = statsByStep.get(step.id);
            const isSelected = selectedStep?.id === step.id;
            const { metricLabel, gate } = stepKindLabels(step);
            return (
              <button
                key={step.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setSelectedStepId(step.id)}
                className={cn(
                  'flex flex-col gap-1.5 rounded-lg border p-3 text-left text-sm transition-colors',
                  isSelected ? 'border-primary bg-primary/5' : 'hover:border-foreground/30',
                )}
              >
                <span className="font-semibold">{step.name}</span>
                {gate !== undefined && <span className="text-xs text-muted-foreground">{gate}</span>}
                <span className="flex items-baseline gap-1.5">
                  <span className="text-xl font-semibold">{formatRate(stat?.acceptanceRate)}</span>
                  <span className="text-xs text-muted-foreground">{metricLabel}</span>
                </span>
                <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  {stat?.runCount ?? 0} runs
                  {isSelected && <span className="font-medium text-primary">↓ Shown below</span>}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {selectedStep !== undefined && (
        <div className="flex flex-wrap items-start gap-4">
          <div className="min-w-[320px] flex-1 rounded-lg border p-4">
            <h3 className="text-base font-semibold">{selectedStep.name}</h3>
            <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3">
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground">Runs decided</div>
                <div className="text-2xl font-semibold">{loading ? '…' : selectedStats?.decisions ?? 0}</div>
              </div>
              {tracksAcceptance && (
                <div className="rounded-md border p-3">
                  <div className="text-xs text-muted-foreground">{selectedStepLabels.metricLabel}</div>
                  <div className="text-2xl font-semibold">{loading ? '…' : formatRate(selectedStats?.acceptanceRate)}</div>
                  {acceptanceTrend !== undefined && <div className="mt-0.5 text-xs text-muted-foreground">{acceptanceTrend}</div>}
                </div>
              )}
              {revisedCount !== undefined && (
                <div className="rounded-md border p-3">
                  <div className="text-xs text-muted-foreground">Sent back for revision</div>
                  <div className="text-2xl font-semibold">{loading ? '…' : revisedCount}</div>
                </div>
              )}
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground">Mean duration</div>
                <div className="text-2xl font-semibold">{loading ? '…' : formatDuration(selectedStats?.meanDurationMs)}</div>
              </div>
            </div>
            <div className="mt-4">
              <WorkflowMonitoringTimeline buckets={timeline} bucketUnit={PERIODS[periodIndex].bucketUnit} versions={versionMarkers} loading={timelineLoading} metricLabel={selectedStepLabels.metricLabel} trackAcceptance={tracksAcceptance} />
            </div>
          </div>
          <WorkflowMonitoringAssistantPanel
            key={selectedStep.id}
            namespace={handle}
            workflowName={workflowName}
            stepId={selectedStep.id}
            stepName={selectedStep.name}
            version={resolvedVersion}
            since={since}
          />
        </div>
      )}

      {selectedStep !== undefined && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-muted-foreground">Runs behind these numbers</h3>
          <RunsTable
            runs={sortedRunInstances}
            loading={monitoringRunsLoading}
            emptyMessage="No runs in this window."
            sortField={runsSortField}
            sortDirection={runsSortDirection}
            onSort={(field, direction) => {
              setRunsSortField(field);
              setRunsSortDirection(direction);
            }}
            rowAction={mayEdit === false ? undefined : (run) => {
              const agentRunId = agentRunIdByInstance.get(run.id);
              if (agentRunId == null || selectedStep === undefined || selectedStep.autonomyLevel === 'L4') return null;
              return (
                <AddRunToEvalCase
                  key={agentRunId}
                  namespace={handle}
                  workflowName={workflowName}
                  stepId={selectedStep.id}
                  agentRunId={agentRunId}
                  version={resolvedVersion}
                  alreadyAdded={casedAgentRunIds.has(agentRunId)}
                />
              );
            }}
          />
        </section>
      )}
    </div>
  );
}
