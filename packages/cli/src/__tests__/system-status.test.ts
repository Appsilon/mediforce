import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  systemStatusCommand,
  systemImagesCommand,
  systemDiskCommand,
  systemRmiCommand,
  systemDeploymentAdminCommand,
} from '../commands/system-status';
import { captureOutput, jsonResponse } from './test-helpers';

const DOCKER_INFO_RESPONSE = {
  available: true,
  images: [
    { repository: 'mediforce/agent', tag: 'latest', id: 'abc123', size: '1.2GB', created: '2 days ago' },
    { repository: 'python', tag: '3.11-slim', id: 'def456', size: '200MB', created: '3 weeks ago' },
  ],
  disk: {
    images: { totalCount: 5, size: '4GB' },
    containers: { totalCount: 3, active: 1, size: '500MB' },
    buildCache: { size: '1.5GB' },
  },
};

beforeEach(() => {
  vi.restoreAllMocks();
});

/** `system status` reads the daemon and the deployment admins (#1389). */
function statusFetch(dockerInfo: unknown, admins: unknown[]) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes('/api/system/deployment-admins')) return jsonResponse({ admins });
    return jsonResponse(dockerInfo);
  });
}

const ONE_ADMIN = [{ displayName: 'Ann Ops', email: 'ann@example.com' }];

describe('system status', () => {
  it('shows images and disk in human mode', async () => {
    statusFetch(DOCKER_INFO_RESPONSE, ONE_ADMIN);
    const output = captureOutput();
    const code = await systemStatusCommand({ argv: [], env: { MEDIFORCE_API_KEY: 'k' }, output });
    expect(code).toBe(0);
    const text = output.stdoutLines.join('\n');
    expect(text).toContain('Docker: connected');
    expect(text).toContain('mediforce/agent');
    expect(text).toContain('2 image(s)');
    expect(text).toContain('Images');
    expect(text).toContain('Deployment admins: 1');
    expect(text).not.toContain('Warning');
  });

  it('warns when the deployment has no deployment admin yet', async () => {
    statusFetch(DOCKER_INFO_RESPONSE, []);
    const output = captureOutput();
    const code = await systemStatusCommand({ argv: [], env: { MEDIFORCE_API_KEY: 'k' }, output });
    expect(code).toBe(0);
    const text = output.stdoutLines.join('\n');
    expect(text).toContain('Deployment admins: 0');
    expect(text).toContain('mediforce system deployment-admin grant <email>');
  });

  it('still prints the Docker status when the deployment-admin read fails, without a count', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).includes('/api/system/deployment-admins')) {
        return jsonResponse({ error: { code: 'internal', message: 'boom' } }, 500);
      }
      return jsonResponse(DOCKER_INFO_RESPONSE);
    });
    const output = captureOutput();
    const code = await systemStatusCommand({ argv: [], env: { MEDIFORCE_API_KEY: 'k' }, output });
    expect(code).toBe(0);
    const text = output.stdoutLines.join('\n');
    expect(text).toContain('Docker: connected');
    expect(text).not.toContain('Deployment admins');
  });

  it('emits JSON when --json', async () => {
    statusFetch(DOCKER_INFO_RESPONSE, ONE_ADMIN);
    const output = captureOutput();
    const code = await systemStatusCommand({ argv: ['--json'], env: { MEDIFORCE_API_KEY: 'k' }, output });
    expect(code).toBe(0);
    const parsed = JSON.parse(output.stdoutLines.join('\n'));
    expect(parsed.available).toBe(true);
    expect(parsed.images).toHaveLength(2);
    expect(parsed.deploymentAdmins).toBe(1);
  });

  it('handles unavailable docker', async () => {
    statusFetch({ available: false }, ONE_ADMIN);
    const output = captureOutput();
    const code = await systemStatusCommand({ argv: [], env: { MEDIFORCE_API_KEY: 'k' }, output });
    expect(code).toBe(0);
    expect(output.stdoutLines.join('\n')).toContain('unavailable');
  });

  it('shows help', async () => {
    const output = captureOutput();
    const code = await systemStatusCommand({ argv: ['--help'], env: { MEDIFORCE_API_KEY: 'k' }, output });
    expect(code).toBe(0);
    expect(output.stdoutLines.join('\n')).toContain('USAGE');
  });

  it('accepts --base-url', async () => {
    const fetchSpy = statusFetch(DOCKER_INFO_RESPONSE, ONE_ADMIN);
    const output = captureOutput();
    await systemStatusCommand({ argv: ['--base-url', 'http://remote:9003'], env: { MEDIFORCE_API_KEY: 'k' }, output });
    expect(fetchSpy.mock.calls[0][0]).toContain('http://remote:9003');
  });
});

describe('system images', () => {
  it('lists images in table format', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(DOCKER_INFO_RESPONSE));
    const output = captureOutput();
    const code = await systemImagesCommand({ argv: [], env: { MEDIFORCE_API_KEY: 'k' }, output });
    expect(code).toBe(0);
    const text = output.stdoutLines.join('\n');
    expect(text).toContain('mediforce/agent');
    expect(text).toContain('python');
    expect(text).toContain('2 image(s)');
  });

  it('emits JSON when --json', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(DOCKER_INFO_RESPONSE));
    const output = captureOutput();
    const code = await systemImagesCommand({ argv: ['--json'], env: { MEDIFORCE_API_KEY: 'k' }, output });
    expect(code).toBe(0);
    const parsed = JSON.parse(output.stdoutLines.join('\n'));
    expect(parsed.images).toHaveLength(2);
  });
});

describe('system disk', () => {
  it('shows disk usage table', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(DOCKER_INFO_RESPONSE));
    const output = captureOutput();
    const code = await systemDiskCommand({ argv: [], env: { MEDIFORCE_API_KEY: 'k' }, output });
    expect(code).toBe(0);
    const text = output.stdoutLines.join('\n');
    expect(text).toContain('Images');
    expect(text).toContain('Containers');
    expect(text).toContain('Build Cache');
  });

  it('emits JSON when --json', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(DOCKER_INFO_RESPONSE));
    const output = captureOutput();
    const code = await systemDiskCommand({ argv: ['--json'], env: { MEDIFORCE_API_KEY: 'k' }, output });
    expect(code).toBe(0);
    const parsed = JSON.parse(output.stdoutLines.join('\n'));
    expect(parsed.disk).toBeDefined();
  });
});

describe('system rmi', () => {
  it('prints the deployment-admin refusal as the API wrote it (#1389)', async () => {
    const message =
      "Removing images from the shared daemon needs a deployment admin: Ann Ops (ann@example.com). To remove your workspace's own images, delete the catalog entry with images.";
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ error: { code: 'forbidden', message } }, 403),
    );
    const output = captureOutput();
    const code = await systemRmiCommand({ argv: ['old:v1'], env: { MEDIFORCE_API_KEY: 'k' }, output });
    expect(code).toBe(1);
    expect(output.stderrLines.join('\n')).toContain(message);
    expect(output.stderrLines.join('\n')).not.toContain('MEDIFORCE_API_KEY');
  });
});

describe('system deployment-admin', () => {
  const granted = (deploymentAdmin: boolean) => ({
    user: { uid: 'u-ann', email: 'ann@example.com', deploymentAdmin },
  });

  it('grants by email with POST', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(granted(true)));
    const output = captureOutput();
    const code = await systemDeploymentAdminCommand({
      argv: ['grant', 'ann@example.com'],
      env: { MEDIFORCE_API_KEY: 'k' },
      output,
    });
    expect(code).toBe(0);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toContain('/api/system/deployment-admins');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ email: 'ann@example.com' });
    expect(output.stdoutLines.join('\n')).toContain('ann@example.com is now a deployment admin');
  });

  it('revokes by email with DELETE', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(granted(false)));
    const output = captureOutput();
    const code = await systemDeploymentAdminCommand({
      argv: ['revoke', 'ann@example.com'],
      env: { MEDIFORCE_API_KEY: 'k' },
      output,
    });
    expect(code).toBe(0);
    expect(fetchSpy.mock.calls[0][1]?.method).toBe('DELETE');
    expect(output.stdoutLines.join('\n')).toContain('ann@example.com is no longer a deployment admin');
  });

  it('rejects an action other than grant or revoke without calling the API', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const output = captureOutput();
    const code = await systemDeploymentAdminCommand({
      argv: ['promote', 'ann@example.com'],
      env: { MEDIFORCE_API_KEY: 'k' },
      output,
    });
    expect(code).toBe(2);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
