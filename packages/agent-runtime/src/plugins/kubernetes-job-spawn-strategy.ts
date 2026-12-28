import { appendFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { BatchV1Api, CoreV1Api } from '@kubernetes/client-node';
import type { KubeConfig, V1ContainerStatus, V1Job, V1Pod } from '@kubernetes/client-node';
import { appendStageEntry, formatAgentLogLine } from '@mediforce/platform-core';
import type { DockerSpawnStrategy, DockerSpawnRequest, DockerSpawnResult, ImageBuildMeta } from './docker-spawn-strategy';
import {
  ISOLATION_CONTAINER_NAME,
  STEP_CONTAINER_NAME,
  buildV1JobSpec,
  stdinFilePath,
  type KubeSpawnConfig,
} from './kubernetes-job-spec-builder';
import { loadKubeConfig } from './kube-config';
import { PodLogStream } from './pod-log-stream';
import { KjssImagePullError, KjssSchedulingError, KjssAuthError, KjssApiError } from './kjss-errors';

const IMAGE_PULL_REASONS = new Set(['ImagePullBackOff', 'ErrImagePull', 'InvalidImageName']);
const CONTAINER_CREATE_REASONS = new Set(['CreateContainerConfigError', 'CreateContainerError', 'RunContainerError']);

/** Log lines repeated as `stderr` on failure. Kubernetes merges both streams,
 *  and callers build their error message from stderr. */
const FAILURE_TAIL_LINES = 50;

/** How long the API or a step's log may stay unavailable before the step
 *  fails; long enough for a control plane to fail over. */
const OUTAGE_LIMIT_MS = 2 * 60_000;

/** A log followed for this long was working, so its next failure is a new one. */
const LOG_HEALTHY_MS = 60_000;

const nextDelay = (delayMs: number): number => Math.min(delayMs * 2, 10_000);

/** HTTP status of a client-node `ApiException`, 0 when no response arrived, null for anything else. */
function apiStatus(err: unknown): number | null {
  if (!(err instanceof Error) || !('code' in err)) return null;
  if (typeof err.code === 'number') return err.code;
  return typeof err.code === 'string' ? 0 : null;
}

function apiMessage(err: Error): string {
  const body = 'body' in err ? err.body : undefined;
  let status: unknown = body;
  if (typeof body === 'string') {
    try {
      status = JSON.parse(body);
    } catch {
      return body;
    }
  }
  if (typeof status === 'object' && status !== null && 'message' in status && typeof status.message === 'string') {
    return status.message;
  }
  return err.message;
}

async function callK8s<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    const code = apiStatus(err);
    if (code === null) throw err;
    const message = apiMessage(err as Error);
    if (code === 403) {
      throw new KjssAuthError(`${message} — check the ServiceAccount's Role bindings`);
    }
    throw new KjssApiError(message, code);
  }
}

function isStatus(err: unknown, code: number): boolean {
  return err instanceof KjssApiError && err.statusCode === code;
}

/** No response, throttled, or failing on the server's side: worth another try. */
function isTransient(err: unknown): boolean {
  return err instanceof KjssApiError && (err.statusCode === 0 || err.statusCode === 429 || err.statusCode >= 500);
}

function stepStatus(pod: V1Pod): V1ContainerStatus | undefined {
  return pod.status?.containerStatuses?.find((status) => status.name === STEP_CONTAINER_NAME);
}

function isFinished(pod: V1Pod): boolean {
  return pod.status?.phase === 'Succeeded' || pod.status?.phase === 'Failed';
}

export interface KubernetesJobSpawnDeps {
  batchApi?: BatchV1Api;
  coreApi?: CoreV1Api;
  createLogStream?: () => Pick<PodLogStream, 'start' | 'close'>;
  clock?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** How long a pod may stay unschedulable; long enough for a node to be added. */
  schedulingGraceMs?: number;
  /** How long a scheduled pod may take to start, image pull included. */
  startupTimeoutMs?: number;
}

/**
 * Runs each step as a Kubernetes Job. Bind mounts become `subPath` mounts of a
 * volume this process shares with the Jobs, so files flow both ways exactly as
 * they do with a local `docker run`.
 */
export class KubernetesJobSpawnStrategy implements DockerSpawnStrategy {
  readonly supportsLiveStreaming = true;

  private readonly batchApi: BatchV1Api;
  private readonly coreApi: CoreV1Api;
  private readonly createLogStream: () => Pick<PodLogStream, 'start' | 'close'>;
  private readonly clock: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly schedulingGraceMs: number;
  private readonly startupTimeoutMs: number;

  constructor(kubeConfig: KubeConfig, private readonly config: KubeSpawnConfig, deps: KubernetesJobSpawnDeps = {}) {
    this.batchApi = deps.batchApi ?? kubeConfig.makeApiClient(BatchV1Api);
    this.coreApi = deps.coreApi ?? kubeConfig.makeApiClient(CoreV1Api);
    this.createLogStream = deps.createLogStream ?? (() => new PodLogStream(kubeConfig));
    this.clock = deps.clock ?? Date.now;
    this.sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.schedulingGraceMs = deps.schedulingGraceMs ?? 3 * 60_000;
    this.startupTimeoutMs = deps.startupTimeoutMs ?? 10 * 60_000;
  }

  async ensureImage(build: ImageBuildMeta): Promise<void> {
    throw new Error(
      `Cannot build image ${build.image}: steps run as Kubernetes Jobs, which have no Docker daemon. `
      + 'Build it elsewhere, push it to a registry the cluster can pull from, and name it in the step.',
    );
  }

  async spawn(req: DockerSpawnRequest): Promise<DockerSpawnResult> {
    const stdinFile = req.stdinPayload === null ? undefined : stdinFilePath(req);
    const job = buildV1JobSpec(req, this.config, { startupTimeoutMs: this.startupTimeoutMs, stdinFile });
    const jobName = job.metadata!.name!;

    try {
      if (stdinFile !== undefined) await writeFile(stdinFile, req.stdinPayload!, { mode: 0o600 });
      await this.createJob(job, jobName);

      // A finished Job is left to its TTL so its pod can still be inspected.
      let finished = false;
      try {
        await appendStageEntry(req.logFile, 'Waiting for the step container to start');
        const podName = await this.waitForStart(jobName);
        const result = await this.runToCompletion(podName, req);
        finished = result.exitCode !== null;
        return result;
      } finally {
        if (finished === false) {
          await this.deleteJob(jobName).catch((err: unknown) => {
            console.warn(`[kjss] could not delete job ${jobName}: ${err instanceof Error ? err.message : String(err)}`);
          });
        }
      }
    } finally {
      if (stdinFile !== undefined) await rm(stdinFile, { force: true }).catch(() => {});
    }
  }

  /** Calls the API, riding out a short outage: the Job keeps running without
   *  us. Safe for creation too, as a Job that did get created answers 409. */
  private async callApi<T>(fn: () => Promise<T>): Promise<T> {
    const startedAt = this.clock();
    let delayMs = 1_000;
    while (true) {
      try {
        return await callK8s(fn);
      } catch (err) {
        if (isTransient(err) === false || this.clock() - startedAt >= OUTAGE_LIMIT_MS) throw err;
      }
      await this.sleep(delayMs);
      delayMs = nextDelay(delayMs);
    }
  }

  /** Creates the Job, replacing one left by an earlier attempt at the same
   *  step: it could still be writing to the same directories. */
  private async createJob(job: V1Job, jobName: string): Promise<void> {
    const { namespace } = this.config;
    const create = (): Promise<V1Job> => this.callApi(() => this.batchApi.createNamespacedJob({ namespace, body: job }));
    try {
      await create();
      return;
    } catch (err) {
      if (!isStatus(err, 409)) throw err;
    }
    await this.deleteJob(jobName);
    const deadline = this.clock() + 60_000;
    while (await this.jobExists(jobName)) {
      if (this.clock() >= deadline) throw new Error(`Job ${namespace}/${jobName} from an earlier attempt did not go away`);
      await this.sleep(1_000);
    }
    await create();
  }

  private async jobExists(name: string): Promise<boolean> {
    try {
      await this.callApi(() => this.batchApi.readNamespacedJob({ namespace: this.config.namespace, name }));
      return true;
    } catch (err) {
      if (isStatus(err, 404)) return false;
      throw err;
    }
  }

  private async deleteJob(name: string): Promise<void> {
    try {
      await this.callApi(() => this.batchApi.deleteNamespacedJob({
        namespace: this.config.namespace, name, propagationPolicy: 'Foreground',
      }));
    } catch (err) {
      if (!isStatus(err, 404)) throw err;
    }
  }

  /** Resolves with the pod's name once its container has started. A container
   *  that already exited counts, whatever its exit code. */
  private async waitForStart(jobName: string): Promise<string> {
    const { namespace } = this.config;
    const startedAt = this.clock();
    while (true) {
      const { items } = await this.callApi(() =>
        this.coreApi.listNamespacedPod({ namespace, labelSelector: `job-name=${jobName}` }));
      const pod = items[0];
      const waitedMs = this.clock() - startedAt;

      if (pod !== undefined) {
        if (pod.status?.phase === 'Running' || isFinished(pod)) return pod.metadata!.name!;

        const waiting = stepStatus(pod)?.state?.waiting;
        if (waiting?.reason !== undefined && IMAGE_PULL_REASONS.has(waiting.reason)) {
          throw new KjssImagePullError(waiting.reason, waiting.message ?? '');
        }
        if (waiting?.reason !== undefined && CONTAINER_CREATE_REASONS.has(waiting.reason)) {
          throw new Error(`Step container could not be created (${waiting.reason}): ${waiting.message ?? ''}`);
        }

        const scheduled = pod.status?.conditions?.find((condition) => condition.type === 'PodScheduled');
        if (scheduled?.status === 'False' && waitedMs >= this.schedulingGraceMs) {
          throw new KjssSchedulingError(scheduled.message ?? scheduled.reason ?? 'no node accepted the pod');
        }
      }

      if (waitedMs >= this.startupTimeoutMs) {
        throw new Error(`Step container for job ${namespace}/${jobName} did not start within ${Math.round(waitedMs / 1000)}s`);
      }
      await this.sleep(1_000);
    }
  }

  /** Follows the container to its end, or to the step's timeout: then the exit
   *  code is null and the signal SIGTERM, with whatever was printed so far. */
  private async runToCompletion(podName: string, req: DockerSpawnRequest): Promise<DockerSpawnResult> {
    const lines: string[] = [];
    let logWrites: Promise<void> = req.logFile === null
      ? Promise.resolve()
      : mkdir(dirname(req.logFile), { recursive: true }).then(() => {});

    const onLine = (line: string): void => {
      lines.push(line);
      const trimmed = line.trim();
      if (trimmed.length === 0) return;
      try {
        req.onStdoutLine?.(trimmed);
      } catch (err) {
        console.warn('[kjss] onStdoutLine callback threw:', err);
      }
      const { logFile } = req;
      if (logFile === null) return;
      const entries = formatAgentLogLine(req.lineFormat ?? 'none', trimmed);
      if (entries.length === 0) return;
      // Chained so entries land in order; a failed write must not fail the step.
      logWrites = logWrites.then(() => appendFile(logFile, entries.join('\n') + '\n')).catch(() => {});
    };

    const stream = this.createLogStream();
    let stopped = false;
    const follow = async (): Promise<V1Pod> => {
      let logFailingSince: number | null = null;
      let delayMs = 1_000;
      while (true) {
        // Read before following: only a stream opened after the container
        // ended is sure to have carried its last line.
        const before = await this.readPod(podName);
        const neverStarted = isFinished(before) && stepStatus(before)?.state?.terminated === undefined;
        if (neverStarted) return before;
        const openedAt = this.clock();
        try {
          await stream.start(this.config.namespace, podName, onLine);
        } catch (err) {
          if (stopped) return before;
          const failedAt = this.clock();
          if (logFailingSince === null || failedAt - openedAt >= LOG_HEALTHY_MS) {
            logFailingSince = failedAt;
            delayMs = 1_000;
          }
          if (failedAt - logFailingSince >= OUTAGE_LIMIT_MS) throw err;
          await this.sleep(delayMs);
          delayMs = nextDelay(delayMs);
          continue;
        }
        logFailingSince = null;
        if (stopped || isFinished(before)) return before;
        await this.sleep(500);
      }
    };

    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), req.timeoutMs);
    });
    const followed = follow();
    // After a timeout nobody awaits it, and deleting the Job makes it fail.
    followed.catch(() => {});

    try {
      const pod = await Promise.race([followed, timeout]);
      await logWrites;
      if (pod === null) return { stdout: lines.join('\n'), stderr: '', exitCode: null, signal: 'SIGTERM' };
      return this.toResult(pod, lines);
    } finally {
      stopped = true;
      clearTimeout(timer);
      stream.close();
    }
  }

  private readPod(name: string): Promise<V1Pod> {
    return this.callApi(() => this.coreApi.readNamespacedPod({ namespace: this.config.namespace, name }));
  }

  private toResult(pod: V1Pod, lines: readonly string[]): DockerSpawnResult {
    const terminated = stepStatus(pod)?.state?.terminated;
    if (terminated === undefined) {
      const isolation = pod.status?.initContainerStatuses?.find((status) => status.name === ISOLATION_CONTAINER_NAME);
      if ((isolation?.state?.terminated?.exitCode ?? 0) !== 0) {
        throw new Error(
          'Step needs to run without a network, but the cluster did not cut it off. '
          + 'Check that the network plugin enforces NetworkPolicy and that the chart\'s isolated-steps policy exists.',
        );
      }
      // Evicted, or the node went away: there is no exit code to report.
      const { reason, message } = pod.status ?? {};
      throw new Error(`Step pod ended without an exit code (${reason ?? 'unknown reason'}): ${message ?? ''}`);
    }
    const stdout = lines.join('\n');
    if (terminated.exitCode === 0) return { stdout, stderr: '', exitCode: 0, signal: null };

    const oomKilled = terminated.reason === 'OOMKilled';
    const tail = lines.slice(-FAILURE_TAIL_LINES).join('\n');
    return {
      stdout,
      stderr: oomKilled ? `${tail}\nThe container ran out of memory`.trim() : tail,
      exitCode: terminated.exitCode,
      signal: oomKilled ? 'SIGKILL' : null,
    };
  }
}

const nonEmpty = (value: string | undefined): string | undefined => (value === '' ? undefined : value);

/** Reads the strategy's settings from the environment the Helm chart sets. */
export function createKubernetesJobSpawnStrategy(env: NodeJS.ProcessEnv): KubernetesJobSpawnStrategy {
  const claimName = nonEmpty(env.SPAWN_SHARED_CLAIM);
  const rootPath = nonEmpty(env.SPAWN_SHARED_ROOT);
  if (claimName === undefined || rootPath === undefined) {
    throw new Error('SPAWN_MODE=kuber needs SPAWN_SHARED_CLAIM and SPAWN_SHARED_ROOT: the volume steps exchange files through');
  }
  return new KubernetesJobSpawnStrategy(loadKubeConfig(env), {
    namespace: nonEmpty(env.POD_NAMESPACE) ?? 'default',
    sharedVolume: { claimName, rootPath },
    serviceAccountName: nonEmpty(env.SPAWN_SERVICE_ACCOUNT),
    imagePrefix: nonEmpty(env.SPAWN_IMAGE_PREFIX),
    utilityImage: nonEmpty(env.SPAWN_UTILITY_IMAGE),
  });
}
