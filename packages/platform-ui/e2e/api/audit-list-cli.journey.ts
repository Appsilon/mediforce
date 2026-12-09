import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { ListNamespaceAuditEventsOutputSchema } from '@mediforce/platform-api/contract';
import { test, expect } from '../helpers/test-fixtures';
import { seedPostgresOrganizationNamespace } from '../helpers/postgres-seed';
import { apiKeyHeaders, sessionCookieHeaders, setupMultiNamespaceCallers } from '../helpers/multi-namespace';

/**
 * L3 journey for `mediforce audit list` (#1764): the real CLI binary reads a
 * deleted workspace's trail over `GET /api/audit-events` (ADR-0035). A system
 * key still sees it; the workspace's former owner, through their own personal
 * access token, gets the empty page the API hands every non-member.
 */

const CLI_BIN = resolve(__dirname, '..', '..', '..', 'cli', 'bin', 'mediforce.cjs');
const SYSTEM_KEY = process.env.PLATFORM_API_KEY ?? 'test-api-key';

function cli(baseURL: string, apiKey: string, args: string[]): string {
  return execFileSync(process.execPath, [CLI_BIN, 'audit', 'list', ...args, '--base-url', baseURL], {
    env: { ...process.env, MEDIFORCE_API_KEY: apiKey },
    stdio: 'pipe',
  }).toString();
}

test.describe('audit list CLI journey', () => {
  test('a deleted workspace\'s trail reads back for the system key, and as empty for its former owner', async ({ request, baseURL }) => {
    if (baseURL === undefined) throw new Error('Playwright baseURL is not configured');
    const handle = `ns-lifecycle-cli-audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const { member } = await setupMultiNamespaceCallers();
    await seedPostgresOrganizationNamespace(handle, member.uid, 'CLI Audit');

    const minted = await request.post('/api/tokens', {
      headers: sessionCookieHeaders(member),
      data: { name: `audit-list journey ${Date.now()}` },
    });
    expect(minted.status(), await minted.text()).toBe(201);
    const memberToken = ((await minted.json()) as { plaintext: string }).plaintext;

    // A run gives the trail more than one event, so the paging below has a second page.
    const name = `cli-audit-flow-${Date.now()}`;
    const register = await request.post(`/api/workflow-definitions?namespace=${handle}`, {
      headers: apiKeyHeaders(),
      data: {
        name,
        description: 'audit list CLI journey',
        steps: [
          { id: 'noop', name: 'No-op Human Step', type: 'creation', executor: 'human' },
          { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
        ],
        transitions: [{ from: 'noop', to: 'done' }],
      },
    });
    expect(register.status(), await register.text()).toBe(201);
    const start = await request.post('/api/processes', {
      headers: apiKeyHeaders(),
      data: { namespace: handle, definitionName: name, triggeredBy: 'e2e-test', triggerName: 'manual' },
    });
    expect(start.status(), await start.text()).toBe(201);

    const deleteRes = await request.delete(`/api/namespaces/${handle}`, { headers: sessionCookieHeaders(member) });
    expect(deleteRes.status(), await deleteRes.text()).toBe(200);

    const systemJson = ListNamespaceAuditEventsOutputSchema.parse(
      JSON.parse(cli(baseURL, SYSTEM_KEY, ['--namespace', handle, '--json'])),
    );
    expect(systemJson.events.map((event) => event.action)).toContain('namespace.deleted');
    const apiRes = await request.get(`/api/audit-events?namespace=${handle}`, { headers: apiKeyHeaders() });
    expect(systemJson).toEqual(await apiRes.json());

    const table = cli(baseURL, SYSTEM_KEY, ['--namespace', handle]);
    expect(table).toMatch(/namespace\.deleted\s+\S+/);

    const firstPage = cli(baseURL, SYSTEM_KEY, ['--namespace', handle, '--limit', '1']);
    const cursor = /Next page: --cursor (\S+)/.exec(firstPage)?.[1];
    expect(systemJson.events.length).toBeGreaterThan(1);
    if (cursor === undefined) throw new Error(`no next-page hint in:\n${firstPage}`);
    const secondPage = ListNamespaceAuditEventsOutputSchema.parse(
      JSON.parse(cli(baseURL, SYSTEM_KEY, ['--namespace', handle, '--limit', '1', '--cursor', cursor, '--json'])),
    );
    expect(secondPage.events).toEqual([systemJson.events[1]]);

    const formerOwner = cli(baseURL, memberToken, ['--namespace', handle]);
    expect(formerOwner).toMatch(/No audit events/);
    const formerOwnerJson = ListNamespaceAuditEventsOutputSchema.parse(
      JSON.parse(cli(baseURL, memberToken, ['--namespace', handle, '--json'])),
    );
    expect(formerOwnerJson.events).toEqual([]);
  });
});
