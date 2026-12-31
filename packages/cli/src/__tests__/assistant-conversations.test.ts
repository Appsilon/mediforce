import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  assistantConversationsDeleteCommand,
  assistantConversationsGetCommand,
  assistantConversationsLinkCommand,
  assistantConversationsListCommand,
} from '../commands/assistant-conversations';
import { assistantAskCommand } from '../commands/assistant-ask';
import { captureOutput, jsonResponse } from './test-helpers';

beforeEach(() => {
  vi.restoreAllMocks();
});

const BASE_ENV = { MEDIFORCE_API_KEY: 'mf_pat_x' };
const BASE_ARGV = ['--namespace', 'ns-1', '--base-url', 'http://test:9000'];

const SUMMARY = {
  id: 'conv-1',
  namespace: 'ns-1',
  kind: 'monitoring',
  title: 'Why so slow?',
  workflowName: 'intake',
  stepId: 'review',
  agentId: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:05:00.000Z',
};
const MESSAGES = [
  { role: 'user', content: 'Why so slow?' },
  { role: 'assistant', content: 'Queueing.' },
];

describe('assistant conversations commands', () => {
  it('lists with filters and prints one row each', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ conversations: [SUMMARY] }));
    const output = captureOutput();

    const code = await assistantConversationsListCommand({
      argv: [...BASE_ARGV, '--kind', 'monitoring', '--step-id', 'review'],
      env: BASE_ENV,
      output,
    });

    expect(code).toBe(0);
    const url = String(fetchSpy.mock.calls[0]![0]);
    expect(url).toContain('/api/assistant-conversations?');
    expect(url).toContain('kind=monitoring');
    expect(url).toContain('stepId=review');
    expect(output.stdoutLines.join('\n')).toMatch(/conv-1\s+monitoring\s+intake\/review\s+2026-12-01T10:05:00.000Z\s+Why so slow\?/);
  });

  it('gets one with its messages, and deletes it', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ conversation: { ...SUMMARY, messages: MESSAGES } }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));

    const got = captureOutput();
    expect(await assistantConversationsGetCommand({ argv: ['conv-1', ...BASE_ARGV], env: BASE_ENV, output: got })).toBe(0);
    expect(got.stdoutLines.join('\n')).toContain('[assistant] Queueing.');

    const deleted = captureOutput();
    expect(await assistantConversationsDeleteCommand({ argv: ['conv-1', ...BASE_ARGV], env: BASE_ENV, output: deleted })).toBe(0);
    const [url, init] = fetchSpy.mock.calls[1]!;
    expect(String(url)).toContain('/api/assistant-conversations/conv-1?namespace=ns-1');
    expect(init?.method).toBe('DELETE');
  });

  it('links one to the workflow it created with a PATCH', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ conversation: { ...SUMMARY, kind: 'workflow', stepId: null, messages: MESSAGES } }),
    );
    const output = captureOutput();
    expect(await assistantConversationsLinkCommand({ argv: ['conv-1', ...BASE_ARGV, '--workflow-name', 'intake'], env: BASE_ENV, output })).toBe(0);
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(String(url)).toContain('/api/assistant-conversations/conv-1?namespace=ns-1');
    expect(init?.method).toBe('PATCH');
    expect(JSON.parse(String(init?.body))).toEqual({ workflowName: 'intake' });
    expect(output.stdoutLines.join('\n')).toContain('Linked assistant conversation conv-1 to intake');
  });

  it('fails on a conversation that is not the caller\'s', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ error: { code: 'not_found', message: 'Assistant conversation not found' } }, 404),
    );
    const output = captureOutput();
    const code = await assistantConversationsGetCommand({ argv: ['conv-x', ...BASE_ARGV], env: BASE_ENV, output });
    expect(code).not.toBe(0);
  });

  it('assistant ask --conversation-id re-sends the saved thread before the new message', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'assistant-ask-'));
    const definition = join(dir, 'canvas.json');
    await writeFile(definition, JSON.stringify({ steps: [], transitions: [] }), 'utf-8');
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ conversation: { ...SUMMARY, kind: 'workflow', messages: MESSAGES } }))
      .mockResolvedValueOnce(jsonResponse({ reply: 'Added.', conversationId: 'conv-1' }));
    const output = captureOutput();

    const code = await assistantAskCommand({
      argv: ['Add a review step', '--definition', definition, '--conversation-id', 'conv-1', ...BASE_ARGV],
      env: BASE_ENV,
      output,
    });

    expect(code).toBe(0);
    const body = JSON.parse(fetchSpy.mock.calls[1]![1]?.body as string) as { messages: unknown[]; conversationId: string };
    expect(body.conversationId).toBe('conv-1');
    expect(body.messages).toEqual([...MESSAGES, { role: 'user', content: 'Add a review step' }]);
    expect(output.stdoutLines).toContain('Conversation: conv-1');
  });
});
