import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildProcessInstance, buildStepExecution } from '@mediforce/platform-core/testing';
import type { Step } from '@mediforce/platform-core';
import { createQueryWrapper } from '@/test/react-query';
import { StepStatusPanel } from '../step-status-panel';

const mockRunsList = vi.fn().mockResolvedValue({ runs: [] });
vi.mock('@/lib/mediforce', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/mediforce')>();
  return {
    ...actual,
    mediforce: { ...actual.mediforce, runs: { ...actual.mediforce.runs, list: (...args: unknown[]) => mockRunsList(...args) } },
  };
});

const steps: Step[] = [{ id: 'fetch-data', name: 'Fetch data', type: 'action' }];

describe('StepStatusPanel row expand', () => {
  it('hides the output value until the row expands, and keeps it out of the Details block', async () => {
    const user = userEvent.setup();
    const instance = buildProcessInstance({ status: 'completed', currentStepId: null });
    const execution = buildStepExecution({
      stepId: 'fetch-data',
      status: 'completed',
      output: { recordCount: 42 },
    });

    const { wrapper } = createQueryWrapper();
    render(
      <StepStatusPanel
        instance={instance}
        definitionSteps={steps}
        stepExecutions={[execution]}
        stepConfigMap={new Map([['fetch-data', { executorType: 'script', timeoutMinutes: 5 }]])}
      />,
      { wrapper },
    );

    // A script row, not an agent row — it still has to be expandable.
    const toggle = screen.getByRole('button', { expanded: false });
    expect(screen.queryByText(/42/)).not.toBeInTheDocument();

    await user.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/42/)).toBeInTheDocument();

    await user.click(screen.getByText('Details'));
    const detailsEl = screen.getByText('Timeout').closest('details');
    expect(detailsEl).not.toBeNull();
    expect(detailsEl?.textContent).not.toMatch(/42/);
  });

  it('labels a databricks-job step as Databricks, not Script, in the history row', () => {
    const instance = buildProcessInstance({ status: 'completed', currentStepId: null });
    const execution = buildStepExecution({ stepId: 'fetch-data', status: 'completed', output: {} });

    const { wrapper } = createQueryWrapper();
    render(
      <StepStatusPanel
        instance={instance}
        definitionSteps={steps}
        stepExecutions={[execution]}
        stepConfigMap={new Map([['fetch-data', { executorType: 'script', plugin: 'databricks-job' }]])}
      />,
      { wrapper },
    );

    expect(screen.getAllByText('Databricks').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Script')).not.toBeInTheDocument();
  });

  it('shows the pinned agent version next to an agent step', () => {
    const instance = buildProcessInstance({ status: 'completed', currentStepId: null });
    const execution = buildStepExecution({ stepId: 'fetch-data', status: 'completed', output: {} });

    const { wrapper } = createQueryWrapper();
    render(
      <StepStatusPanel
        instance={instance}
        definitionSteps={steps}
        stepExecutions={[execution]}
        stepConfigMap={new Map([['fetch-data', { executorType: 'agent' }]])}
        agentVersionByExecId={new Map([[execution.id, { agentId: 'digest-agent', agentVersion: 3 }]])}
      />,
      { wrapper },
    );

    expect(screen.getByText('v3')).toBeInTheDocument();
  });

  it('flags the pinned agent version as stale when the agent has since changed', () => {
    const instance = buildProcessInstance({ status: 'completed', currentStepId: null });
    const execution = buildStepExecution({ stepId: 'fetch-data', status: 'completed', output: {} });

    const { wrapper } = createQueryWrapper();
    render(
      <StepStatusPanel
        instance={instance}
        definitionSteps={steps}
        stepExecutions={[execution]}
        stepConfigMap={new Map([['fetch-data', { executorType: 'agent' }]])}
        agentVersionByExecId={new Map([[execution.id, { agentId: 'digest-agent', agentVersion: 3 }]])}
        currentAgentVersions={new Map([['digest-agent', 5]])}
      />,
      { wrapper },
    );

    expect(screen.getByText(/agent updated/)).toBeInTheDocument();
  });

  it('does not flag the pinned agent version when it is still current', () => {
    const instance = buildProcessInstance({ status: 'completed', currentStepId: null });
    const execution = buildStepExecution({ stepId: 'fetch-data', status: 'completed', output: {} });

    const { wrapper } = createQueryWrapper();
    render(
      <StepStatusPanel
        instance={instance}
        definitionSteps={steps}
        stepExecutions={[execution]}
        stepConfigMap={new Map([['fetch-data', { executorType: 'agent' }]])}
        agentVersionByExecId={new Map([[execution.id, { agentId: 'digest-agent', agentVersion: 3 }]])}
        currentAgentVersions={new Map([['digest-agent', 3]])}
      />,
      { wrapper },
    );

    expect(screen.getByText('v3')).toBeInTheDocument();
    expect(screen.queryByText(/agent updated/)).not.toBeInTheDocument();
  });

  it('shows a spawn step\'s cost as the sum of the children it started', () => {
    const instance = buildProcessInstance({ status: 'completed', currentStepId: null });
    const execution = buildStepExecution({
      stepId: 'fetch-data',
      status: 'completed',
      output: { spawned: [{ instanceId: 'child-1' }, { instanceId: 'child-2' }], errors: [] },
    });

    const { wrapper } = createQueryWrapper();
    render(
      <StepStatusPanel
        instance={instance}
        definitionSteps={steps}
        stepExecutions={[execution]}
        stepConfigMap={new Map([['fetch-data', { executorType: 'action' }]])}
        childRunCostByInstanceId={new Map([['child-1', 0.5], ['child-2', 0.25]])}
      />,
      { wrapper },
    );

    expect(screen.getByText('$0.750')).toBeInTheDocument();
  });

  it('shows a resolved run_workflow step\'s cost as the child it waited on', () => {
    const instance = buildProcessInstance({ status: 'completed', currentStepId: null });
    const execution = buildStepExecution({
      stepId: 'fetch-data',
      status: 'completed',
      output: { instanceId: 'child-1', definitionName: 'child-wf', status: 'completed', error: null, output: null },
    });

    const { wrapper } = createQueryWrapper();
    render(
      <StepStatusPanel
        instance={instance}
        definitionSteps={steps}
        stepExecutions={[execution]}
        stepConfigMap={new Map([['fetch-data', { executorType: 'action' }]])}
        childRunCostByInstanceId={new Map([['child-1', 1.5]])}
      />,
      { wrapper },
    );

    expect(screen.getByText('$1.50')).toBeInTheDocument();
  });

  it('links a spawn step with one resolved child straight to that run, not to the output dialog', () => {
    const spawnSteps = [{
      id: 'spawn-child',
      name: 'Spawn child',
      type: 'creation',
      action: { kind: 'spawn', config: { targets: { definitionName: 'child-wf' } } },
    }] as unknown as Step[];
    const instance = buildProcessInstance({ status: 'completed', currentStepId: null, namespace: 'acme' });
    const execution = buildStepExecution({
      stepId: 'spawn-child',
      status: 'completed',
      output: { spawned: [{ instanceId: 'child-run-1' }] },
    });

    const { wrapper } = createQueryWrapper();
    render(
      <StepStatusPanel
        instance={instance}
        definitionSteps={spawnSteps}
        stepExecutions={[execution]}
        stepConfigMap={new Map([['spawn-child', { executorType: 'action', plugin: 'spawn' }]])}
      />,
      { wrapper },
    );

    const link = screen.getByRole('link', { name: /spawn/i });
    expect(link).toHaveAttribute('href', '/acme/workflows/child-wf/runs/child-run-1');
    expect(screen.queryByRole('button', { expanded: false })).not.toBeInTheDocument();
  });

  it('lists a run-per-child picker with live status for a forEach spawn with several children', async () => {
    const spawnSteps = [{
      id: 'spawn-children',
      name: 'Spawn children',
      type: 'creation',
      action: { kind: 'spawn', config: { targets: { definitionName: 'child-wf' }, forEach: '$.items' } },
    }] as unknown as Step[];
    const instance = buildProcessInstance({ status: 'running', currentStepId: null, namespace: 'acme' });
    const execution = buildStepExecution({
      stepId: 'spawn-children',
      status: 'completed',
      output: { spawned: [{ instanceId: 'child-run-1' }, { instanceId: 'child-run-2' }] },
    });
    mockRunsList.mockResolvedValueOnce({
      runs: [
        buildProcessInstance({ id: 'child-run-1', status: 'completed' }),
        buildProcessInstance({ id: 'child-run-2', status: 'running' }),
      ],
    });

    const { wrapper } = createQueryWrapper();
    render(
      <StepStatusPanel
        instance={instance}
        definitionSteps={spawnSteps}
        stepExecutions={[execution]}
        stepConfigMap={new Map([['spawn-children', { executorType: 'action', plugin: 'spawn' }]])}
      />,
      { wrapper },
    );

    expect(await screen.findByRole('link', { name: '#1 completed' })).toHaveAttribute('href', '/acme/workflows/child-wf/runs/child-run-1');
    expect(screen.getByRole('link', { name: '#2 running' })).toHaveAttribute('href', '/acme/workflows/child-wf/runs/child-run-2');
    expect(screen.getByRole('button', { expanded: false })).toBeInTheDocument();
  });
});
