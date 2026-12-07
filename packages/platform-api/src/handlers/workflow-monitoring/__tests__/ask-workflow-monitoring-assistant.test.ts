import { describe, expect, it, afterEach, vi } from 'vitest';
import {
  InMemoryProcessInstanceRepository,
  buildProcessInstance,
  buildStepExecution,
  resetFactorySequence,
} from '@mediforce/platform-core/testing';
import { askWorkflowMonitoringAssistant } from '../ask-workflow-monitoring-assistant';
import { createTestScope } from '../../../repositories/__tests__/create-test-scope';
import type { CallerScope } from '../../../repositories/index';

type Request = { messages: Array<{ role: string; content: string }> };
type Turn = (request: Request) => { content?: string; toolCalls?: Array<{ name: string; arguments: unknown }> };

function scriptOpenRouter(turns: Turn[]): Request[] {
  const requests: Request[] = [];
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
    const request = JSON.parse(String(init.body)) as Request;
    requests.push(request);
    const next: Turn = turns.shift() ?? (() => ({ content: 'done' }));
    const turn = next(request);
    return new Response(JSON.stringify({
      choices: [{
        message: {
          content: turn.content ?? '',
          tool_calls: (turn.toolCalls ?? []).map((call, index) => ({
            id: `call-${requests.length}-${index}`, type: 'function',
            function: { name: call.name, arguments: JSON.stringify(call.arguments) },
          })),
        },
        finish_reason: 'stop',
      }],
    }));
  }));
  return requests;
}

function lastToolResult(request: Request): unknown {
  const tool = [...request.messages].reverse().find((message) => message.role === 'tool');
  return JSON.parse((tool as unknown as { content: string }).content);
}

describe('askWorkflowMonitoringAssistant', () => {
  async function buildScope(): Promise<{ scope: CallerScope; instanceRepo: InMemoryProcessInstanceRepository }> {
    resetFactorySequence();
    const instanceRepo = new InMemoryProcessInstanceRepository();
    await instanceRepo.create(buildProcessInstance({ id: 'r-a', definitionName: 'wf', definitionVersion: '2' }));
    await instanceRepo.addStepExecution('r-a', buildStepExecution({
      instanceId: 'r-a', stepId: 'review', verdict: 'approve', iterationNumber: 0,
      startedAt: '2026-01-01T00:00:00.000Z', completedAt: '2026-01-01T00:01:00.000Z',
    }));
    const scope = createTestScope({ instanceRepo });
    Object.assign(scope, { workspaceSecrets: { getSecrets: async () => ({ OPENROUTER_API_KEY: 'sk-test' }) } });
    return { scope, instanceRepo };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads the real step stats before answering, not a guess', async () => {
    const { scope } = await buildScope();
    const requests = scriptOpenRouter([
      () => ({ toolCalls: [{ name: 'get_monitoring_stats', arguments: {} }] }),
      () => ({ content: 'This step runs once and was accepted on the first draft.' }),
    ]);

    const progressEvents: Array<{ type: string; tool?: string; status?: string }> = [];
    const result = await askWorkflowMonitoringAssistant(
      { namespace: 'test', workflowName: 'wf', stepId: 'review', messages: [{ role: 'user', content: 'How is this step doing?' }] },
      scope,
      (event) => progressEvents.push(event),
    );

    expect(lastToolResult(requests[1]!)).toEqual({ stepId: 'review', runCount: 1, decisions: 1, acceptanceRate: 1, meanDurationMs: 60_000 });
    expect(result).toEqual({ reply: 'This step runs once and was accepted on the first draft.' });
    expect(progressEvents).toContainEqual(expect.objectContaining({ type: 'tool', tool: 'get_monitoring_stats', status: 'running' }));
  });

  it('answers a step with no decisions yet with zeros, not an error', async () => {
    const { scope } = await buildScope();
    scriptOpenRouter([
      () => ({ toolCalls: [{ name: 'get_monitoring_stats', arguments: {} }] }),
      () => ({ content: 'No runs yet for this step.' }),
    ]);

    const result = await askWorkflowMonitoringAssistant(
      { namespace: 'test', workflowName: 'wf', stepId: 'never-run', messages: [{ role: 'user', content: 'How is this step doing?' }] },
      scope,
    );

    expect(result).toEqual({ reply: 'No runs yet for this step.' });
  });
});
