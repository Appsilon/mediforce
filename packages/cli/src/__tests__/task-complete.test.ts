import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { taskCompleteCommand } from '../commands/task-complete';
import { captureOutput, jsonResponse } from './test-helpers';

beforeEach(() => {
  vi.restoreAllMocks();
});

const BASE_ENV = { MEDIFORCE_API_KEY: 'k' };

const COMPLETE_RESPONSE = {
  task: {
    id: 'task-1',
    processInstanceId: 'run-1',
    stepId: 'step-review',
    assignedRole: 'reviewer',
    assignedUserId: null,
    status: 'completed',
    deadline: null,
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: '2026-06-01T00:00:00.000Z',
    completedAt: '2026-06-01T00:01:00.000Z',
    completionData: { kind: 'verdict', verdict: 'approve' },
  },
  run: {
    id: 'run-1',
    definitionName: 'wf-a',
    definitionVersion: '1',
    status: 'running',
    currentStepId: null,
    variables: {},
    triggerType: 'manual',
    triggerPayload: {},
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: '2026-06-01T00:00:00.000Z',
    createdBy: 'test',
    pauseReason: null,
    error: null,
    assignedRoles: [],
    deleted: false,
    archived: false,
    dryRun: false,
    namespace: 'test',
  },
};

describe('task complete command', () => {
  it('prints help on --help', async () => {
    const output = captureOutput();
    const code = await taskCompleteCommand({ argv: ['--help'], env: BASE_ENV, output });
    expect(code).toBe(0);
    expect(output.stdoutLines.join('\n')).toMatch(/payload/i);
  });

  it('exits 2 when no payload provided', async () => {
    const output = captureOutput();
    const code = await taskCompleteCommand({
      argv: ['task-1', '--base-url', 'http://test:9000'],
      env: BASE_ENV,
      output,
    });
    expect(code).toBe(2);
    expect(output.stderrLines.join('\n')).toMatch(/--payload|--payload-file/);
  });

  it('exits 2 when both --payload and --payload-file given', async () => {
    const output = captureOutput();
    const code = await taskCompleteCommand({
      argv: ['task-1', '--payload', '{}', '--payload-file', 'f.json'],
      env: BASE_ENV,
      output,
    });
    expect(code).toBe(2);
    expect(output.stderrLines.join('\n')).toMatch(/mutually exclusive/);
  });

  it('exits 2 on invalid JSON payload', async () => {
    const output = captureOutput();
    const code = await taskCompleteCommand({
      argv: ['task-1', '--payload', '{bad'],
      env: BASE_ENV,
      output,
    });
    expect(code).toBe(2);
    expect(output.stderrLines.join('\n')).toMatch(/not valid JSON/);
  });

  it('completes task with inline --payload', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse(COMPLETE_RESPONSE),
    );
    const output = captureOutput();
    const code = await taskCompleteCommand({
      argv: ['task-1', '--payload', '{"kind":"verdict","verdict":"approve"}', '--base-url', 'http://test:9000'],
      env: BASE_ENV,
      output,
    });
    expect(code).toBe(0);
    expect(output.stdoutLines.join('\n')).toMatch(/task-1.*completed/i);
    const body = JSON.parse(fetchSpy.mock.calls[0]![1]?.body as string);
    expect(body).toEqual({ kind: 'verdict', verdict: 'approve' });
  });

  it('reads payload from stdin via --payload-file -', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse(COMPLETE_RESPONSE),
    );
    const output = captureOutput();
    const code = await taskCompleteCommand({
      argv: ['task-1', '--payload-file', '-', '--base-url', 'http://test:9000'],
      env: BASE_ENV,
      output,
      stdin: async () => '{"kind":"verdict","verdict":"ok"}',
    });
    expect(code).toBe(0);
    const body = JSON.parse(fetchSpy.mock.calls[0]![1]?.body as string);
    expect(body).toEqual({ kind: 'verdict', verdict: 'ok' });
  });

  it('outputs JSON on --json', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse(COMPLETE_RESPONSE),
    );
    const output = captureOutput();
    const code = await taskCompleteCommand({
      argv: ['task-1', '--payload', '{"kind":"verdict","verdict":"done"}', '--json', '--base-url', 'http://test:9000'],
      env: BASE_ENV,
      output,
    });
    expect(code).toBe(0);
    const parsed = JSON.parse(output.stdoutLines[0]!);
    expect(parsed.task.id).toBe('task-1');
    expect(parsed.task.status).toBe('completed');
  });

  describe('--file (upload steps)', () => {
    const ATT_1 = '11111111-1111-4111-8111-111111111111';
    const ATT_2 = '22222222-2222-4222-8222-222222222222';
    let dir: string;

    beforeEach(async () => {
      dir = await mkdtemp(join(tmpdir(), 'mediforce-task-complete-'));
      await writeFile(join(dir, 'protocol.pdf'), Buffer.from('%PDF-1.7 protocol'));
      await writeFile(join(dir, 'ae.csv'), Buffer.from('drug,grade\naspirin,2\n'));
    });

    function attachmentResponse(id: string, name: string, contentType: string, sizeBytes: number) {
      return jsonResponse(
        {
          attachment: {
            id,
            taskId: 'task-1',
            workspace: 'test',
            name,
            contentType,
            sizeBytes,
            blobKey: `blob-${id}`,
            uploadedBy: 'uid-1',
            uploadedAt: '2026-06-01T00:00:00.000Z',
            deletedAt: null,
          },
        },
        201,
      );
    }

    function deletedResponse(id: string) {
      return jsonResponse({
        attachment: {
          id,
          taskId: 'task-1',
          workspace: 'test',
          name: 'x',
          contentType: 'application/pdf',
          sizeBytes: 1,
          blobKey: `blob-${id}`,
          uploadedBy: 'uid-1',
          uploadedAt: '2026-06-01T00:00:00.000Z',
          deletedAt: '2026-06-01T00:02:00.000Z',
        },
      });
    }

    function callsOf(fetchSpy: { mock: { calls: ReadonlyArray<readonly unknown[]> } }): Array<{ method: string; url: string }> {
      return fetchSpy.mock.calls.map((call) => ({
        method: ((call[1] as RequestInit | undefined)?.method ?? 'GET').toUpperCase(),
        url: String(call[0]),
      }));
    }

    it('uploads each file, then completes with the upload payload', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(attachmentResponse(ATT_1, 'protocol.pdf', 'application/pdf', 17))
        .mockResolvedValueOnce(attachmentResponse(ATT_2, 'ae.csv', 'text/csv', 21))
        .mockResolvedValueOnce(jsonResponse(COMPLETE_RESPONSE));
      const output = captureOutput();

      const code = await taskCompleteCommand({
        argv: [
          'task-1',
          '--file', join(dir, 'protocol.pdf'),
          '--file', join(dir, 'ae.csv'),
          '--base-url', 'http://test:9000',
        ],
        env: BASE_ENV,
        output,
      });

      expect(code, output.stderrLines.join('\n')).toBe(0);
      expect(callsOf(fetchSpy)).toEqual([
        { method: 'POST', url: 'http://test:9000/api/tasks/task-1/attachments' },
        { method: 'POST', url: 'http://test:9000/api/tasks/task-1/attachments' },
        { method: 'POST', url: 'http://test:9000/api/tasks/task-1/complete' },
      ]);

      const firstForm = fetchSpy.mock.calls[0]![1]?.body as FormData;
      const firstFile = firstForm.get('file') as File;
      expect(firstFile.name).toBe('protocol.pdf');
      expect(firstFile.type).toBe('application/pdf');
      const secondFile = (fetchSpy.mock.calls[1]![1]?.body as FormData).get('file') as File;
      expect(secondFile.type).toBe('text/csv');

      const body = JSON.parse(fetchSpy.mock.calls[2]![1]?.body as string);
      expect(body).toEqual({
        kind: 'upload',
        attachments: [
          {
            name: 'protocol.pdf',
            size: 17,
            type: 'application/pdf',
            storagePath: ATT_1,
            downloadUrl: `http://test:9000/api/attachments/${ATT_1}/blob`,
          },
          {
            name: 'ae.csv',
            size: 21,
            type: 'text/csv',
            storagePath: ATT_2,
            downloadUrl: `http://test:9000/api/attachments/${ATT_2}/blob`,
          },
        ],
      });
    });

    it('deletes the uploaded attachments when completion fails', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(attachmentResponse(ATT_1, 'protocol.pdf', 'application/pdf', 17))
        .mockResolvedValueOnce(attachmentResponse(ATT_2, 'ae.csv', 'text/csv', 21))
        .mockResolvedValueOnce(
          jsonResponse({ error: { code: 'validation', message: 'Expected 1-1 file(s), got 2' } }, 400),
        )
        .mockResolvedValueOnce(deletedResponse(ATT_1))
        .mockResolvedValueOnce(deletedResponse(ATT_2));
      const output = captureOutput();

      const code = await taskCompleteCommand({
        argv: [
          'task-1',
          '--file', join(dir, 'protocol.pdf'),
          '--file', join(dir, 'ae.csv'),
          '--base-url', 'http://test:9000',
        ],
        env: BASE_ENV,
        output,
      });

      expect(code).toBe(1);
      expect(output.stderrLines.join('\n')).toMatch(/Expected 1-1 file/);
      expect(callsOf(fetchSpy).slice(3)).toEqual([
        { method: 'DELETE', url: `http://test:9000/api/attachments/${ATT_1}` },
        { method: 'DELETE', url: `http://test:9000/api/attachments/${ATT_2}` },
      ]);
    });

    it('deletes earlier uploads when a later upload fails, and never completes', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(attachmentResponse(ATT_1, 'protocol.pdf', 'application/pdf', 17))
        .mockResolvedValueOnce(
          jsonResponse({ error: { code: 'forbidden', message: 'Task is claimed by another user' } }, 403),
        )
        .mockResolvedValueOnce(deletedResponse(ATT_1));
      const output = captureOutput();

      const code = await taskCompleteCommand({
        argv: [
          'task-1',
          '--file', join(dir, 'protocol.pdf'),
          '--file', join(dir, 'ae.csv'),
          '--base-url', 'http://test:9000',
        ],
        env: BASE_ENV,
        output,
      });

      expect(code).toBe(1);
      expect(callsOf(fetchSpy)).toEqual([
        { method: 'POST', url: 'http://test:9000/api/tasks/task-1/attachments' },
        { method: 'POST', url: 'http://test:9000/api/tasks/task-1/attachments' },
        { method: 'DELETE', url: `http://test:9000/api/attachments/${ATT_1}` },
      ]);
    });

    it('exits 2 without uploading when a file cannot be read', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');
      const output = captureOutput();

      const code = await taskCompleteCommand({
        argv: ['task-1', '--file', join(dir, 'protocol.pdf'), '--file', join(dir, 'missing.pdf')],
        env: BASE_ENV,
        output,
      });

      expect(code).toBe(2);
      expect(output.stderrLines.join('\n')).toMatch(/missing\.pdf/);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('exits 2 when --file is combined with --payload', async () => {
      const output = captureOutput();

      const code = await taskCompleteCommand({
        argv: ['task-1', '--file', join(dir, 'protocol.pdf'), '--payload', '{}'],
        env: BASE_ENV,
        output,
      });

      expect(code).toBe(2);
      expect(output.stderrLines.join('\n')).toMatch(/mutually exclusive/);
    });
  });
});
