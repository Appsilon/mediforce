import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AssistantHistory } from '../assistant-history';

vi.mock('@/hooks/use-assistant-conversations', () => ({
  useAssistantConversations: () => ({
    isLoading: false,
    isSuccess: true,
    error: null,
    data: [
      { id: 'c-1', kind: 'workflow', title: 'Build intake', workflowName: 'intake', stepId: null, agentId: null, updatedAt: new Date().toISOString() },
      { id: 'c-2', kind: 'workflow', title: 'Draft', workflowName: null, stepId: null, agentId: null, updatedAt: new Date().toISOString() },
    ],
  }),
  useDeleteAssistantConversation: () => ({ isPending: false, error: null, mutate: vi.fn() }),
}));

describe('AssistantHistory on a new workflow', () => {
  it('names each row\'s workflow with nothing to narrow by', () => {
    render(
      <AssistantHistory
        namespace="ns"
        kind="workflow"
        filter={{ link: 'workflowName', label: 'Workflow', allLabel: 'All workflows', noneLabel: 'No workflow', options: [] }}
        activeId={undefined}
        onSelect={vi.fn()}
        onNew={vi.fn()}
        onBack={vi.fn()}
      />,
    );
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByText(/^intake · /)).toBeInTheDocument();
    expect(screen.getByText(/^No workflow · /)).toBeInTheDocument();
  });
});
