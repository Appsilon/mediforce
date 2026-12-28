import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiException, KubeConfig } from '@kubernetes/client-node';
import type { BatchV1Api, CoreV1Api, V1Pod } from '@kubernetes/client-node';
import { createDockerSpawnStrategy, LocalDockerSpawnStrategy, QueuedDockerSpawnStrategy } from '../docker-spawn-strategy';
import type { DockerSpawnRequest } from '../docker-spawn-strategy';
import { KubernetesJobSpawnStrategy } from '../kubernetes-job-spawn-strategy';
import { KjssApiError, KjssAuthError, KjssImagePullError, KjssSchedulingError } from '../kjss-errors';

const apiError = (code: number, message: string): ApiException<string> =>
  new ApiException(code, 'Unknown API Status Code!', JSON.stringify({ message }), {});

const pending = (extra: V1Pod['status'] = {}): V1Pod => ({ metadata: { name: 'pod-1' }, status: { phase: 'Pending', ...extra } });
const running: V1Pod = { metadata: { name: 'pod-1' }, status: { phase: 'Running' } };
const ended = (exitCode: number, reason = 'Completed'): V1Pod => ({
  metadata: { name: 'pod-1' },
  status: {
    phase: exitCode === 0 ? 'Succeeded' : 'Failed',
    containerStatuses: [{
      name: 'step', image: '', imageID: '', ready: false, restartCount: 0, state: { terminated: { exitCode, reason } },
    }],
  },
});
const waiting = (reason: string): V1Pod => pending({
  containerStatuses: [{ name: 'step', image: '', imageID: '', ready: false, restartCount: 0, state: { waiting: { reason, message: 'why' } } }],
});

describe('KubernetesJobSpawnStrategy', () => {
  let root: string;
  let now: number;
  let listed: V1Pod[];
  let read: V1Pod[];
  let streams: string[][];
  const batchApi = { createNamespacedJob: vi.fn(), readNamespacedJob: vi.fn(), deleteNamespacedJob: vi.fn() };
  const coreApi = { listNamespacedPod: vi.fn(), readNamespacedPod: vi.fn() };
  const start = vi.fn();

  /** Consumes a script of states, repeating the last one. */
  const next = <Item>(items: Item[]): Item => (items.length > 1 ? items.shift()! : items[0]!);

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'kjss-'));
    now = 0;
    listed = [running];
    read = [ended(0)];
    streams = [[]];
    vi.resetAllMocks();
    batchApi.createNamespacedJob.mockResolvedValue({});
    batchApi.deleteNamespacedJob.mockResolvedValue({});
    coreApi.listNamespacedPod.mockImplementation(async () => ({ items: [next(listed)] }));
    coreApi.readNamespacedPod.mockImplementation(async () => next(read));
    start.mockImplementation(async (_namespace: string, _pod: string, onLine: (line: string) => void) => {
      (streams.shift() ?? []).forEach(onLine);
    });
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  const strategy = (): KubernetesJobSpawnStrategy => new KubernetesJobSpawnStrategy(
    new KubeConfig(),
    { namespace: 'mediforce', sharedVolume: { claimName: 'shared', rootPath: root } },
    {
      batchApi: batchApi as unknown as BatchV1Api,
      coreApi: coreApi as unknown as CoreV1Api,
      createLogStream: () => ({ start, close: vi.fn() }),
      clock: () => now,
      sleep: async (ms) => { now += ms; },
    },
  );

  const request = (overrides: Partial<DockerSpawnRequest> = {}): DockerSpawnRequest => ({
    dockerArgs: ['run', '-v', `${join(root, 'engine')}:/engine`, 'image', 'claude', '-p'],
    stdinPayload: null, timeoutMs: 60_000, containerName: 'step-1', processInstanceId: 'run-1', stepId: 'step-1',
    outputDir: root, logFile: null, ...overrides,
  });

  it('returns the output and leaves a finished Job to its TTL', async () => {
    streams = [['one', '', 'two']];
    const onStdoutLine = vi.fn();
    const result = await strategy().spawn(request({ onStdoutLine }));
    expect(result).toEqual({ stdout: 'one\n\ntwo', stderr: '', exitCode: 0, signal: null });
    expect(onStdoutLine.mock.calls).toEqual([['one'], ['two']]);
    expect(batchApi.deleteNamespacedJob).not.toHaveBeenCalled();
  });

  it('keeps following when the log stream closes before the container ends', async () => {
    read = [running, running, ended(0)];
    streams = [['one'], ['two'], ['three']];
    expect((await strategy().spawn(request())).stdout).toBe('one\ntwo\nthree');
  });

  it('writes the step log in order', async () => {
    streams = [['one', 'two', 'three']];
    const logFile = join(root, 'logs', 'step.log');
    await strategy().spawn(request({ logFile, lineFormat: 'raw' }));
    const log = await readFile(logFile, 'utf-8');
    expect(log.indexOf('one')).toBeLessThan(log.indexOf('two'));
    expect(log.indexOf('two')).toBeLessThan(log.indexOf('three'));
  });

  it('delivers stdin through a private file and removes it afterwards', async () => {
    const req = request({
      dockerArgs: ['run', '-v', `${join(root, 'step')}:/engine`, 'image', 'claude'],
      outputDir: join(root, 'step'), stdinPayload: 'the prompt',
    });
    await mkdir(req.outputDir);
    let seen = '';
    batchApi.createNamespacedJob.mockImplementation(async () => {
      seen = await readFile(join(req.outputDir, '.stdin'), 'utf-8');
      return {};
    });
    await strategy().spawn(req);
    expect(seen).toBe('the prompt');
    await expect(stat(join(req.outputDir, '.stdin'))).rejects.toThrow();
  });

  it('reports the real exit code and the end of the log as stderr', async () => {
    streams = [['Traceback', 'ValueError']];
    read = [ended(3, 'Error')];
    expect(await strategy().spawn(request())).toMatchObject({ exitCode: 3, signal: null, stderr: 'Traceback\nValueError' });
  });

  it('reports a container that failed before it was ever seen running', async () => {
    listed = [pending(), ended(2, 'Error')];
    read = [ended(2, 'Error')];
    expect((await strategy().spawn(request())).exitCode).toBe(2);
  });

  it('reports running out of memory', async () => {
    read = [ended(137, 'OOMKilled')];
    const result = await strategy().spawn(request());
    expect(result).toMatchObject({ exitCode: 137, signal: 'SIGKILL' });
    expect(result.stderr).toContain('out of memory');
  });

  it('stops a step at its own timeout, keeps what it printed and deletes the Job', async () => {
    start.mockImplementation((_namespace: string, _pod: string, onLine: (line: string) => void) => {
      onLine('halfway');
      return new Promise(() => {});
    });
    expect(await strategy().spawn(request({ timeoutMs: 10 }))).toEqual({
      stdout: 'halfway', stderr: '', exitCode: null, signal: 'SIGTERM',
    });
    expect(batchApi.deleteNamespacedJob).toHaveBeenCalledWith(expect.objectContaining({ propagationPolicy: 'Foreground' }));
  });

  it('waits out a slow image pull', async () => {
    listed = [...Array.from({ length: 300 }, () => waiting('ContainerCreating')), running];
    expect((await strategy().spawn(request())).exitCode).toBe(0);
  });

  it('fails on an image it cannot pull and deletes the Job', async () => {
    listed = [waiting('ImagePullBackOff')];
    await expect(strategy().spawn(request())).rejects.toBeInstanceOf(KjssImagePullError);
    expect(batchApi.deleteNamespacedJob).toHaveBeenCalledOnce();
  });

  it('says why no node takes the pod, after giving the cluster time to add one', async () => {
    listed = [pending({ conditions: [{ type: 'PodScheduled', status: 'False', message: '0/4 nodes: Insufficient memory' }] })];
    const attempt = strategy().spawn(request());
    await expect(attempt).rejects.toBeInstanceOf(KjssSchedulingError);
    await expect(attempt).rejects.toThrow(/Insufficient memory/);
    expect(now).toBeGreaterThanOrEqual(180_000);
  });

  it('gives up on a pod that never starts', async () => {
    listed = [waiting('ContainerCreating')];
    await expect(strategy().spawn(request())).rejects.toThrow(/did not start within 600s/);
  });

  it('replaces a Job left by an earlier attempt', async () => {
    batchApi.createNamespacedJob.mockRejectedValueOnce(apiError(409, 'already exists')).mockResolvedValue({});
    batchApi.readNamespacedJob.mockResolvedValueOnce({}).mockRejectedValue(apiError(404, 'not found'));
    expect((await strategy().spawn(request())).exitCode).toBe(0);
    expect(batchApi.deleteNamespacedJob).toHaveBeenCalledOnce();
    expect(batchApi.createNamespacedJob).toHaveBeenCalledTimes(2);
  });

  it('names missing permissions and other API failures', async () => {
    batchApi.createNamespacedJob.mockRejectedValue(apiError(403, 'jobs.batch is forbidden'));
    await expect(strategy().spawn(request())).rejects.toThrow(new KjssAuthError("jobs.batch is forbidden — check the ServiceAccount's Role bindings"));
    batchApi.createNamespacedJob.mockRejectedValue(Object.assign(new Error('connect refused'), { code: 'ECONNREFUSED' }));
    await expect(strategy().spawn(request())).rejects.toEqual(new KjssApiError('connect refused', 0));
  });

  it.each([
    ['no response', Object.assign(new Error('connection reset'), { code: 'ECONNRESET' })],
    ['throttling', apiError(429, 'slow down')],
    ['a server error', apiError(503, 'unavailable')],
  ])('rides out %s from the API without touching the Job', async (_case, failure) => {
    batchApi.createNamespacedJob.mockRejectedValueOnce(failure);
    coreApi.listNamespacedPod.mockRejectedValueOnce(failure).mockRejectedValueOnce(failure);
    coreApi.readNamespacedPod.mockRejectedValueOnce(failure).mockRejectedValueOnce(failure);
    expect((await strategy().spawn(request())).exitCode).toBe(0);
    expect(batchApi.deleteNamespacedJob).not.toHaveBeenCalled();
  });

  it('gives up on an API that stays away, after two minutes', async () => {
    coreApi.listNamespacedPod.mockRejectedValue(apiError(503, 'unavailable'));
    await expect(strategy().spawn(request())).rejects.toEqual(new KjssApiError('unavailable', 503));
    expect(now).toBeGreaterThanOrEqual(120_000);
    expect(now).toBeLessThan(140_000);
  });

  it('does not repeat a call the API refused', async () => {
    batchApi.createNamespacedJob.mockRejectedValue(apiError(403, 'forbidden'));
    await expect(strategy().spawn(request())).rejects.toBeInstanceOf(KjssAuthError);
    expect(batchApi.createNamespacedJob).toHaveBeenCalledOnce();
  });

  it('picks the log up again after losing it', async () => {
    read = [running, running, ended(0)];
    start.mockRejectedValueOnce(new Error('socket hang up'));
    streams = [['one'], ['two']];
    expect((await strategy().spawn(request())).stdout).toBe('one\ntwo');
  });

  it('counts log failures afresh once the log was followed for a while', async () => {
    read = [running];
    let attempts = 0;
    start.mockImplementation(async () => {
      attempts += 1;
      now += 90_000;
      if (attempts === 5) read = [ended(0)];
      if (attempts <= 5) throw new Error('socket hang up');
    });
    expect((await strategy().spawn(request())).exitCode).toBe(0);
  });

  it('fails when the log stays unreadable', async () => {
    read = [running];
    start.mockRejectedValue(new Error('socket hang up'));
    await expect(strategy().spawn(request())).rejects.toThrow(/socket hang up/);
    expect(now).toBeGreaterThanOrEqual(120_000);
  });

  it('keeps the original error when cleanup fails too', async () => {
    listed = [waiting('ErrImagePull')];
    batchApi.deleteNamespacedJob.mockRejectedValue(apiError(500, 'boom'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(strategy().spawn(request())).rejects.toBeInstanceOf(KjssImagePullError);
  });

  it('throws for an evicted pod instead of inventing an exit code', async () => {
    read = [{ metadata: { name: 'pod-1' }, status: { phase: 'Failed', reason: 'Evicted', message: 'low disk' } }];
    await expect(strategy().spawn(request())).rejects.toThrow(/Evicted.*low disk/);
  });

  it('says so when the cluster never cut the network of an isolated step', async () => {
    const terminated = { exitCode: 1, reason: 'Error' };
    read = [{
      metadata: { name: 'pod-1' },
      status: {
        phase: 'Failed',
        initContainerStatuses: [{
          name: 'await-isolation', image: '', imageID: '', ready: false, restartCount: 0, state: { terminated },
        }],
      },
    }];
    start.mockRejectedValue(new Error('HTTP 400: container is waiting to start'));
    await expect(strategy().spawn(request())).rejects.toThrow(/NetworkPolicy/);
  });

  it('refuses to build images, saying what to do instead', async () => {
    await expect(strategy().ensureImage({ image: 'custom:1' })).rejects.toThrow(/custom:1.*registry/s);
  });
});

describe('createDockerSpawnStrategy', () => {
  const kuber = { SPAWN_MODE: 'kuber', SPAWN_SHARED_CLAIM: 'shared', SPAWN_SHARED_ROOT: '/shared' };

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(KubeConfig.prototype, 'loadFromDefault').mockImplementation(() => {});
    vi.spyOn(KubeConfig.prototype, 'makeApiClient').mockReturnValue({} as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['no settings', {}, LocalDockerSpawnStrategy],
    ['REDIS_URL', { REDIS_URL: 'redis://queue' }, QueuedDockerSpawnStrategy],
    ['SPAWN_MODE=kuber', kuber, KubernetesJobSpawnStrategy],
    ['SPAWN_MODE=kuber with REDIS_URL', { ...kuber, REDIS_URL: 'redis://queue' }, KubernetesJobSpawnStrategy],
  ])('%s', (_case, env, expected) => {
    expect(createDockerSpawnStrategy(env as unknown as NodeJS.ProcessEnv)).toBeInstanceOf(expected);
  });

  it('refuses an unknown mode and kuber without a shared volume', () => {
    expect(() => createDockerSpawnStrategy({ SPAWN_MODE: 'nomad' } as unknown as NodeJS.ProcessEnv)).toThrow(/docker, kuber/);
    expect(() => createDockerSpawnStrategy({ SPAWN_MODE: 'kuber' } as unknown as NodeJS.ProcessEnv)).toThrow(/SPAWN_SHARED_CLAIM/);
  });
});
