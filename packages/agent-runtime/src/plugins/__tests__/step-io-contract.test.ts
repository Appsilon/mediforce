/**
 * The `/output` handoff contract (ADR-0030), from both sides: every container
 * plugin seeds an `input.json` the container side can read with
 * `StepInputFileSchema`, and reads back a `result.json` written in the shape
 * `StepResultFileSchema` accepts. The plugin list comes from the built-in
 * registry, so a newly registered container plugin without a fixture below
 * fails this file by name instead of going untested.
 */
import { EventEmitter } from 'node:events';
import { Readable, Writable } from 'node:stream';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ChildProcess } from 'node:child_process';
import type { z } from 'zod';
import type { AgentContext, WorkflowAgentContext, EmitFn, EmitPayload } from '../../interfaces/step-executor-plugin';
import type { StepExecutorPlugin } from '../../interfaces/step-executor-plugin';
import type { ProcessConfig } from '@mediforce/platform-core';
import { buildWorkflowDefinition } from '@mediforce/platform-core/testing';
import { registerBuiltInPlugins } from '../../runner/built-in-plugins';
import { PluginRegistry } from '../../runner/plugin-registry';
import { ContainerPlugin } from '../container-plugin';
import { ClaudeCodeAgentPlugin } from '../claude-code-agent-plugin';
import { OpenCodeAgentPlugin } from '../opencode-agent-plugin';
import { ScriptContainerPlugin } from '../script-container-plugin';
import { createFakeWorkspaceManager } from './helpers/fake-workspace-manager';
import {
  INPUT_FILE_NAME,
  RESULT_FILE_NAME,
  StepResultFileSchema,
  readStepInputFile,
  readStepResultFile,
  writeStepInputFile,
  writeStepResultFile,
  type StepInputFile,
} from '../../workspace/step-io-files';

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return { ...actual, spawn: vi.fn() };
});

vi.mock('@mediforce/container-worker', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@mediforce/container-worker')>();
  return { ...actual, removeStaleContainer: vi.fn().mockResolvedValue(undefined) };
});

import { spawn } from 'node:child_process';
const spawnMock = vi.mocked(spawn);

/** What a well-behaved container writes: typed by the schema's input side. */
const WRITTEN_RESULT: z.input<typeof StepResultFileSchema> = {
  verdict: 'approve',
  findings: [{ id: 'AE-1', grade: 3 }],
  confidence: 0.9,
  confidence_rationale: 'Every finding cites its source row.',
};

const STEP_INPUT: StepInputFile = {
  study: 'CDISCPILOT01',
  steps: { extract: { subjects: 254 } },
};

let seenByContainer: StepInputFile | null = null;

/** A fake container on the other side of `/output`: reads input.json through
 *  the schema, writes `written` as result.json, then ends the CLI's stream with `stdoutLine`. */
function fakeContainer(stdoutLine: string, written: Record<string, unknown> = WRITTEN_RESULT): void {
  spawnMock.mockImplementation((_cmd: string, args?: readonly string[]) => {
    const child = new EventEmitter() as ChildProcess;
    Object.assign(child, {
      stdout: new Readable({ read() {} }),
      stderr: new Readable({ read() {} }),
      stdin: new Writable({ write(_chunk, _enc, cb) { cb(); } }),
      pid: 4242,
      killed: false,
      kill: vi.fn(),
    });
    const outputMount = (args ?? []).find((arg) => arg.endsWith(':/output'));
    const outputDir = outputMount === undefined ? '' : outputMount.slice(0, -':/output'.length);
    setTimeout(() => {
      void readStepInputFile(outputDir)
        .then((input) => { seenByContainer = input; })
        .catch(() => { seenByContainer = null; })
        .then(() => writeFile(join(outputDir, RESULT_FILE_NAME), JSON.stringify(written)))
        .finally(() => {
          if (stdoutLine.length > 0) (child.stdout as Readable).push(`${stdoutLine}\n`);
          (child.stdout as Readable).push(null);
          (child.stderr as Readable).push(null);
          child.emit('close', 0, null);
        });
    }, 10);
    return child;
  });
}

function agentContext(pluginId: string): WorkflowAgentContext {
  const step = {
    id: 'review',
    name: 'Review',
    type: 'creation' as const,
    executor: 'agent' as const,
    plugin: pluginId,
    agent: { prompt: 'Review the findings.', image: 'mediforce-golden-image' },
  };
  return {
    stepId: 'review',
    processInstanceId: 'pi-contract',
    runNamespace: 'acme',
    definitionVersion: '1',
    stepInput: STEP_INPUT,
    autonomyLevel: 'L4',
    workflowDefinition: buildWorkflowDefinition({ name: 'contract', version: 1, namespace: 'acme', steps: [step], transitions: [] }),
    step,
    llm: { complete: vi.fn() },
    getPreviousStepOutputs: vi.fn().mockResolvedValue({}),
  };
}

function scriptContext(): AgentContext {
  return {
    stepId: 'review',
    processInstanceId: 'pi-contract',
    definitionVersion: '1',
    stepInput: STEP_INPUT,
    autonomyLevel: 'L0',
    config: {
      processName: 'contract',
      configName: 'default',
      configVersion: '1',
      stepConfigs: [{
        stepId: 'review',
        executorType: 'script',
        plugin: 'script-container',
        agentConfig: { image: 'mediforce-python:latest', command: 'python /scripts/review.py' },
      }],
    } satisfies ProcessConfig,
    llm: { complete: vi.fn() },
    getPreviousStepOutputs: vi.fn().mockResolvedValue({}),
  };
}

interface HandoffFixture {
  /** The last stdout line the plugin's CLI stream ends with. */
  stdoutLine: string;
  create: () => StepExecutorPlugin;
  context: () => AgentContext | WorkflowAgentContext;
  /** A script reports no confidence of its own, so its result keeps the reserved keys. */
  expectedResult: Record<string, unknown>;
}

/** One entry per registered container plugin: each CLI streams a different
 *  stdout format, so the round trip can't be driven generically. */
const handoffFixtures: Record<string, HandoffFixture> = {
  'claude-code-agent': {
    stdoutLine: JSON.stringify({ type: 'result', subtype: 'success', result: 'done' }),
    create: () => new ClaudeCodeAgentPlugin({ workspaceManager: createFakeWorkspaceManager() }),
    context: () => agentContext('claude-code-agent'),
    expectedResult: StepResultFileSchema.parse(WRITTEN_RESULT).result,
  },
  'opencode-agent': {
    stdoutLine: JSON.stringify({ type: 'text', part: { type: 'text', text: 'done' } }),
    create: () => new OpenCodeAgentPlugin({ workspaceManager: createFakeWorkspaceManager() }),
    context: () => agentContext('opencode-agent'),
    expectedResult: StepResultFileSchema.parse(WRITTEN_RESULT).result,
  },
  'script-container': {
    stdoutLine: '',
    create: () => new ScriptContainerPlugin({ workspaceManager: createFakeWorkspaceManager() }),
    context: scriptContext,
    expectedResult: WRITTEN_RESULT,
  },
};

function registeredContainerPluginIds(registry: PluginRegistry): string[] {
  return registry.names().filter((name) => registry.get(name) instanceof ContainerPlugin);
}

function missingFixtures(registry: PluginRegistry): string[] {
  return registeredContainerPluginIds(registry).filter((pluginId) => handoffFixtures[pluginId] === undefined);
}

const builtInRegistry = new PluginRegistry();
registerBuiltInPlugins(builtInRegistry, { mockAgent: false });
const containerPluginIds = registeredContainerPluginIds(builtInRegistry);

describe('the handoff contract covers every registered container plugin', () => {
  it('finds the container plugins in the registry and leaves out the rest', () => {
    expect(containerPluginIds).toEqual(expect.arrayContaining(['claude-code-agent', 'script-container']));
    expect(builtInRegistry.names()).toEqual(expect.arrayContaining(['databricks-job', 'databricks-sql']));
    expect(containerPluginIds).not.toContain('databricks-job');
    expect(containerPluginIds).not.toContain('databricks-sql');
  });

  it('leaves out claude-code-agent when MOCK_AGENT swaps in the mock', () => {
    const mockRegistry = new PluginRegistry();
    registerBuiltInPlugins(mockRegistry, { mockAgent: true });
    expect(registeredContainerPluginIds(mockRegistry)).not.toContain('claude-code-agent');
  });

  it('has a handoff fixture for every registered container plugin', () => {
    expect(missingFixtures(builtInRegistry), 'container plugins with no handoff fixture in step-io-contract.test.ts').toEqual([]);
  });

  it('names a registered container plugin that has no fixture', () => {
    class UnfixturedContainerPlugin extends ScriptContainerPlugin {}
    const registry = new PluginRegistry();
    registry.register('script-container', () => new ScriptContainerPlugin());
    registry.register('unfixtured-container', () => new UnfixturedContainerPlugin());
    expect(missingFixtures(registry)).toEqual(['unfixtured-container']);
  });
});

const containerPlugins = containerPluginIds
  .filter((pluginId) => handoffFixtures[pluginId] !== undefined)
  .map((pluginId) => ({ pluginId, ...handoffFixtures[pluginId] }));

describe.each(containerPlugins)('the /output handoff of a $pluginId step', ({ stdoutLine, create, context, expectedResult }) => {
  beforeEach(() => {
    spawnMock.mockReset();
    seenByContainer = null;
  });

  it('seeds an input.json the container reads as the step input, and emits the result.json it wrote', async () => {
    const plugin = create();
    await plugin.initialize(context());
    fakeContainer(stdoutLine);
    const events: EmitPayload[] = [];
    const emit: EmitFn = async (event) => { events.push(event); };

    await plugin.run(emit);

    expect(seenByContainer).toEqual(STEP_INPUT);
    const resultEvent = events.find((event) => event.type === 'result');
    expect((resultEvent?.payload as { result: unknown }).result).toEqual(expectedResult);
  });
});

describe('the result of a script-container step', () => {
  beforeEach(() => {
    spawnMock.mockReset();
  });

  it.each([
    ['a wrong-typed confidence', { confidence: 'high', rows: 3 }],
    ['a valid confidence ahead of other keys', { confidence: 0.9, confidence_rationale: 7, rows: 3 }],
  ])('is the result.json it wrote, untransformed and in key order, with %s', async (_label, written) => {
    const plugin = new ScriptContainerPlugin({ workspaceManager: createFakeWorkspaceManager() });
    await plugin.initialize(scriptContext());
    fakeContainer('', written);
    const events: EmitPayload[] = [];

    await plugin.run(async (event) => { events.push(event); });

    const resultEvent = events.find((event) => event.type === 'result');
    expect(JSON.stringify((resultEvent?.payload as { result: unknown }).result)).toBe(JSON.stringify(written));
  });
});

describe('the step I/O file helpers', () => {
  let dir: string;

  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'step-io-')); });
  afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

  it('round-trip result.json: what the engine writes back is what the next read returns', async () => {
    const file = StepResultFileSchema.parse(WRITTEN_RESULT);
    await writeStepResultFile(dir, file);
    expect(await readStepResultFile(dir)).toEqual(file);
  });

  it('round-trip input.json', async () => {
    await writeStepInputFile(dir, STEP_INPUT);
    expect(await readStepInputFile(dir)).toEqual(STEP_INPUT);
  });

  it('still writes an input.json that breaks the schema, and warns with the issues', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const mismatched = { study: 'CDISCPILOT01', files: [{ downloadUrl: '/x' }] } as unknown as StepInputFile;

    await writeStepInputFile(dir, mismatched);

    expect(JSON.parse(await readFile(join(dir, INPUT_FILE_NAME), 'utf-8'))).toEqual(mismatched);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain(INPUT_FILE_NAME);
    expect(JSON.stringify(warn.mock.calls[0])).toContain('files');
    warn.mockRestore();
  });
});
