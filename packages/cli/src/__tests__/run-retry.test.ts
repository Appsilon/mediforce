import { describe, it, expect, vi, beforeEach } from 'vitest';
import { runRetryCommand } from '../commands/run-retry';
import { captureOutput, jsonResponse } from './test-helpers';

beforeEach(() => {
  vi.restoreAllMocks();
});

const retriedRun = {
  run: {
    id: 'run-1',
    definitionName: 'wf',
    definitionVersion: '1',
    status: 'running',
    currentStepId: 'draft',
    variables: {},
    triggerType: 'manual',
    triggerPayload: {},
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    createdBy: 'u1',
    pauseReason: null,
    error: null,
    assignedRoles: [],
    deleted: false,
    archived: false,
    namespace: 'ws',
    dryRun: false,
  },
};

describe('run retry command', () => {
  it('exits 2 when --step is missing', async () => {
    const output = captureOutput();
    const code = await runRetryCommand({ argv: ['run-1'], env: { MEDIFORCE_API_KEY: 'k' }, output });
    expect(code).toBe(2);
    expect(output.stderrLines.join('\n') + output.stdoutLines.join('\n')).toMatch(/--step/);
  });

  it('POSTs the step retry and prints the run status', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(retriedRun));
    const output = captureOutput();
    const code = await runRetryCommand({
      argv: ['run-1', '--step', 'draft', '--base-url', 'http://localhost:5555'],
      env: { MEDIFORCE_API_KEY: 'k' },
      output,
    });
    expect(code).toBe(0);
    expect(fetchSpy.mock.calls[0]?.[0]).toBe('http://localhost:5555/api/processes/run-1/steps/draft/retry');
    expect(fetchSpy.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(output.stdoutLines.join('\n')).toMatch(/run-1/);
    expect(output.stdoutLines.join('\n')).toMatch(/running/);
  });

  it('sends allowAgentDrift when --allow-agent-drift is set', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(retriedRun));
    const output = captureOutput();
    const code = await runRetryCommand({
      argv: ['run-1', '--step', 'draft', '--allow-agent-drift', '--json'],
      env: { MEDIFORCE_API_KEY: 'k' },
      output,
    });
    expect(code).toBe(0);
    expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toMatchObject({ allowAgentDrift: true });
    expect(JSON.parse(output.stdoutLines.join('\n'))).toMatchObject({ run: { id: 'run-1', status: 'running' } });
  });

  it('exits 1 with the API error on 409', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ error: { code: 'conflict', message: 'Run is not paused' } }, 409),
    );
    const output = captureOutput();
    const code = await runRetryCommand({
      argv: ['run-1', '--step', 'draft'],
      env: { MEDIFORCE_API_KEY: 'k' },
      output,
    });
    expect(code).toBe(1);
    expect(output.stderrLines.join('\n')).toMatch(/409/);
  });
});
