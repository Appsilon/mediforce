import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const askAssistantMock = vi.fn();

vi.mock('@/hooks/use-model-registry', () => ({
  useDefaultModel: () => '~anthropic/claude-sonnet-latest',
  useModelRegistry: () => ({ data: [], isLoading: false, isError: false, error: null }),
}));

vi.mock('@/hooks/use-assistant-conversations', () => ({
  useInvalidateAssistantConversations: () => () => undefined,
}));

vi.mock('@/lib/mediforce', () => ({
  mediforce: { workflowMonitoring: { askAssistant: (...args: unknown[]) => askAssistantMock(...args) } },
}));

// jsdom has no layout, so no scrollTo.
Element.prototype.scrollTo = () => undefined;

import { WorkflowMonitoringAssistantPanel } from '../workflow-monitoring-assistant-panel';

describe('WorkflowMonitoringAssistantPanel', () => {
  it('continues the saved conversation the first turn started', async () => {
    askAssistantMock
      .mockResolvedValueOnce({ reply: 'First.', conversationId: 'conv-1' })
      .mockResolvedValueOnce({ reply: 'Second.', conversationId: 'conv-1' });
    render(<WorkflowMonitoringAssistantPanel namespace="alpha" workflowName="intake" stepId="review" stepName="Review" />);

    const input = screen.getByPlaceholderText("Ask about this step's numbers");
    await userEvent.type(input, 'Why so slow?');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText('First.');
    await userEvent.type(input, 'And now?');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText('Second.');

    expect(askAssistantMock.mock.calls[0]?.[0]).not.toHaveProperty('conversationId');
    expect(askAssistantMock.mock.calls[1]?.[0]).toMatchObject({ conversationId: 'conv-1' });
  });
});
