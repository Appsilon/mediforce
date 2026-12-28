import { describe, it, expect } from 'vitest';
import {
  buildV1JobSpec,
  parseDockerArgs,
  safeJobName,
  toKubernetesMemory,
  type KubeSpawnConfig,
} from '../kubernetes-job-spec-builder';
import type { DockerSpawnRequest } from '../docker-spawn-strategy';
import { KjssMountError } from '../kjss-errors';

const ROOT = '/var/lib/mediforce';
const config: KubeSpawnConfig = {
  namespace: 'mediforce',
  sharedVolume: { claimName: 'shared', rootPath: ROOT },
};
const opts = { startupTimeoutMs: 600_000 };

/** The argv `script-container-plugin.ts` builds. */
const scriptArgs = [
  'run', '--rm', '--name', 'script-1', '--memory', '8g', '--cpus', '2',
  '-v', `${ROOT}/tmp/engine:/engine:ro`,
  '-v', `${ROOT}/data/run-1:/workspace`,
  '-v', `${ROOT}/data/run-1/.mediforce/out:/output`,
  '-w', '/workspace',
  '-e', 'RUN_ID=run-1', '-e', 'QUERY=a=b',
  'python:3.12', 'python', '/engine/script.py', '-v',
];

function request(overrides: Partial<DockerSpawnRequest> = {}): DockerSpawnRequest {
  return {
    dockerArgs: scriptArgs,
    stdinPayload: null,
    timeoutMs: 60_000,
    containerName: 'script-1',
    processInstanceId: 'run-1',
    stepId: 'step-1',
    outputDir: `${ROOT}/tmp/engine`,
    logFile: null,
    ...overrides,
  };
}

function container(req = request(), extra = {}) {
  return buildV1JobSpec(req, config, { ...opts, ...extra }).spec!.template.spec!.containers[0]!;
}

function withMount(volume: string): DockerSpawnRequest {
  return request({ dockerArgs: ['run', '-v', volume, 'image'] });
}

describe('parseDockerArgs', () => {
  it('reads image, args, env, mounts and limits, leaving flags after the image to the command', () => {
    const parsed = parseDockerArgs(scriptArgs);
    expect(parsed.image).toBe('python:3.12');
    expect(parsed.args).toEqual(['python', '/engine/script.py', '-v']);
    expect(parsed.env).toEqual([{ name: 'RUN_ID', value: 'run-1' }, { name: 'QUERY', value: 'a=b' }]);
    expect(parsed.mounts).toHaveLength(3);
    expect(parsed).toMatchObject({ memory: '8Gi', cpus: '2', workingDir: '/workspace', networkDisabled: false });
  });

  it('accepts the sandbox flags of a code check', () => {
    const parsed = parseDockerArgs([
      'run', '--rm', '--name', 'check', '--network', 'none', '--cap-drop', 'ALL', '--cap-add', 'DAC_OVERRIDE',
      '--security-opt', 'no-new-privileges', '--pids-limit', '256', '--memory', '2g', '--cpus', '1', 'image', 'cmd',
    ]);
    expect(parsed).toMatchObject({ image: 'image', args: ['cmd'], networkDisabled: true });
  });

  it('refuses a flag it does not know instead of mistaking its value for the image', () => {
    expect(() => parseDockerArgs(['run', '--gpus', 'all', 'image'])).toThrow(/--gpus/);
  });
});

describe('toKubernetesMemory', () => {
  it.each([['8g', '8Gi'], ['512m', '512Mi'], ['64k', '64Ki'], ['1024', '1024']])('%s → %s', (docker, kubernetes) => {
    expect(toKubernetesMemory(docker)).toBe(kubernetes);
  });
});

describe('safeJobName', () => {
  it('lowercases, replaces invalid characters and trims the ends', () => {
    expect(safeJobName('-My_Step.1-')).toBe('my-step-1');
  });

  it('shortens to 63 characters with a hash that keeps names distinct', () => {
    const first = safeJobName(`${'a'.repeat(80)}1`);
    expect(first).toHaveLength(63);
    expect(first).not.toBe(safeJobName(`${'a'.repeat(80)}2`));
  });
});

describe('buildV1JobSpec', () => {
  it('mounts each bind mount as a subPath of the shared volume', () => {
    expect(container().volumeMounts).toEqual([
      { name: 'tmp', mountPath: '/tmp' },
      { name: 'shared', mountPath: '/engine', subPath: 'tmp/engine', readOnly: true },
      { name: 'shared', mountPath: '/workspace', subPath: 'data/run-1', readOnly: false },
      { name: 'shared', mountPath: '/output', subPath: 'data/run-1/.mediforce/out', readOnly: false },
    ]);
  });

  it.each([
    ['outside the volume', '/etc:/data'],
    ['a sibling sharing its prefix', `${ROOT}-other/x:/data`],
    ['above it through ..', `${ROOT}/../x:/data`],
    ['the volume root, which holds every run', `${ROOT}:/data`],
  ])('refuses a mount that is %s', (_case, volume) => {
    expect(() => buildV1JobSpec(withMount(volume), config, opts)).toThrow(KjssMountError);
  });

  it('refuses mounts when no shared volume is configured', () => {
    expect(() => buildV1JobSpec(request(), { namespace: 'mediforce' }, opts)).toThrow(KjssMountError);
  });

  it('passes the command as args so the image ENTRYPOINT still runs, as docker does', () => {
    expect(container().command).toBeUndefined();
    expect(container().args).toEqual(['python', '/engine/script.py', '-v']);
  });

  it.each([
    ['mediforce-node:latest', 'registry.example/team/mediforce-node:latest'],
    ['python:3.12-slim', 'python:3.12-slim'],
    ['other.example/mediforce-node:1', 'other.example/mediforce-node:1'],
  ])('looks for the images Mediforce builds itself under the configured prefix: %s', (image, expected) => {
    const prefixed = { ...config, imagePrefix: 'registry.example/team/' };
    const spec = buildV1JobSpec(request({ dockerArgs: ['run', image] }), prefixed, opts);
    expect(spec.spec!.template.spec!.containers[0]!.image).toBe(expected);
  });

  it('redirects stdin from its file as the container sees it', () => {
    expect(container(request(), { stdinFile: `${ROOT}/tmp/engine/.stdin` }).args).toEqual([
      'sh', '-c', 'exec "$@" < "$0"', '/engine/.stdin', 'python', '/engine/script.py', '-v',
    ]);
  });

  it('takes limits from the docker args and never requests more than the limit', () => {
    expect(container().resources).toEqual({
      limits: { cpu: '2', memory: '8Gi' }, requests: { cpu: '500m', memory: '1Gi' },
    });
    const small = request({ dockerArgs: ['run', '--memory', '256m', '--cpus', '0.25', 'image'] });
    expect(container(small).resources).toEqual({
      limits: { cpu: '0.25', memory: '256Mi' }, requests: { cpu: '0.25', memory: '256Mi' },
    });
  });

  it('points HOME at the writable /tmp unless the step sets it', () => {
    expect(container().env).toContainEqual({ name: 'HOME', value: '/tmp' });
    const own = request({ dockerArgs: ['run', '-e', 'HOME=/engine', 'image'] });
    expect(container(own).env).toEqual([{ name: 'HOME', value: '/engine' }]);
  });

  it('labels a step without network for the NetworkPolicy, and holds it until the policy applies', () => {
    const isolated = request({ dockerArgs: ['run', '--network', 'none', 'image'] });
    const { template } = buildV1JobSpec(isolated, { ...config, utilityImage: 'mirror/busybox:1' }, opts).spec!;
    expect(template.metadata!.labels).toMatchObject({ 'mediforce.io/network': 'none' });
    expect(template.spec!.initContainers).toMatchObject([{ name: 'await-isolation', image: 'mirror/busybox:1' }]);
  });

  it('starts a step with a network straight away', () => {
    const { template } = buildV1JobSpec(request(), config, opts).spec!;
    expect(template.metadata!.labels).toMatchObject({ 'mediforce.io/network': 'default' });
    expect(template.spec!.initContainers).toBeUndefined();
  });

  it('runs unprivileged, without an API token, on a read-only root', () => {
    const pod = buildV1JobSpec(request(), config, opts).spec!.template.spec!;
    expect(pod.automountServiceAccountToken).toBe(false);
    expect(pod.securityContext).toMatchObject({ runAsNonRoot: true, runAsUser: 1000 });
    expect(pod.containers[0]!.securityContext).toMatchObject({
      readOnlyRootFilesystem: true, allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'] },
    });
  });

  it('leaves time to start on top of the step timeout', () => {
    expect(buildV1JobSpec(request(), config, opts).spec!.activeDeadlineSeconds).toBe(60 + 600 + 30);
  });
});
