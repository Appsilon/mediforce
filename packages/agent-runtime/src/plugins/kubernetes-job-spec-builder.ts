import { createHash } from 'node:crypto';
import { isAbsolute, join, posix, relative } from 'node:path';
import type { V1Container, V1Job, V1ResourceRequirements, V1SecurityContext, V1Volume, V1VolumeMount } from '@kubernetes/client-node';
import type { DockerSpawnRequest } from './docker-spawn-strategy';
import { KjssMountError } from './kjss-errors';

const MAX_K8S_NAME_LEN = 63;

/** `docker run` switches with no meaning for a Job. */
const IGNORED_FLAGS = new Set(['--rm', '-i', '--interactive', '-t', '--tty']);

/** Flags whose value is dropped: the pod's own securityContext is stricter
 *  than every sandbox flag here, and names come from the request. */
const IGNORED_FLAGS_WITH_VALUE = new Set([
  '--name', '--platform', '--user', '--cap-drop', '--cap-add', '--security-opt', '--pids-limit',
]);

export interface BindMount {
  hostPath: string;
  containerPath: string;
  readOnly: boolean;
}

export interface ParsedDockerArgs {
  image: string;
  /** Everything after the image: the container's args, passed to its ENTRYPOINT as docker does. */
  args: string[];
  env: Array<{ name: string; value: string }>;
  mounts: BindMount[];
  memory?: string;
  cpus?: string;
  workingDir?: string;
  networkDisabled: boolean;
}

/** Reads the `docker run` argv the container plugins build. An unknown flag
 *  throws: guessing whether it takes a value would shift the image position. */
export function parseDockerArgs(input: string[]): ParsedDockerArgs {
  const parsed: ParsedDockerArgs = { image: '', args: [], env: [], mounts: [], networkDisabled: false };
  let i = input[0] === 'run' ? 1 : 0;
  for (; i < input.length; i++) {
    const flag = input[i]!;
    if (flag.startsWith('-') === false) break;
    if (IGNORED_FLAGS.has(flag)) continue;
    const value = input[++i];
    if (value === undefined) throw new Error(`docker flag ${flag} has no value`);
    if (IGNORED_FLAGS_WITH_VALUE.has(flag)) continue;
    switch (flag) {
      case '-e':
      case '--env': {
        const eq = value.indexOf('=');
        if (eq > 0) parsed.env.push({ name: value.slice(0, eq), value: value.slice(eq + 1) });
        break;
      }
      case '-v':
      case '--volume':
        parsed.mounts.push(parseBindMount(value));
        break;
      case '--memory':
        parsed.memory = toKubernetesMemory(value);
        break;
      case '--cpus':
        parsed.cpus = value;
        break;
      case '-w':
      case '--workdir':
        parsed.workingDir = value;
        break;
      case '--network':
        parsed.networkDisabled = value === 'none';
        break;
      default:
        throw new Error(`docker flag ${flag} is not supported when steps run as Kubernetes Jobs`);
    }
  }
  const image = input[i];
  if (image === undefined) throw new Error('docker args name no image');
  parsed.image = image;
  parsed.args = input.slice(i + 1);
  return parsed;
}

function parseBindMount(spec: string): BindMount {
  const [hostPath, containerPath, mode] = spec.split(':');
  if (hostPath === undefined || hostPath === '' || containerPath === undefined) throw new KjssMountError(`cannot parse volume "${spec}"`);
  return { hostPath, containerPath, readOnly: mode === 'ro' };
}

/** Docker's `8g` / `512m` (binary units) as a Kubernetes quantity. */
export function toKubernetesMemory(value: string): string {
  const match = /^(\d+(?:\.\d+)?)([bkmg]?)b?$/i.exec(value);
  if (match === null) throw new Error(`cannot parse memory limit "${value}"`);
  const unit = { '': '', b: '', k: 'Ki', m: 'Mi', g: 'Gi' }[match[2]!.toLowerCase()];
  return `${match[1]}${unit}`;
}

export function safeJobName(input: string): string {
  const lowered = input.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
  if (lowered.length <= MAX_K8S_NAME_LEN) return lowered;
  const hash = createHash('sha256').update(input).digest('hex').slice(0, 8);
  return `${lowered.slice(0, MAX_K8S_NAME_LEN - 9)}-${hash}`;
}

/** Label values allow 63 chars of [A-Za-z0-9._-], alphanumeric at both ends. */
function safeLabelValue(input: string): string {
  return input.replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 63).replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
}

export interface SharedVolume {
  /** ReadWriteMany PVC mounted by both this process and every spawned Job. */
  claimName: string;
  /** Where this process mounts it. Bind mounts must point below here. */
  rootPath: string;
}

export interface KubeSpawnConfig {
  namespace: string;
  sharedVolume?: SharedVolume;
  serviceAccountName?: string;
  imagePullSecrets?: Array<{ name: string }>;
  /** What a step asks the scheduler for; its limits come from the docker args. */
  requests?: { cpu: string; memory: string };
  /** Registry path of the images Mediforce builds itself, e.g. `registry.example/team/`. */
  imagePrefix?: string;
  /** Image with `sh` and `nc`, for the init container of a step without network. */
  utilityImage?: string;
}

const CONTAINER_SECURITY: V1SecurityContext = {
  readOnlyRootFilesystem: true,
  allowPrivilegeEscalation: false,
  capabilities: { drop: ['ALL'] },
  seccompProfile: { type: 'RuntimeDefault' },
};

const DEFAULT_REQUESTS = { cpu: '500m', memory: '1Gi' };
const DEFAULT_LIMITS = { cpu: '2', memory: '4Gi' };

const QUANTITY_UNITS: Record<string, number> = {
  '': 1, m: 1e-3, k: 1e3, M: 1e6, G: 1e9, Ki: 1024, Mi: 1024 ** 2, Gi: 1024 ** 3,
};

function quantity(value: string): number {
  const match = /^([\d.]+)([A-Za-z]*)$/.exec(value);
  const unit = match === null ? undefined : QUANTITY_UNITS[match[2]!];
  if (match === null || unit === undefined) throw new Error(`cannot parse quantity "${value}"`);
  return Number(match[1]) * unit;
}

/** The API server rejects a request above its limit, so a small step asks for less. */
function buildResources(parsed: ParsedDockerArgs, config: KubeSpawnConfig): V1ResourceRequirements {
  const limits = { cpu: parsed.cpus ?? DEFAULT_LIMITS.cpu, memory: parsed.memory ?? DEFAULT_LIMITS.memory };
  const wanted = config.requests ?? DEFAULT_REQUESTS;
  const atMost = (request: string, limit: string): string => (quantity(request) > quantity(limit) ? limit : request);
  return {
    limits,
    requests: { cpu: atMost(wanted.cpu, limits.cpu), memory: atMost(wanted.memory, limits.memory) },
  };
}

/** A host bind mount as a `subPath` of the shared volume, so a Job sees only
 *  the directories its step was given and never the volume root. */
function toVolumeMount(mount: BindMount, shared: SharedVolume | undefined): V1VolumeMount {
  if (shared === undefined) {
    throw new KjssMountError(`no shared volume is configured, so ${mount.hostPath} cannot reach the Job`);
  }
  const subPath = relative(shared.rootPath, mount.hostPath);
  if (subPath === '' || subPath.split('/')[0] === '..' || isAbsolute(subPath)) {
    throw new KjssMountError(`${mount.hostPath} is not below the shared volume at ${shared.rootPath}`);
  }
  return { name: 'shared', mountPath: mount.containerPath, subPath, readOnly: mount.readOnly };
}

/** Where a file on this host appears inside the container, through the bind mounts. */
export function containerPathOf(hostFile: string, mounts: readonly BindMount[]): string {
  for (const mount of mounts) {
    const inside = relative(mount.hostPath, hostFile);
    if (inside !== '' && inside.split('/')[0] !== '..') return posix.join(mount.containerPath, inside);
  }
  throw new KjssMountError(`${hostFile} is not visible to the container`);
}

export interface BuildV1JobSpecOptions {
  /** Backstop for a pod that never starts; the strategy times the step itself. */
  startupTimeoutMs: number;
  /** Host path of the file holding the stdin payload. A Job has no attached
   *  stdin, so the command is wrapped to read it from there. */
  stdinFile?: string;
}

export function buildV1JobSpec(
  req: DockerSpawnRequest,
  config: KubeSpawnConfig,
  opts: BuildV1JobSpecOptions,
): V1Job {
  const parsed = parseDockerArgs(req.dockerArgs);
  const mounts = parsed.mounts.map((mount) => toVolumeMount(mount, config.sharedVolume));

  const volumes: V1Volume[] = [{ name: 'tmp', emptyDir: {} }];
  if (mounts.length > 0) {
    volumes.push({ name: 'shared', persistentVolumeClaim: { claimName: config.sharedVolume!.claimName } });
  }

  const args = opts.stdinFile === undefined
    ? parsed.args
    : ['sh', '-c', 'exec "$@" < "$0"', containerPathOf(opts.stdinFile, parsed.mounts), ...parsed.args];

  // Steps run as uid 1000 on a read-only root, so an image's /root is no home.
  const env = parsed.env.some(({ name }) => name === 'HOME')
    ? parsed.env
    : [...parsed.env, { name: 'HOME', value: '/tmp' }];

  const labels = {
    'mediforce.io/run-id': safeLabelValue(req.processInstanceId),
    'mediforce.io/step-id': safeLabelValue(req.stepId),
    'mediforce.io/managed-by': 'agent-runtime',
    // Enforced by the chart's NetworkPolicy: a Job has no `--network none`.
    'mediforce.io/network': parsed.networkDisabled ? 'none' : 'default',
  };

  return {
    apiVersion: 'batch/v1',
    kind: 'Job',
    metadata: { name: safeJobName(req.containerName), namespace: config.namespace, labels },
    spec: {
      activeDeadlineSeconds: Math.ceil((req.timeoutMs + opts.startupTimeoutMs) / 1000) + 30,
      backoffLimit: 0,
      ttlSecondsAfterFinished: 300,
      template: {
        metadata: { labels },
        spec: {
          restartPolicy: 'Never',
          automountServiceAccountToken: false,
          securityContext: {
            runAsNonRoot: true,
            runAsUser: 1000,
            runAsGroup: 1000,
            fsGroup: 1000,
            seccompProfile: { type: 'RuntimeDefault' },
          },
          volumes,
          ...(parsed.networkDisabled ? { initContainers: [awaitIsolationContainer(config)] } : {}),
          containers: [
            {
              name: STEP_CONTAINER_NAME,
              image: resolveImage(parsed.image, config.imagePrefix),
              args: args.length > 0 ? args : undefined,
              env,
              workingDir: parsed.workingDir,
              resources: buildResources(parsed, config),
              securityContext: CONTAINER_SECURITY,
              volumeMounts: [{ name: 'tmp', mountPath: '/tmp' }, ...mounts],
            },
          ],
          ...(config.serviceAccountName !== undefined ? { serviceAccountName: config.serviceAccountName } : {}),
          ...(config.imagePullSecrets !== undefined ? { imagePullSecrets: config.imagePullSecrets } : {}),
        },
      },
    },
  };
}

/** `mediforce-node` and its siblings are built on a Docker host and have no
 *  registry in their name, so a cluster has to be told where they are. */
function resolveImage(image: string, prefix: string | undefined): string {
  return prefix !== undefined && image.startsWith('mediforce-') ? `${prefix}${image}` : image;
}

export const STEP_CONTAINER_NAME = 'step';
export const ISOLATION_CONTAINER_NAME = 'await-isolation';

// A network plugin applies a policy moments after the pod starts, and some never
// do. The API server is the one address every pod can otherwise reach, so the
// step waits until that stops answering, and never starts if it keeps answering.
const AWAIT_ISOLATION = `
blocked=0
for attempt in $(seq 60); do
  if nc -z -w 1 "$KUBERNETES_SERVICE_HOST" "$KUBERNETES_SERVICE_PORT"; then blocked=0; else blocked=$((blocked + 1)); fi
  [ "$blocked" -ge 3 ] && exit 0
  sleep 1
done
exit 1`;

function awaitIsolationContainer(config: KubeSpawnConfig): V1Container {
  return {
    name: ISOLATION_CONTAINER_NAME,
    image: config.utilityImage ?? 'busybox:1.36',
    command: ['sh', '-c', AWAIT_ISOLATION],
    resources: { requests: { cpu: '10m', memory: '16Mi' }, limits: { memory: '64Mi' } },
    securityContext: CONTAINER_SECURITY,
  };
}

/** Host path of a request's stdin file, beside the step's other engine files. */
export function stdinFilePath(req: DockerSpawnRequest): string {
  return join(req.outputDir, '.stdin');
}
