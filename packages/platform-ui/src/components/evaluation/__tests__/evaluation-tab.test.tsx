import * as React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { EvaluationTab, StepEvaluation } from '../evaluation-tab';

const navigation = vi.hoisted(() => ({ search: '' }));
const stepEvaluation = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const workflowDefinition = vi.hoisted(() => ({ current: null as unknown }));
const agentDefinition = vi.hoisted(() => ({ current: undefined as { agent: { namespace?: string; foundationModel: string } } | undefined }));
const agentSuiteDatasets = vi.hoisted(() => ({ current: undefined as { datasets: Array<{ caseIds: string[] }> } | undefined }));
const agentSuiteEvaluators = vi.hoisted(() => ({ current: undefined as { evaluators: unknown[] } | undefined }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => '/acme/workflows/safety',
  useSearchParams: () => new URLSearchParams(navigation.search),
}));
vi.mock('@/hooks/use-step-evaluation', () => ({
  useStepEvaluation: () => stepEvaluation.current,
  useWorkflowValidation: () => ({ data: undefined }),
  useAgentDefinition: () => ({ data: agentDefinition.current }),
  useStepDatasets: () => ({ data: agentSuiteDatasets.current }),
  useStepEvaluators: () => ({ data: agentSuiteEvaluators.current }),
}));
vi.mock('../optimization-section', () => ({ OptimizationSection: () => null }));
vi.mock('@/hooks/use-workflow-access', () => ({ useWorkflowRunGate: () => ({ mayRun: true, reason: undefined }) }));
vi.mock('@/hooks/use-workflow-versions', () => ({
  useWorkflowVersion: () => ({ definition: workflowDefinition.current, loading: false, error: null }),
  useWorkflowVersions: () => ({ versions: [], defaultVersion: null, loading: false }),
}));
vi.mock('../evaluation-assistant-panel', () => ({ EvaluationAssistantPanel: () => <div data-testid="evaluation-assistant" /> }));
vi.mock('../guided-setup', () => ({
  SETUP_STAGES: ['brief', 'cases', 'evaluators', 'review'],
  GuidedSetup: () => <div data-testid="guided-setup" />,
  SetupChoice: ({ onRunAgentSuite }: { onRunAgentSuite?: () => void }) => (
    <div data-testid="evaluation-setup-choice">
      {onRunAgentSuite !== undefined && <button data-testid="evaluation-setup-agent-suite" onClick={onRunAgentSuite} />}
    </div>
  ),
}));
vi.mock('../step-evaluation-sections', () => ({
  EvaluationStatusStrip: () => null,
  CasesSection: () => null,
  EvalRunsSection: () => null,
  EvaluatorsSection: () => null,
  DriftAlert: () => null,
}));

const step = { kind: 'step' as const, namespace: 'acme', workflowName: 'safety', stepId: 'extract-aes' };

function renderEvaluation(mayEdit: boolean) {
  render(<StepEvaluation header={<span />} step={step} definitionVersion={1} outputSchema={undefined} currentModel={undefined} currentPrompt={undefined} mayEdit={mayEdit} editReason={undefined} mayRun runReason={undefined} />);
}

beforeEach(() => {
  navigation.search = '';
  workflowDefinition.current = null;
  agentDefinition.current = undefined;
  agentSuiteDatasets.current = undefined;
  agentSuiteEvaluators.current = undefined;
  stepEvaluation.current = {
    brief: { data: { brief: null }, isError: false },
    cases: { data: { cases: [] }, isError: false },
    evaluators: { data: { evaluators: [] }, isError: false },
    runs: { data: { evalRuns: [] }, isError: false, isLoading: false },
  };
});

describe('StepEvaluation', () => {
  it('offers an empty subject the choice of setup', () => {
    renderEvaluation(true);
    expect(screen.getByTestId('evaluation-setup-choice')).toBeInTheDocument();
  });

  it('opens an empty subject on the tab a link or a reload names', () => {
    navigation.search = 'section=evaluators';
    renderEvaluation(true);
    expect(screen.queryByTestId('evaluation-setup-choice')).toBeNull();
    expect(screen.getByTestId('evaluation-tab-evaluators')).toHaveAttribute('data-state', 'active');
  });

  it('opens on the tabs, not on Loading forever, when a query failed', () => {
    stepEvaluation.current = { ...stepEvaluation.current, brief: { data: undefined, isError: true } };
    renderEvaluation(true);
    expect(screen.queryByText('Loading…')).toBeNull();
    expect(screen.getByTestId('evaluation-tab-cases')).toBeInTheDocument();
  });

  it('opens the guided setup for a person who may edit', () => {
    navigation.search = 'guided=brief';
    renderEvaluation(true);
    expect(screen.getByTestId('guided-setup')).toBeInTheDocument();
  });

  it('shows a person who may not edit the tabs, even on a guided setup link', () => {
    navigation.search = 'guided=brief';
    renderEvaluation(false);
    expect(screen.queryByTestId('guided-setup')).toBeNull();
    expect(screen.getByTestId('evaluation-tab-cases')).toBeInTheDocument();
  });
});

describe('EvaluationTab', () => {
  it('offers an empty step picked on the page the choice of setup, though the URL keeps the last step\'s tab', () => {
    navigation.search = 'section=evaluators&step=extract-aes';
    workflowDefinition.current = {
      steps: [
        { id: 'extract-aes', name: 'Extract AEs', executor: 'agent' },
        { id: 'grade-aes', name: 'Grade AEs', executor: 'agent' },
      ],
    };
    render(<EvaluationTab handle="acme" workflowName="safety" runnableVersion={1} mayEdit editReason={undefined} />);
    expect(screen.queryByTestId('evaluation-setup-choice')).toBeNull();

    fireEvent.change(screen.getByTestId('evaluation-step-select'), { target: { value: 'grade-aes' } });

    expect(screen.getByTestId('evaluation-setup-choice')).toBeInTheDocument();
  });

  it('offers no "Run the Agent\'s suite" for a platform-global Agent, which has no Evaluation of its own', () => {
    navigation.search = 'step=extract-aes';
    workflowDefinition.current = {
      steps: [
        { id: 'extract-aes', name: 'Extract AEs', executor: 'agent', agentId: 'global-agent' },
        { id: 'grade-aes', name: 'Grade AEs', executor: 'agent' },
      ],
    };
    agentDefinition.current = { agent: { namespace: undefined, foundationModel: 'anthropic/claude-sonnet-4' } };
    render(<EvaluationTab handle="acme" workflowName="safety" runnableVersion={1} mayEdit editReason={undefined} />);

    expect(screen.queryByTestId('evaluation-setup-agent-suite')).toBeNull();
  });

  it('offers no "Run the Agent\'s suite" for an in-workspace Agent with no saved suite of its own', () => {
    navigation.search = 'step=extract-aes';
    workflowDefinition.current = {
      steps: [
        { id: 'extract-aes', name: 'Extract AEs', executor: 'agent', agentId: 'local-agent' },
        { id: 'grade-aes', name: 'Grade AEs', executor: 'agent' },
      ],
    };
    agentDefinition.current = { agent: { namespace: 'acme', foundationModel: 'anthropic/claude-sonnet-4' } };
    render(<EvaluationTab handle="acme" workflowName="safety" runnableVersion={1} mayEdit editReason={undefined} />);

    expect(screen.queryByTestId('evaluation-setup-agent-suite')).toBeNull();
  });

  it('offers "Run the Agent\'s suite" for a step whose Agent belongs to this workspace and has a saved suite', () => {
    navigation.search = 'step=extract-aes';
    workflowDefinition.current = {
      steps: [
        { id: 'extract-aes', name: 'Extract AEs', executor: 'agent', agentId: 'local-agent' },
        { id: 'grade-aes', name: 'Grade AEs', executor: 'agent' },
      ],
    };
    agentDefinition.current = { agent: { namespace: 'acme', foundationModel: 'anthropic/claude-sonnet-4' } };
    agentSuiteDatasets.current = { datasets: [{ caseIds: ['case-1'] }] };
    agentSuiteEvaluators.current = { evaluators: [{ name: 'agent-findings-present' }] };
    render(<EvaluationTab handle="acme" workflowName="safety" runnableVersion={1} mayEdit editReason={undefined} />);

    expect(screen.getByTestId('evaluation-setup-agent-suite')).toBeInTheDocument();
  });
});
