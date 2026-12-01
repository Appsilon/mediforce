'use client';

import * as React from 'react';
import { AlertTriangle, Bot } from 'lucide-react';
import type { EscalationReason, InstanceStatus, StepAgentOutput } from '@mediforce/platform-core';
import type { RunOutputFileEntry } from '@mediforce/platform-api/contract';
import { formatStepName } from '@/lib/format';
import { AgentOutputDisplay } from '@/components/agents/agent-output-display';

interface AgentOutputReviewPanelProps {
  agentOutput: StepAgentOutput;
  stepId: string;
  runId: string;
  runStatus: InstanceStatus | undefined;
  runFiles?: RunOutputFileEntry[];
}

/**
 * Review-mode wrapper around {@link AgentOutputDisplay}. Adds only the
 * "Agent Output for Review" label, step name, and the escalation pill. All
 * metrics, git metadata, and the step's output viewer live inside `AgentOutputDisplay`
 * so the step detail page and the human-review page render the same body.
 */
export function AgentOutputReviewPanel({
  agentOutput,
  stepId,
  runId,
  runStatus,
  runFiles,
}: AgentOutputReviewPanelProps) {
  const confidencePct = agentOutput.confidence !== null
    ? Math.round(agentOutput.confidence * 100)
    : null;

  return (
    <div className="rounded-lg border">
      <div className="px-4 pt-3 pb-2 flex items-center gap-2">
        <Bot className="h-4 w-4 text-purple-500" />
        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
          Agent Output for Review
        </span>
        <span className="text-xs font-medium text-foreground">
          — {formatStepName(stepId)}
        </span>
        {agentOutput.escalationReason !== null && (
          <span
            className="inline-flex items-center gap-1 rounded-full border border-amber-500/50 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
            title={`Agent escalated to human because of ${agentOutput.escalationReason.replace(/_/g, ' ')}. Review the recommendation and approve or request revision.`}
          >
            <AlertTriangle className="h-3 w-3" />
            Escalated: {formatEscalationReason(agentOutput.escalationReason)}
            {agentOutput.escalationReason === 'low_confidence' && confidencePct !== null && ` (${confidencePct}%)`}
          </span>
        )}
      </div>

      <AgentOutputDisplay agentOutput={agentOutput} runId={runId} stepId={stepId} runStatus={runStatus} runFiles={runFiles} />
    </div>
  );
}

function formatEscalationReason(reason: EscalationReason): string {
  switch (reason) {
    case 'low_confidence': return 'low confidence';
    case 'timeout': return 'timeout';
    case 'error': return 'error';
    case 'output_schema': return 'output does not match schema';
    case 'production_evaluator': return 'failed a production Evaluator';
    case 'iterations_limit': return 'iterations limit reached';
  }
}
