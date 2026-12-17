import * as React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AddRunToEvalCase } from '../add-run-to-eval-case';

const evaluation = vi.hoisted(() => ({ createCaseFromAgentRun: vi.fn() }));
vi.mock('@/lib/mediforce', () => ({ mediforce: { evaluation } }));

function renderButton(props: Partial<React.ComponentProps<typeof AddRunToEvalCase>> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <AddRunToEvalCase namespace="acme" workflowName="Safety Review" stepId="grade-aes" agentRunId="agent-run-1" version={3} {...props} />
    </QueryClientProvider>,
  );
}

describe('AddRunToEvalCase', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('turns the run into a case via the same run-to-case path the guided setup uses, then links to it', async () => {
    evaluation.createCaseFromAgentRun.mockResolvedValue({ evalCase: { id: 'case-1' } });
    renderButton();

    await userEvent.click(screen.getByRole('button', { name: 'Add to Eval Cases' }));

    expect(evaluation.createCaseFromAgentRun).toHaveBeenCalledWith({
      agentRunId: 'agent-run-1',
      step: { namespace: 'acme', workflowName: 'Safety Review', stepId: 'grade-aes' },
    });

    const link = await screen.findByRole('link', { name: /Added/ });
    expect(link).toHaveAttribute('href', expect.stringContaining('section=cases'));
    expect(link).toHaveAttribute('href', expect.stringContaining('step=grade-aes'));
    expect(link).toHaveAttribute('href', expect.stringContaining('version=3'));
  });

  it('shows the failure instead of a link when the create call fails', async () => {
    evaluation.createCaseFromAgentRun.mockRejectedValue(new Error('Agent Run not found'));
    renderButton();

    await userEvent.click(screen.getByRole('button', { name: 'Add to Eval Cases' }));

    await waitFor(() => expect(screen.getByText('Agent Run not found')).toBeInTheDocument());
    expect(screen.queryByRole('link', { name: /Added/ })).not.toBeInTheDocument();
  });

  it('shows Added without a click when the run already has a case, so a second click cannot duplicate it', () => {
    renderButton({ alreadyAdded: true });

    expect(screen.getByRole('link', { name: /Added/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add to Eval Cases' })).not.toBeInTheDocument();
    expect(evaluation.createCaseFromAgentRun).not.toHaveBeenCalled();
  });
});
