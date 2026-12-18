import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const listAgentsMock = vi.fn();

vi.mock('@/hooks/use-model-registry', () => ({
  useDefaultModel: () => '~anthropic/claude-sonnet-latest',
  useModelRegistry: () => ({ data: [], isLoading: false, isError: false, error: null }),
}));

vi.mock('@/lib/mediforce', () => ({
  mediforce: { agents: { list: (...args: unknown[]) => listAgentsMock(...args) } },
}));

vi.mock('next/navigation', () => ({
  useParams: () => ({ handle: 'acme' }),
}));

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

import AgentsPage from '../page';

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><AgentsPage /></QueryClientProvider>);
}

beforeEach(() => {
  listAgentsMock.mockResolvedValue({ agents: [] });
});

describe('AgentsPage', () => {
  it('explains what an agent is before offering to create one', async () => {
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'What is an agent?' }));

    expect(
      await screen.findByText(/An agent is a reusable configuration a workflow step calls by id/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/run uses the agent's foundation model unless the workflow step/),
    ).toBeInTheDocument();
  });

  it('requests only the agents of the workspace', async () => {
    renderPage();

    await screen.findByRole('button', { name: 'What is an agent?' });

    expect(listAgentsMock).toHaveBeenCalledWith({ namespace: 'acme' });
  });
});
