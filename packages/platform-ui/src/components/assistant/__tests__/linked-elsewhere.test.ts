import { describe, expect, it } from 'vitest';
import type { AssistantConversation } from '@mediforce/platform-core';
import { linkedElsewhere } from '../assistant-history';

function conversation(links: Pick<AssistantConversation, 'agentId' | 'workflowName' | 'stepId'>): AssistantConversation {
  return {
    id: 'conv-1',
    namespace: 'acme',
    kind: 'evaluation',
    title: 'Hello',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    messages: [],
    ...links,
  };
}

describe('linkedElsewhere', () => {
  it('is compatible when both sides have no links', () => {
    expect(linkedElsewhere(conversation({ agentId: null, workflowName: null, stepId: null }), {})).toBeNull();
  });

  it('is compatible when a step panel restores an agent-only conversation', () => {
    const agentOnly = conversation({ agentId: 'agent-1', workflowName: null, stepId: null });
    expect(linkedElsewhere(agentOnly, { workflowName: 'wf', stepId: 'review' })).toBeNull();
  });

  it('names the other subject when a link mismatches', () => {
    const otherStep = conversation({ agentId: null, workflowName: 'wf', stepId: 'draft' });
    expect(linkedElsewhere(otherStep, { workflowName: 'wf', stepId: 'review' })).toBe("step 'draft' of 'wf'");
  });
});
