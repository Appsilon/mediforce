import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Mediforce, ApiError } from '../index';

const input = {
  messages: [{ role: 'user' as const, content: 'Add a review step' }],
  workflowDefinition: { steps: [], transitions: [] },
};
const result = { reply: 'Done.' };

function ndjsonResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  }), { headers: { 'Content-Type': 'application/x-ndjson' } });
}

describe('assistant.ask', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('asks for a progress stream when given onProgress, reports each step and returns the result', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(ndjsonResponse([
      `${JSON.stringify({ progress: { type: 'thinking', round: 1 } })}\n`,
      '\n',
      `${JSON.stringify({ progress: { type: 'tool', round: 1, callId: 'c1', tool: 'list_models', status: 'running' } })}\n`,
      `${JSON.stringify({ result })}\n`,
    ]));
    const onProgress = vi.fn();

    const answer = await new Mediforce({ apiKey: 'k', baseUrl: 'http://localhost' })
      .assistant.ask(input, { namespace: 'team-alpha', onProgress });

    expect(answer).toEqual(result);
    expect(onProgress.mock.calls.map(([event]) => event)).toEqual([
      { type: 'thinking', round: 1 },
      { type: 'tool', round: 1, callId: 'c1', tool: 'list_models', status: 'running' },
    ]);
    expect(new Headers(fetchSpy.mock.calls[0]?.[1]?.headers).get('Accept')).toBe('application/x-ndjson');
  });

  it('throws the streamed error envelope as an ApiError', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(ndjsonResponse([
      `${JSON.stringify({ progress: { type: 'thinking', round: 1 } })}\n`,
      `${JSON.stringify({ error: { code: 'internal', message: 'Internal error' } })}\n`,
    ]));

    const ask = new Mediforce({ apiKey: 'k', baseUrl: 'http://localhost' })
      .assistant.ask(input, { namespace: 'team-alpha', onProgress: () => {} });

    await expect(ask).rejects.toBeInstanceOf(ApiError);
    await expect(ask).rejects.toMatchObject({ code: 'internal', message: 'Internal error' });
  });

  it('sends plain JSON when no onProgress is given', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(result), { headers: { 'Content-Type': 'application/json' } }),
    );

    const answer = await new Mediforce({ apiKey: 'k', baseUrl: 'http://localhost' })
      .assistant.ask(input, { namespace: 'team-alpha' });

    expect(answer).toEqual(result);
    expect(new Headers(fetchSpy.mock.calls[0]?.[1]?.headers).get('Accept')).not.toBe('application/x-ndjson');
  });
});
