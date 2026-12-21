import { describe, it, expect, vi } from 'vitest';
import { InMemoryAssistantConversationRepository } from '@mediforce/platform-core/testing';
import {
  deleteAssistantConversation,
  getAssistantConversation,
  listAssistantConversations,
} from '../assistant-conversations';
import { saveAssistantConversation } from '../../../assistant-core';
import { NotFoundError } from '../../../errors';
import { createTestScope, userCaller } from '../../../repositories/__tests__/create-test-scope';

const question = { role: 'user' as const, content: 'Why so slow?' };

function scopes() {
  const assistantConversationRepo = new InMemoryAssistantConversationRepository();
  return {
    ada: createTestScope({ caller: userCaller('u-ada', ['alpha']), assistantConversationRepo }),
    bob: createTestScope({ caller: userCaller('u-bob', ['alpha']), assistantConversationRepo }),
    system: createTestScope({ assistantConversationRepo }),
  };
}

describe('assistant conversations', () => {
  it('saves a successful turn for its caller, who alone can list, read and delete it', async () => {
    const { ada, bob } = scopes();
    const { conversationId } = await saveAssistantConversation(
      ada,
      { namespace: 'alpha', kind: 'monitoring', messages: [question], workflowName: 'intake', stepId: 'review' },
      async () => ({ reply: 'Queueing.' }),
    );

    const { conversation } = await getAssistantConversation({ namespace: 'alpha', id: conversationId! }, ada);
    expect(conversation).toMatchObject({ title: 'Why so slow?', messages: [question, { role: 'assistant', content: 'Queueing.' }] });
    expect((await listAssistantConversations({ namespace: 'alpha', kind: 'monitoring' }, ada)).conversations).toHaveLength(1);

    expect((await listAssistantConversations({ namespace: 'alpha' }, bob)).conversations).toEqual([]);
    await expect(getAssistantConversation({ namespace: 'alpha', id: conversationId! }, bob)).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteAssistantConversation({ namespace: 'alpha', id: conversationId! }, bob)).rejects.toBeInstanceOf(NotFoundError);

    expect(await deleteAssistantConversation({ namespace: 'alpha', id: conversationId! }, ada)).toEqual({ ok: true });
    await expect(getAssistantConversation({ namespace: 'alpha', id: conversationId! }, ada)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('writes nothing when the turn fails, and runs no turn for a conversation that is not the caller\'s', async () => {
    const { ada, bob } = scopes();
    await expect(saveAssistantConversation(ada, { namespace: 'alpha', kind: 'agent', messages: [question] }, async () => {
      throw new Error('model down');
    })).rejects.toThrow('model down');
    expect((await listAssistantConversations({ namespace: 'alpha' }, ada)).conversations).toEqual([]);

    const { conversationId } = await saveAssistantConversation(ada, { namespace: 'alpha', kind: 'agent', messages: [question] }, async () => ({ reply: 'Hi.' }));
    let ran = false;
    const run = async () => {
      ran = true;
      return { reply: 'Overwritten.' };
    };
    await expect(saveAssistantConversation(bob, { namespace: 'alpha', kind: 'agent', conversationId, messages: [question] }, run))
      .rejects.toBeInstanceOf(NotFoundError);
    await expect(saveAssistantConversation(ada, { namespace: 'alpha', kind: 'workflow', conversationId, messages: [question] }, run))
      .rejects.toBeInstanceOf(NotFoundError);
    expect(ran).toBe(false);
  });

  it('runs no turn that continues a conversation under another step\'s, workflow\'s or agent\'s link', async () => {
    const { ada } = scopes();
    const monitoring = { namespace: 'alpha', kind: 'monitoring' as const, workflowName: 'intake', stepId: 'review' };
    const { conversationId } = await saveAssistantConversation(ada, { ...monitoring, messages: [question] }, async () => ({ reply: 'Queueing.' }));
    const { conversationId: agentConversationId } = await saveAssistantConversation(
      ada,
      { namespace: 'alpha', kind: 'evaluation', agentId: 'agent-1', messages: [question] },
      async () => ({ reply: 'Fine.' }),
    );
    let ran = false;
    const run = async () => {
      ran = true;
      return { reply: 'Overwritten.' };
    };

    await expect(saveAssistantConversation(ada, { ...monitoring, stepId: 'approve', conversationId, messages: [question] }, run))
      .rejects.toBeInstanceOf(NotFoundError);
    await expect(saveAssistantConversation(ada, { ...monitoring, workflowName: 'discharge', conversationId, messages: [question] }, run))
      .rejects.toBeInstanceOf(NotFoundError);
    await expect(saveAssistantConversation(ada, { namespace: 'alpha', kind: 'evaluation', agentId: 'agent-2', conversationId: agentConversationId, messages: [question] }, run))
      .rejects.toBeInstanceOf(NotFoundError);
    expect(ran).toBe(false);
    expect((await getAssistantConversation({ namespace: 'alpha', id: conversationId! }, ada)).conversation.messages).toHaveLength(2);

    // An Agent Assistant ask carries no agentId, so the stored link never blocks it.
    const { conversationId: continued } = await saveAssistantConversation(
      ada,
      { namespace: 'alpha', kind: 'evaluation', conversationId: agentConversationId, messages: [question] },
      async () => ({ reply: 'Still fine.' }),
    );
    expect(continued).toBe(agentConversationId);
  });

  it('fills a missing workflow only on a Workflow Assistant conversation', async () => {
    const { ada } = scopes();
    const reply = async () => ({ reply: 'Ok.' });
    const { conversationId: workflowChat } = await saveAssistantConversation(ada, { namespace: 'alpha', kind: 'workflow', messages: [question] }, reply);
    const { conversationId: agentChat } = await saveAssistantConversation(ada, { namespace: 'alpha', kind: 'evaluation', agentId: 'agent-1', messages: [question] }, reply);

    await saveAssistantConversation(ada, { namespace: 'alpha', kind: 'workflow', workflowName: 'intake', conversationId: workflowChat, messages: [question] }, reply);
    await saveAssistantConversation(ada, { namespace: 'alpha', kind: 'evaluation', workflowName: 'intake', stepId: 'review', conversationId: agentChat, messages: [question] }, reply);

    expect((await getAssistantConversation({ namespace: 'alpha', id: workflowChat! }, ada)).conversation.workflowName).toBe('intake');
    expect((await getAssistantConversation({ namespace: 'alpha', id: agentChat! }, ada)).conversation).toMatchObject({ agentId: 'agent-1', workflowName: null, stepId: null });
  });

  it('does not recreate a conversation deleted while its turn runs, and still returns the reply', async () => {
    const { ada } = scopes();
    const { conversationId } = await saveAssistantConversation(ada, { namespace: 'alpha', kind: 'agent', messages: [question] }, async () => ({ reply: 'Hi.' }));

    const result = await saveAssistantConversation(ada, { namespace: 'alpha', kind: 'agent', conversationId, messages: [question] }, async () => {
      await deleteAssistantConversation({ namespace: 'alpha', id: conversationId! }, ada);
      return { reply: 'Again.' };
    });

    expect(result).toEqual({ reply: 'Again.' });
    expect((await listAssistantConversations({ namespace: 'alpha' }, ada)).conversations).toEqual([]);
  });

  it('still returns the reply, without an id, when saving fails', async () => {
    const assistantConversationRepo = new InMemoryAssistantConversationRepository();
    assistantConversationRepo.save = async () => {
      throw new Error('db down');
    };
    const scope = createTestScope({ caller: userCaller('u-ada', ['alpha']), assistantConversationRepo });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const result = await saveAssistantConversation(scope, { namespace: 'alpha', kind: 'agent', messages: [question] }, async () => ({ reply: 'Hi.' }));

    expect(result).toEqual({ reply: 'Hi.' });
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('saves nothing for an apiKey caller and returns no id', async () => {
    const { system, ada } = scopes();
    const output = await saveAssistantConversation(system, { namespace: 'alpha', kind: 'agent', messages: [question] }, async () => ({ reply: 'Hi.' }));
    expect(output).toEqual({ reply: 'Hi.' });
    expect((await listAssistantConversations({ namespace: 'alpha' }, ada)).conversations).toEqual([]);
  });

  it('keeps an empty reply out of the saved thread', async () => {
    const { ada } = scopes();
    const { conversationId } = await saveAssistantConversation(ada, { namespace: 'alpha', kind: 'workflow', messages: [question] }, async () => ({}));
    expect((await getAssistantConversation({ namespace: 'alpha', id: conversationId! }, ada)).conversation.messages).toEqual([question]);
  });
});
