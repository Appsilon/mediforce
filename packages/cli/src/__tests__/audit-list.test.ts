import { describe, it, expect, vi, beforeEach } from 'vitest';
import { auditListCommand } from '../commands/audit-list';
import { captureOutput, jsonResponse } from './test-helpers';

beforeEach(() => {
  vi.restoreAllMocks();
});

const BASE_ENV = { MEDIFORCE_API_KEY: 'k' };

function mkAuditEvent(action: string, actorId: string, description: string, timestamp: string) {
  return {
    actorId,
    actorType: 'user',
    actorRole: 'owner',
    action,
    description,
    timestamp,
    inputSnapshot: {},
    outputSnapshot: {},
    basis: 'workspace',
    entityType: 'namespace',
    entityId: 'team-alpha',
  };
}

const EVENTS = [
  mkAuditEvent('namespace.deleted', 'user-1', 'Workspace deleted', '2026-06-02T10:00:00.000Z'),
  mkAuditEvent('namespace.created', 'user-1', 'Workspace created', '2026-06-01T09:00:00.000Z'),
];

describe('audit list command', () => {
  it('requires --namespace', async () => {
    const output = captureOutput();
    const code = await auditListCommand({ argv: [], env: BASE_ENV, output });
    expect(code).not.toBe(0);
  });

  it('prints one row per event: timestamp, action, actor, description', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ events: EVENTS }));
    const output = captureOutput();
    const code = await auditListCommand({
      argv: ['--namespace', 'team-alpha', '--base-url', 'http://test:9000'],
      env: BASE_ENV,
      output,
    });
    expect(code).toBe(0);
    expect(output.stdoutLines[0]).toMatch(/2026-06-02 10:00:00Z\s+namespace\.deleted\s+user-1\s+Workspace deleted/);
    expect(output.stdoutLines[1]).toMatch(/2026-06-01 09:00:00Z\s+namespace\.created\s+user-1\s+Workspace created/);
    expect(output.stdoutLines.join('\n')).not.toMatch(/Next page/);
  });

  it.each(['abc', '0', '500', '7abc'])('rejects --limit %s with exit 2 before calling the API', async (raw) => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const output = captureOutput();
    const code = await auditListCommand({
      argv: ['--namespace', 'team-alpha', '--limit', raw, '--base-url', 'http://test:9000'],
      env: BASE_ENV,
      output,
    });
    expect(code).toBe(2);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(output.stderrLines.join('\n')).toContain(`--limit must be an integer from 1 to 100, got '${raw}'`);
  });

  it('passes --limit and --cursor through and prints the next-page hint', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ events: [EVENTS[0]], nextCursor: 'abc123' }),
    );
    const output = captureOutput();
    const code = await auditListCommand({
      argv: ['--namespace', 'team-alpha', '--limit', '1', '--cursor', 'prev', '--base-url', 'http://test:9000'],
      env: BASE_ENV,
      output,
    });
    expect(code).toBe(0);
    const url = new URL(String(fetchSpy.mock.calls[0]?.[0]));
    expect(url.pathname).toBe('/api/audit-events');
    expect(url.searchParams.get('namespace')).toBe('team-alpha');
    expect(url.searchParams.get('limit')).toBe('1');
    expect(url.searchParams.get('cursor')).toBe('prev');
    expect(output.stdoutLines.join('\n')).toMatch(/Next page: --cursor abc123/);
  });

  it('emits the raw result with --json', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ events: EVENTS, nextCursor: 'abc123' }));
    const output = captureOutput();
    const code = await auditListCommand({
      argv: ['--namespace', 'team-alpha', '--json'],
      env: BASE_ENV,
      output,
    });
    expect(code).toBe(0);
    expect(JSON.parse(output.stdoutLines.join('\n'))).toEqual({ events: EVENTS, nextCursor: 'abc123' });
  });

  it('prints a no-events line when the trail is empty', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ events: [] }));
    const output = captureOutput();
    const code = await auditListCommand({ argv: ['--namespace', 'team-alpha'], env: BASE_ENV, output });
    expect(code).toBe(0);
    expect(output.stdoutLines.join('\n')).toMatch(/No audit events/);
  });
});
