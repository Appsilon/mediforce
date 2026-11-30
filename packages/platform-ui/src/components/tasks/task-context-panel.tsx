'use client';

import * as React from 'react';
import * as Collapsible from '@radix-ui/react-collapsible';
import { ChevronDown } from 'lucide-react';
import type { InstanceStatus } from '@mediforce/platform-core';
import type { GetTaskContextOutput, RunOutputFileEntry } from '@mediforce/platform-api/contract';
import { StepOutputViewer } from '@/components/agents/step-output-viewer';

interface TaskContextPanelProps {
  runId: string;
  /** Picked server-side by `mediforce.tasks.context` — the completed step
   *  that led into this entry of the task's step. */
  previousStepOutput: GetTaskContextOutput['previousStepOutput'];
  /** The Output Files `mediforce.tasks.context` returned for this task. */
  runFiles: RunOutputFileEntry[];
  runStatus: InstanceStatus | undefined;
  loading: boolean;
}

/**
 * Displays the previous step's output in the step's one viewer:
 * `result.json` by default, with every Output File of that step one dropdown
 * pick away.
 *
 * Renders nothing if the previous step produced no output to show.
 */
export function TaskContextPanel({
  runId,
  previousStepOutput,
  runFiles,
  runStatus,
  loading,
}: TaskContextPanelProps) {
  if (loading) {
    return (
      <div className="rounded-lg border p-6">
        <div className="space-y-3">
          <div className="h-4 w-32 rounded bg-muted animate-pulse" />
          <div className="h-24 rounded bg-muted animate-pulse" />
        </div>
      </div>
    );
  }

  if (previousStepOutput === null) {
    return null;
  }

  return (
    <Collapsible.Root defaultOpen={true}>
      <div className="rounded-lg border">
        <Collapsible.Trigger className="w-full flex items-center justify-between px-4 py-3 hover:bg-muted/50 transition-colors">
          <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
            Previous Step Output
            <span className="ml-2 font-normal normal-case text-muted-foreground/70">
              ({previousStepOutput.stepId})
            </span>
          </div>
          <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform duration-200 data-[state=open]:rotate-180" />
        </Collapsible.Trigger>
        <Collapsible.Content>
          <StepOutputViewer
            result={previousStepOutput.output}
            runId={runId}
            stepId={previousStepOutput.stepId}
            runStatus={runStatus}
            runFiles={runFiles}
          />
        </Collapsible.Content>
      </div>
    </Collapsible.Root>
  );
}
