'use client';

import * as React from 'react';
import Link from 'next/link';
import { useMutation } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { mediforce } from '@/lib/mediforce';
import { routes } from '@/lib/routes';

/**
 * "Add to Eval Cases" on a Monitoring run (#1782): reuses the same
 * run-to-case path the guided Eval Cases step uses
 * (`mediforce.evaluation.createCaseFromAgentRun`), so a sent-back run becomes
 * a negative case with the reviewer's comment and an approved run a positive
 * one, exactly as it would from there.
 */
export function AddRunToEvalCase({ namespace, workflowName, stepId, agentRunId, version, alreadyAdded = false }: {
  namespace: string;
  workflowName: string;
  stepId: string;
  agentRunId: string;
  version?: number;
  /** The run already has a live Eval Case (e.g. from an earlier visit); show
   *  "Added" straight away instead of letting a second click create a duplicate. */
  alreadyAdded?: boolean;
}) {
  const add = useMutation({
    mutationFn: () => mediforce.evaluation.createCaseFromAgentRun({
      agentRunId,
      step: { namespace, workflowName, stepId },
    }),
  });

  if (add.isSuccess || alreadyAdded) {
    return (
      <Link
        href={`${routes.workflowEvaluation(namespace, workflowName, { version, step: stepId })}&section=cases`}
        className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
      >
        <Check className="h-3 w-3" /> Added
      </Link>
    );
  }

  return (
    <div className="flex flex-col items-end gap-0.5">
      <button
        type="button"
        className="text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
        disabled={add.isPending}
        onClick={() => add.mutate()}
      >
        {add.isPending ? 'Adding…' : 'Add to Eval Cases'}
      </button>
      {add.error !== null && (
        <span className="text-xs text-destructive">{add.error instanceof Error ? add.error.message : 'Could not add the case.'}</span>
      )}
    </div>
  );
}
