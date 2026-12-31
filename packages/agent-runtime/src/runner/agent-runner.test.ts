import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentRunner } from './agent-runner';
import {
  InMemoryProcessInstanceRepository,
  InMemoryAuditRepository,
  InMemoryAgentRunRepository,
  InMemoryAgentTrajectoryRepository,
  type WorkflowStep,
} from '@mediforce/platform-core';
import { buildWorkflowDefinition } from '@mediforce/platform-core/testing';
import { InMemoryAgentEventLog } from '../testing/index';
import { NoopLlmClient } from '../testing/index';
import type {
  AgentOutputGate,
  LlmClient,
  StepExecutorPlugin,
  AgentContext,
  EmitFn,
  WorkflowAgentContext,
} from '../interfaces/step-executor-plugin';
import type {
  StepConfig,
  ProcessConfig,
  AgentOutputEnvelope,
} from '@mediforce/platform-core';
import { MockAgentPlugin } from '../plugins/mock-agent-plugin';
import { trace } from '@opentelemetry/api';
import { RecordingTracerProvider } from '../testing/index';

// --- Test helpers ---

function makeProcessConfig(stepConfigs: StepConfig[] = []): ProcessConfig {
  return {
    processName: 'test-process',
    configName: 'all-human',
    configVersion: '1',
    stepConfigs,
  };
}

function makeContext(overrides: Partial<AgentContext> = {}): AgentContext {
  return {
    stepId: 'step-1',
    processInstanceId: 'instance-1',
    definitionVersion: '1.0.0',
    stepInput: { patientId: 'P001' },
    autonomyLevel: 'L4',
    config: makeProcessConfig(),
    llm: new NoopLlmClient(),
    getPreviousStepOutputs: async () => ({}),
    ...overrides,
  };
}

function makeStepConfig(overrides: Partial<StepConfig> = {}): StepConfig {
  return {
    stepId: 'step-1',
    executorType: 'agent',
    plugin: 'test-plugin',
    model: 'anthropic/claude-sonnet-4',
    ...overrides,
  };
}

function makeWorkflowContext(overrides: Partial<WorkflowAgentContext> = {}): WorkflowAgentContext {
  const step: WorkflowStep = {
    id: 'step-1',
    name: 'Review output',
    type: 'review',
    executor: 'agent',
    plugin: 'test-plugin',
    agent: {
      model: 'anthropic/claude-sonnet-4',
    },
  };

  return {
    stepId: 'step-1',
    processInstanceId: 'instance-1',
    runNamespace: 'acme-trials',
    definitionVersion: '7',
    stepInput: { patientId: 'P001' },
    autonomyLevel: 'L4',
    workflowDefinition: buildWorkflowDefinition({
      name: 'Protocol Review',
      version: 7,
      namespace: 'acme-trials',
      steps: [step],
      transitions: [],
    }),
    step,
    llm: new NoopLlmClient(),
    getPreviousStepOutputs: async () => ({}),
    ...overrides,
  };
}

function makeValidEnvelope(overrides: Partial<AgentOutputEnvelope> = {}): AgentOutputEnvelope {
  return {
    confidence: 0.9,
    reasoning_summary: 'Analyzed patient data and found normal ranges.',
    reasoning_chain: ['Step 1: load data', 'Step 2: analyze', 'Step 3: conclude'],
    annotations: [],
    model: 'anthropic/claude-sonnet-4',
    duration_ms: 500,
    result: { recommendation: 'continue_monitoring' },
    ...overrides,
  };
}

/** Simple plugin that emits events synchronously then resolves */
function makeSuccessPlugin(envelope: AgentOutputEnvelope): StepExecutorPlugin {
  return {
    initialize: async (_context: AgentContext) => {},
    run: async (emit: EmitFn) => {
      await emit({
        type: 'status',
        payload: { message: 'Starting analysis' },
        timestamp: new Date().toISOString(),
      });
      await emit({
        type: 'result',
        payload: envelope,
        timestamp: new Date().toISOString(),
      });
    },
  };
}

/** Plugin that emits status events before a slow result (for timeout test) */
function makeSlowPlugin(delayMs: number, envelope: AgentOutputEnvelope): StepExecutorPlugin {
  return {
    initialize: async (_context: AgentContext) => {},
    run: async (emit: EmitFn) => {
      await emit({
        type: 'status',
        payload: { message: 'Starting long analysis' },
        timestamp: new Date().toISOString(),
      });
      await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
      await emit({
        type: 'result',
        payload: envelope,
        timestamp: new Date().toISOString(),
      });
    },
  };
}

/** Plugin that emits an invalid result payload */
function makeInvalidEnvelopePlugin(): StepExecutorPlugin {
  return {
    initialize: async (_context: AgentContext) => {},
    run: async (emit: EmitFn) => {
      await emit({
        type: 'result',
        payload: { invalid: 'missing required fields' },
        timestamp: new Date().toISOString(),
      });
    },
  };
}

/** Plugin that emits multiple events before result */
function makeMultiEventPlugin(envelope: AgentOutputEnvelope): StepExecutorPlugin {
  return {
    initialize: async (_context: AgentContext) => {},
    run: async (emit: EmitFn) => {
      await emit({ type: 'status', payload: { stage: 1 }, timestamp: new Date().toISOString() });
      await emit({ type: 'status', payload: { stage: 2 }, timestamp: new Date().toISOString() });
      await emit({
        type: 'annotation',
        payload: {
          id: crypto.randomUUID(),
          content: 'Relevant observation',
          timestamp: new Date().toISOString(),
        },
        timestamp: new Date().toISOString(),
      });
      await emit({
        type: 'result',
        payload: envelope,
        timestamp: new Date().toISOString(),
      });
    },
  };
}

async function createTestInstance(instanceRepository: InMemoryProcessInstanceRepository) {
  await instanceRepository.create({
    id: 'instance-1',
    definitionName: 'test-process',
    definitionVersion: '1.0.0',
    configName: 'all-human',
    configVersion: '1',
    status: 'running',
    currentStepId: 'step-1',
    variables: {},
    triggerType: 'manual',
    triggerPayload: {},
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    createdBy: 'user-1',
    pauseReason: null,
    error: null,
    assignedRoles: [],
    deleted: false,
    archived: false,
    dryRun: false,
  });
}

describe('AgentRunner', () => {
  let instanceRepository: InMemoryProcessInstanceRepository;
  let auditRepository: InMemoryAuditRepository;
  let eventLog: InMemoryAgentEventLog;
  let runner: AgentRunner;

  beforeEach(async () => {
    instanceRepository = new InMemoryProcessInstanceRepository();
    auditRepository = new InMemoryAuditRepository();
    eventLog = new InMemoryAgentEventLog();
    runner = new AgentRunner(instanceRepository, auditRepository, eventLog);
    await createTestInstance(instanceRepository);
  });

  afterEach(() => {
    trace.disable();
  });

  // --- Test 1: Successful L4 (Autopilot) run ---
  it('L4 Autopilot: completes run, applies to workflow, appends audit event', async () => {
    const envelope = makeValidEnvelope();
    const plugin = makeSuccessPlugin(envelope);
    const context = makeContext({ autonomyLevel: 'L4' });
    const stepConfig = makeStepConfig();

    const result = await runner.run(plugin, context, stepConfig);

    expect(result.status).toBe('completed');
    expect(result.appliedToWorkflow).toBe(true);
    expect(result.envelope).toMatchObject({ confidence: 0.9 });
    expect(result.fallbackReason).toBeNull();

    // Audit event should be appended
    const audits = auditRepository.getAll();
    expect(audits).toHaveLength(1);
    expect(audits[0].actorType).toBe('agent');
  });

  it('runWithWorkflowStep emits an OpenTelemetry root span with workflow correlation attributes', async () => {
    const tracerProvider = new RecordingTracerProvider();
    trace.setGlobalTracerProvider(tracerProvider);

    const envelope = makeValidEnvelope();
    const plugin = makeSuccessPlugin(envelope);
    const context = makeWorkflowContext();

    const result = await runner.runWithWorkflowStep(plugin, context);

    expect(result.status).toBe('completed');

    const span = tracerProvider.spans[0];
    expect(span.name).toBe('mediforce.agent.run');
    expect(span.attributes['mediforce.agent_run.id']).toEqual(expect.any(String));
    expect(span.attributes['mediforce.process_instance.id']).toBe('instance-1');
    expect(span.attributes['mediforce.namespace']).toBe('acme-trials');
    expect(span.attributes['mediforce.workflow.name']).toBe('Protocol Review');
    expect(span.attributes['mediforce.workflow.version']).toBe(7);
    expect(span.attributes['mediforce.workflow.step_id']).toBe('step-1');
    expect(span.attributes['gen_ai.request.model']).toBe('anthropic/claude-sonnet-4');
    expect(span.attributes['openinference.span.kind']).toBe('AGENT');
    expect(span.ended).toBe(true);
  });

  it('records the span it ran under on the Agent Run, and none without a tracer provider', async () => {
    const agentRunRepo = new InMemoryAgentRunRepository();
    const tracedRunner = new AgentRunner(instanceRepository, auditRepository, eventLog, agentRunRepo);

    await tracedRunner.runWithWorkflowStep(makeSuccessPlugin(makeValidEnvelope()), makeWorkflowContext());
    trace.setGlobalTracerProvider(new RecordingTracerProvider());
    await tracedRunner.runWithWorkflowStep(makeSuccessPlugin(makeValidEnvelope()), makeWorkflowContext());

    const traces = (await agentRunRepo.getByInstanceId('instance-1')).map((agentRun) => agentRun.trace);
    expect(traces).toHaveLength(2);
    expect(traces).toContainEqual(null);
    expect(traces).toContainEqual({ traceId: '1'.repeat(32), spanId: '2'.repeat(16) });
  });

  it('does not record run input/output on the span by default (content capture off)', async () => {
    const tracerProvider = new RecordingTracerProvider();
    trace.setGlobalTracerProvider(tracerProvider);

    const plugin = makeSuccessPlugin(makeValidEnvelope());
    await runner.runWithWorkflowStep(plugin, makeWorkflowContext());

    const span = tracerProvider.spans[0];
    expect(span.attributes['input.value']).toBeUndefined();
    expect(span.attributes['output.value']).toBeUndefined();
  });

  it('records run input/output on the span when content capture is enabled', async () => {
    const tracerProvider = new RecordingTracerProvider();
    trace.setGlobalTracerProvider(tracerProvider);

    const capturingRunner = new AgentRunner(
      instanceRepository,
      auditRepository,
      eventLog,
      undefined,
      { captureContent: true },
    );
    const plugin = makeSuccessPlugin(makeValidEnvelope());
    await capturingRunner.runWithWorkflowStep(plugin, makeWorkflowContext());

    const span = tracerProvider.spans[0];
    expect(span.attributes['input.value']).toBe(JSON.stringify({ patientId: 'P001' }));
    expect(span.attributes['output.value']).toBe(
      JSON.stringify({ recommendation: 'continue_monitoring' }),
    );
    expect(span.attributes['output.mime_type']).toBe('application/json');
  });

  // --- Test 2: L0 (Silent Observer) — output not surfaced ---
  it('L0 Silent Observer: completes run, output NOT applied to workflow', async () => {
    const envelope = makeValidEnvelope();
    const plugin = makeSuccessPlugin(envelope);
    const context = makeContext({ autonomyLevel: 'L0' });
    const stepConfig = makeStepConfig();

    const result = await runner.run(plugin, context, stepConfig);

    expect(result.status).toBe('completed');
    expect(result.appliedToWorkflow).toBe(false);
    expect(result.fallbackReason).toBeNull();

    // Audit event still appended
    expect(auditRepository.getAll()).toHaveLength(1);
  });

  // --- Test 3: L1 (Shadow) — result stored as shadow_result event ---
  it('L1 Shadow: result stored as shadow_result event in event log, not applied to workflow', async () => {
    const envelope = makeValidEnvelope();
    const plugin = makeSuccessPlugin(envelope);
    const context = makeContext({ autonomyLevel: 'L1' });
    const stepConfig = makeStepConfig();

    const result = await runner.run(plugin, context, stepConfig);

    expect(result.status).toBe('completed');
    expect(result.appliedToWorkflow).toBe(false);

    // Event log should contain a shadow_result event
    const events = eventLog.getEvents('instance-1', 'step-1');
    const shadowEvent = events.find((e) => e.type === 'shadow_result');
    expect(shadowEvent).toBeDefined();
  });

  // --- Test 4: L2 (Annotator) — annotations visible, no recommendation surfaced ---
  it('L2 Annotator: annotations in event log, result not applied to workflow', async () => {
    const envelope = makeValidEnvelope({
      annotations: [
        { id: crypto.randomUUID(), content: 'High risk flag', timestamp: new Date().toISOString() },
      ],
    });
    const plugin = makeSuccessPlugin(envelope);
    const context = makeContext({ autonomyLevel: 'L2' });
    const stepConfig = makeStepConfig();

    const result = await runner.run(plugin, context, stepConfig);

    expect(result.status).toBe('completed');
    expect(result.appliedToWorkflow).toBe(false);

    // Events (status + result) in event log
    const events = eventLog.getEvents('instance-1', 'step-1');
    expect(events.length).toBeGreaterThanOrEqual(1);
  });

  // --- Test 5: L3 (Advisor) — instance paused awaiting approval ---
  it('L3 Advisor: instance paused with awaiting_agent_approval, AgentRunResult.status paused', async () => {
    const envelope = makeValidEnvelope();
    const plugin = makeSuccessPlugin(envelope);
    const context = makeContext({ autonomyLevel: 'L3' });
    const stepConfig = makeStepConfig();

    const result = await runner.run(plugin, context, stepConfig);

    expect(result.status).toBe('paused');
    expect(result.appliedToWorkflow).toBe(false);

    // Instance must be paused with correct pauseReason BEFORE returning
    const instance = await instanceRepository.getById('instance-1');
    expect(instance?.status).toBe('paused');
    expect(instance?.pauseReason).toBe('awaiting_agent_approval');
  });

  // --- Test 6: Timeout triggers fallback ---
  it('Timeout: triggers fallback when plugin exceeds timeout', async () => {
    const envelope = makeValidEnvelope();
    // 100ms delay, 0.0001 minute timeout (6ms)
    const plugin = makeSlowPlugin(100, envelope);
    const context = makeContext({ autonomyLevel: 'L4' });
    const stepConfig = makeStepConfig({
      timeoutMinutes: 0.0001, // ~6ms
    });

    const result = await runner.run(plugin, context, stepConfig);

    // Should have triggered fallback
    expect(result.fallbackReason).toBe('timeout');
    expect(result.status).toBe('escalated');
  }, 5000);

  // --- Test 8: Invalid result envelope triggers error fallback ---
  it('Invalid envelope: triggers error fallback when result payload fails schema validation', async () => {
    const plugin = makeInvalidEnvelopePlugin();
    const context = makeContext({ autonomyLevel: 'L4' });
    const stepConfig = makeStepConfig();

    const result = await runner.run(plugin, context, stepConfig);

    expect(result.fallbackReason).toBe('error');
    expect(result.status).toBe('escalated');
  });

  // --- Test 9: Audit event fields (COMP-05) ---
  it('Audit event contains all COMP-05 required fields after successful run', async () => {
    const envelope = makeValidEnvelope();
    const plugin = makeSuccessPlugin(envelope);
    const context = makeContext({ autonomyLevel: 'L4' });
    const stepConfig = makeStepConfig({ model: 'anthropic/claude-sonnet-4' });

    await runner.run(plugin, context, stepConfig);

    const audits = auditRepository.getAll();
    expect(audits).toHaveLength(1);

    const audit = audits[0];
    expect(audit.actorType).toBe('agent');
    expect(audit.actorRole).toBe('L4');
    expect(audit.inputSnapshot).toMatchObject({
      stepInput: expect.any(Object),
      autonomyLevel: 'L4',
      model: 'anthropic/claude-sonnet-4',
    });
    expect(audit.outputSnapshot).toMatchObject({
      confidence: expect.any(Number),
      duration_ms: expect.any(Number),
      reasoning_summary: expect.any(String),
    });
  });

  // --- Test 10: Plugin emitting multiple events before result ---
  it('Multi-event plugin: all events in event log (2 status + 1 annotation + 1 result)', async () => {
    const envelope = makeValidEnvelope();
    const plugin = makeMultiEventPlugin(envelope);
    const context = makeContext({ autonomyLevel: 'L4' });
    const stepConfig = makeStepConfig();

    const result = await runner.run(plugin, context, stepConfig);

    expect(result.status).toBe('completed');

    const events = eventLog.getEvents('instance-1', 'step-1');
    expect(events).toHaveLength(4); // 2 status + 1 annotation + 1 result

    const resultEvent = events.find((e) => e.type === 'result');
    expect(resultEvent).toBeDefined();
  });

  // --- Audit on fallback ---
  it('Audit event is appended even on fallback (error case)', async () => {
    const plugin = makeInvalidEnvelopePlugin();
    const context = makeContext({ autonomyLevel: 'L4' });
    const stepConfig = makeStepConfig();

    await runner.run(plugin, context, stepConfig);

    expect(auditRepository.getAll()).toHaveLength(1);
    expect(auditRepository.getAll()[0].actorType).toBe('agent');
  });

  // --- Plugin throws a raw Error ---

  it('plugin throw: fallbackReason is error, instance paused with agent_escalated', async () => {
    const plugin: StepExecutorPlugin = {
      initialize: async () => {},
      run: async () => { throw new Error('LLM API key invalid'); },
    };
    const context = makeContext({ autonomyLevel: 'L2' });
    const stepConfig = makeStepConfig();

    const result = await runner.run(plugin, context, stepConfig);

    expect(result.status).toBe('escalated');
    expect(result.fallbackReason).toBe('error');
    expect(result.envelope).toBeNull();

    const instance = await instanceRepository.getById('instance-1');
    expect(instance?.status).toBe('paused');
    expect(instance?.pauseReason).toBe('agent_escalated');
  });

  it('plugin throw: error message is captured in audit outputSnapshot', async () => {
    const plugin: StepExecutorPlugin = {
      initialize: async () => {},
      run: async () => { throw new Error('OpenRouter 401 Unauthorized'); },
    };
    const context = makeContext({ autonomyLevel: 'L2' });
    const stepConfig = makeStepConfig();

    await runner.run(plugin, context, stepConfig);

    const audits = auditRepository.getAll();
    expect(audits).toHaveLength(1);
    expect(audits[0].outputSnapshot).toMatchObject({
      status: 'escalated',
      error: 'OpenRouter 401 Unauthorized',
    });
  });

  it('plugin throw after partial work: partial events preserved in event log', async () => {
    const plugin: StepExecutorPlugin = {
      initialize: async () => {},
      run: async (emit: EmitFn) => {
        await emit({ type: 'status', payload: 'Starting...', timestamp: new Date().toISOString() });
        throw new Error('Firestore unavailable');
      },
    };
    const context = makeContext({ autonomyLevel: 'L4' });
    const stepConfig = makeStepConfig();

    const result = await runner.run(plugin, context, stepConfig);

    expect(result.fallbackReason).toBe('error');
    const events = eventLog.getEvents('instance-1', 'step-1');
    expect(events.some((e) => e.type === 'status')).toBe(true);
  });

  it('plugin throw: audit event written even when no result emitted', async () => {
    const plugin: StepExecutorPlugin = {
      initialize: async () => {},
      run: async () => { throw new TypeError('Cannot read properties of undefined'); },
    };
    const context = makeContext({ autonomyLevel: 'L4' });
    const stepConfig = makeStepConfig();

    await runner.run(plugin, context, stepConfig);

    expect(auditRepository.getAll()).toHaveLength(1);
    expect(auditRepository.getAll()[0].action).toBe('agent.run');
  });

  // --- executorType/reviewerType top-level audit fields ---

  it('audit event includes executorType=agent and reviewerType=none for L4', async () => {
    const envelope = makeValidEnvelope();
    const plugin = makeSuccessPlugin(envelope);
    const context = makeContext({ autonomyLevel: 'L4' });
    const stepConfig = makeStepConfig();

    await runner.run(plugin, context, stepConfig);

    const audits = auditRepository.getAll();
    expect(audits[0]).toMatchObject({
      executorType: 'agent',
      reviewerType: 'none',
    });
  });

  it('audit event includes executorType=agent and reviewerType=human for L3 (default)', async () => {
    const envelope = makeValidEnvelope();
    const plugin = makeSuccessPlugin(envelope);
    const context = makeContext({ autonomyLevel: 'L3' });
    const stepConfig = makeStepConfig();

    await runner.run(plugin, context, stepConfig);

    const audits = auditRepository.getAll();
    expect(audits[0]).toMatchObject({
      executorType: 'agent',
      reviewerType: 'human',
    });
  });

  it('audit event includes reviewerType=agent when stepConfig.reviewerType=agent', async () => {
    const envelope = makeValidEnvelope();
    const plugin = makeSuccessPlugin(envelope);
    const context = makeContext({ autonomyLevel: 'L3' });
    const stepConfig = makeStepConfig({ reviewerType: 'agent', reviewerPlugin: 'my-reviewer' });

    await runner.run(plugin, context, stepConfig);

    const audits = auditRepository.getAll();
    expect(audits[0]).toMatchObject({
      executorType: 'agent',
      reviewerType: 'agent',
    });
  });

  it('audit event includes executorType=agent and reviewerType=none for L0/L1/L2', async () => {
    for (const level of ['L0', 'L1', 'L2'] as const) {
      auditRepository.clear();
      const envelope = makeValidEnvelope();
      const plugin = makeSuccessPlugin(envelope);
      const context = makeContext({ autonomyLevel: level });
      const stepConfig = makeStepConfig();

      await runner.run(plugin, context, stepConfig);

      const audits = auditRepository.getAll();
      expect(audits[0]).toMatchObject({
        executorType: 'agent',
        reviewerType: 'none',
      });
    }
  });
});

describe('AgentRunner.reapAsTimeout (issue #868)', () => {
  it('terminates the orphaned running AgentRun, routes through the timeout fallback, and names the run', async () => {
    const instanceRepository = new InMemoryProcessInstanceRepository();
    const auditRepository = new InMemoryAuditRepository();
    const eventLog = new InMemoryAgentEventLog();
    const agentRunRepo = new InMemoryAgentRunRepository();
    await createTestInstance(instanceRepository);
    const runner = new AgentRunner(instanceRepository, auditRepository, eventLog, agentRunRepo);

    await agentRunRepo.create({
      id: 'run-stranded',
      processInstanceId: 'instance-1',
      stepId: 'step-1',
      pluginId: 'test-plugin',
      autonomyLevel: 'L4',
      status: 'running',
      envelope: null,
      fallbackReason: null,
      startedAt: new Date(Date.now() - 60 * 60_000).toISOString(),
      completedAt: null,
    });

    const step: WorkflowStep = {
      id: 'step-1',
      name: 'Review output',
      type: 'review',
      executor: 'agent',
      plugin: 'test-plugin',
      agent: { model: 'anthropic/claude-sonnet-4' },
    };

    const result = await runner.reapAsTimeout(makeWorkflowContext({ step }));

    expect(result.fallbackReason).toBe('timeout');
    expect(result.status).toBe('escalated');
    expect(result.agentRunId).toBe('run-stranded');

    const stranded = await agentRunRepo.getById('run-stranded');
    expect(stranded?.status).toBe('escalated');
    expect(stranded?.fallbackReason).toBe('timeout');
    expect(stranded?.completedAt).not.toBeNull();

    const inst = await instanceRepository.getById('instance-1');
    expect(inst?.status).toBe('paused');
    expect(inst?.pauseReason).toBe('agent_escalated');
  });
});

describe('AgentRunner in-flight cancel guard', () => {
  it('does not resurrect an AgentRun that cancelRun reaped to error while the plugin was running', async () => {
    const instanceRepository = new InMemoryProcessInstanceRepository();
    const auditRepository = new InMemoryAuditRepository();
    const eventLog = new InMemoryAgentEventLog();
    const agentRunRepo = new InMemoryAgentRunRepository();
    await createTestInstance(instanceRepository);
    const runner = new AgentRunner(instanceRepository, auditRepository, eventLog, agentRunRepo);

    const envelope = makeValidEnvelope();
    // Plugin that mid-run reproduces cancelRun's reaping: flip the still-running
    // AgentRun to `error` and the instance to `failed`, then emit a valid result.
    const cancellingPlugin: StepExecutorPlugin = {
      initialize: async () => {},
      run: async (emit: EmitFn) => {
        const running = (await agentRunRepo.getByInstanceId('instance-1'))
          .filter((run) => run.status === 'running');
        for (const run of running) {
          await agentRunRepo.update(run.id, {
            status: 'error',
            fallbackReason: 'Cancelled by user',
            completedAt: new Date().toISOString(),
          });
        }
        await instanceRepository.update('instance-1', { status: 'failed', error: 'Cancelled by user' });
        await emit({ type: 'result', payload: envelope, timestamp: new Date().toISOString() });
      },
    };

    await runner.runWithWorkflowStep(cancellingPlugin, makeWorkflowContext({ autonomyLevel: 'L4' }));

    const runs = await agentRunRepo.getByInstanceId('instance-1');
    expect(runs).toHaveLength(1);
    expect(runs[0]!.status).toBe('error');
    expect(runs[0]!.fallbackReason).toBe('Cancelled by user');
  });
});

describe('AgentRunner.markStepRunsInterrupted (issue #907)', () => {
  it('terminalizes only the running AgentRun(s) of the given step as interrupted', async () => {
    const instanceRepository = new InMemoryProcessInstanceRepository();
    const auditRepository = new InMemoryAuditRepository();
    const eventLog = new InMemoryAgentEventLog();
    const agentRunRepo = new InMemoryAgentRunRepository();
    await createTestInstance(instanceRepository);
    const runner = new AgentRunner(instanceRepository, auditRepository, eventLog, agentRunRepo);

    const base = {
      processInstanceId: 'instance-1',
      pluginId: 'test-plugin',
      autonomyLevel: 'L4' as const,
      envelope: null,
      fallbackReason: null,
      startedAt: new Date(Date.now() - 60 * 60_000).toISOString(),
    };
    // Orphaned running run for the interrupted step — should be terminalized.
    await agentRunRepo.create({ ...base, id: 'run-interrupted', stepId: 'step-1', status: 'running', completedAt: null });
    // A completed run of the same step — must be left untouched.
    await agentRunRepo.create({ ...base, id: 'run-done', stepId: 'step-1', status: 'completed', completedAt: new Date().toISOString() });
    // A running run of a different step — must be left untouched.
    await agentRunRepo.create({ ...base, id: 'run-other-step', stepId: 'step-2', status: 'running', completedAt: null });

    const count = await runner.markStepRunsInterrupted('instance-1', 'step-1');

    expect(count).toBe(1);
    const interrupted = await agentRunRepo.getById('run-interrupted');
    expect(interrupted?.status).toBe('interrupted');
    expect(interrupted?.completedAt).not.toBeNull();
    expect((await agentRunRepo.getById('run-done'))?.status).toBe('completed');
    expect((await agentRunRepo.getById('run-other-step'))?.status).toBe('running');
  });

  it('is a no-op when the step has no running AgentRun (e.g. script steps)', async () => {
    const instanceRepository = new InMemoryProcessInstanceRepository();
    const agentRunRepo = new InMemoryAgentRunRepository();
    await createTestInstance(instanceRepository);
    const runner = new AgentRunner(instanceRepository, new InMemoryAuditRepository(), new InMemoryAgentEventLog(), agentRunRepo);

    const count = await runner.markStepRunsInterrupted('instance-1', 'step-1');
    expect(count).toBe(0);
  });
});

describe('AgentRunner outputSchema (ADR-0023 D13)', () => {
  const outputSchema = { type: 'object' as const, required: ['findings'], properties: { findings: { type: 'array' as const } } };

  function makeSchemaStepContext(): WorkflowAgentContext {
    const base = makeWorkflowContext({ autonomyLevel: 'L4' });
    return {
      ...base,
      step: { ...base.step, agent: { ...base.step.agent, outputSchema } },
    };
  }

  /** Emits each envelope in turn — one per attempt — and records the context each attempt saw. */
  function makeScriptedPlugin(envelopes: AgentOutputEnvelope[]) {
    const seenContexts: WorkflowAgentContext[] = [];
    let attempt = 0;
    const plugin: StepExecutorPlugin = {
      initialize: async (context) => {
        seenContexts.push(context as WorkflowAgentContext);
      },
      run: async (emit: EmitFn) => {
        const envelope = envelopes[Math.min(attempt, envelopes.length - 1)]!;
        attempt += 1;
        await emit({ type: 'result', payload: envelope, timestamp: new Date().toISOString() });
      },
    };
    return { plugin, seenContexts };
  }

  let instanceRepository: InMemoryProcessInstanceRepository;
  let auditRepository: InMemoryAuditRepository;
  let eventLog: InMemoryAgentEventLog;
  let runner: AgentRunner;

  beforeEach(async () => {
    instanceRepository = new InMemoryProcessInstanceRepository();
    auditRepository = new InMemoryAuditRepository();
    eventLog = new InMemoryAgentEventLog();
    runner = new AgentRunner(instanceRepository, auditRepository, eventLog);
    await createTestInstance(instanceRepository);
  });

  it('accepts a conforming result on the first attempt without retrying', async () => {
    const { plugin, seenContexts } = makeScriptedPlugin([makeValidEnvelope({ result: { findings: [] } })]);

    const result = await runner.runWithWorkflowStep(plugin, makeSchemaStepContext());

    expect(result.status).toBe('completed');
    expect(result.fallbackReason).toBeNull();
    expect(seenContexts).toHaveLength(1);
  });

  it('completes a mocked step whose outputSchema has required keys, an enum and a nested object, with no LLM call', async () => {
    const base = makeWorkflowContext({ autonomyLevel: 'L4' });
    const llm = vi.fn<LlmClient['complete']>();
    const context: WorkflowAgentContext = {
      ...base,
      llm: { complete: llm },
      step: {
        ...base.step,
        agent: {
          ...base.step.agent,
          outputSchema: {
            type: 'object',
            required: ['classification', 'scriptFailedFlag', 'detail'],
            properties: {
              classification: { type: 'string', enum: ['pass', 'fail'] },
              scriptFailedFlag: { type: 'boolean' },
              detail: {
                type: 'object',
                required: ['reason'],
                properties: { reason: { type: 'string' }, retries: { type: 'integer' } },
              },
            },
          },
        },
      },
    };

    const result = await runner.runWithWorkflowStep(new MockAgentPlugin(), context);

    expect(llm).not.toHaveBeenCalled();
    expect(result.status).toBe('completed');
    expect(result.fallbackReason).toBeNull();
    expect(result.envelope?.result).toEqual({
      classification: 'pass',
      scriptFailedFlag: false,
      detail: { reason: '', retries: 0 },
      mock: true,
      summary: 'Mock output for step step-1',
    });
  });

  it('escalates a mocked result that still breaks outputSchema without reshaping it', async () => {
    const plugin: StepExecutorPlugin = {
      metadata: { name: 'mock-agent' } as StepExecutorPlugin['metadata'],
      initialize: async () => {},
      run: async (emit: EmitFn) => {
        await emit({
          type: 'result',
          payload: makeValidEnvelope({ result: { mock: true, summary: 'Mock output for step step-1' } }),
          timestamp: new Date().toISOString(),
        });
      },
    };
    const llm = vi.fn<LlmClient['complete']>();

    const result = await runner.runWithWorkflowStep(plugin, { ...makeSchemaStepContext(), llm: { complete: llm } });

    expect(llm).not.toHaveBeenCalled();
    expect(result.fallbackReason).toBe('output_schema');
    expect(result.errorMessage).toBe(
      'result does not match agent.outputSchema: missing required keys: findings '
      + '(mocked result, not reshaped — a mock run never calls an LLM)',
    );
    expect(statusEvents().some((payload) => payload.includes('mocked result, not reshaped'))).toBe(true);
  });

  function statusEvents(): string[] {
    return eventLog.getEvents('instance-1', 'step-1')
      .filter((event) => event.type === 'status')
      .map((event) => String(event.payload));
  }

  it('reshapes a violating result with one LLM call instead of rerunning the agent', async () => {
    const { plugin, seenContexts } = makeScriptedPlugin([
      makeValidEnvelope({ result: { finding_list: ['AE grade 3'] } }),
    ]);
    const llm = vi.fn<LlmClient['complete']>().mockResolvedValue({
      content: '```json\n{"findings": ["AE grade 3"]}\n```',
      model: 'anthropic/claude-sonnet-4',
      usage: { promptTokens: 10, completionTokens: 5 },
    });
    const context = { ...makeSchemaStepContext(), llm: { complete: llm } };

    const result = await runner.runWithWorkflowStep(plugin, context);

    expect(seenContexts).toHaveLength(1);
    expect(result.status).toBe('completed');
    expect(result.envelope?.result).toEqual({ findings: ['AE grade 3'] });
    expect(llm).toHaveBeenCalledOnce();
    const [messages, model] = llm.mock.calls[0]!;
    expect(model).toBe('anthropic/claude-sonnet-4');
    const sent = messages.map((message) => message.content).join('\n');
    expect(sent).toContain('missing required keys: findings');
    expect(sent).toContain('finding_list');
    expect(sent).toContain('"required"');
    expect(result.envelope?.annotations.some((annotation) =>
      annotation.content.includes('finding_list') && annotation.content.includes('missing required keys: findings'))).toBe(true);
    expect(statusEvents().some((payload) => payload.includes('missing required keys: findings'))).toBe(true);
    expect(statusEvents().some((payload) => payload.includes('reshaped'))).toBe(true);
    const [audit] = await auditRepository.getByProcess('instance-1');
    expect(audit?.outputSnapshot).toMatchObject({
      result: { findings: ['AE grade 3'] },
      reshapedBy: 'anthropic/claude-sonnet-4',
      originalResult: { finding_list: ['AE grade 3'] },
    });
  });

  /** A plugin that commits its result: reshapes it through conformResult first, then emits what it got. */
  function makeConformingPlugin(agentResult: Record<string, unknown>) {
    const conformed: Record<string, unknown>[] = [];
    let context: WorkflowAgentContext | undefined;
    const plugin: StepExecutorPlugin = {
      initialize: async (received) => {
        context = received as WorkflowAgentContext;
      },
      run: async (emit: EmitFn) => {
        const result = await context!.conformResult!(agentResult);
        conformed.push(result);
        await emit({ type: 'result', payload: makeValidEnvelope({ result }), timestamp: new Date().toISOString() });
      },
    };
    return { plugin, conformed };
  }

  it('hands a committing plugin the reshaped result before it commits, reshaping only once', async () => {
    const { plugin, conformed } = makeConformingPlugin({ finding_list: ['AE grade 3'] });
    const llm = vi.fn<LlmClient['complete']>().mockResolvedValue({
      content: '{"findings": ["AE grade 3"]}',
      model: 'anthropic/claude-sonnet-4',
      usage: { promptTokens: 10, completionTokens: 5 },
    });

    const result = await runner.runWithWorkflowStep(plugin, { ...makeSchemaStepContext(), llm: { complete: llm } });

    expect(conformed).toEqual([{ findings: ['AE grade 3'] }]);
    expect(llm).toHaveBeenCalledOnce();
    expect(result.status).toBe('completed');
    expect(result.envelope?.annotations.some((annotation) => annotation.content.includes('finding_list'))).toBe(true);
    const [audit] = await auditRepository.getByProcess('instance-1');
    expect(audit?.outputSnapshot).toMatchObject({
      reshapedBy: 'anthropic/claude-sonnet-4',
      originalResult: { finding_list: ['AE grade 3'] },
    });
  });

  it('escalates a committing plugin\'s result the reshape could not fix, without reshaping it again', async () => {
    const { plugin, conformed } = makeConformingPlugin({ summary: 'no findings at all' });
    const llm = vi.fn<LlmClient['complete']>().mockResolvedValue({
      content: '{"summary": "no findings at all"}',
      model: 'anthropic/claude-sonnet-4',
      usage: { promptTokens: 10, completionTokens: 5 },
    });

    const result = await runner.runWithWorkflowStep(plugin, { ...makeSchemaStepContext(), llm: { complete: llm } });

    expect(conformed).toEqual([{ summary: 'no findings at all' }]);
    expect(llm).toHaveBeenCalledOnce();
    expect(result.fallbackReason).toBe('output_schema');
    expect(result.errorMessage).toBe(
      'result does not match agent.outputSchema: missing required keys: findings '
      + '(reshaping it did not fix it: missing required keys: findings)',
    );
  });

  it('escalates with reason output_schema, naming both problems, when the reshaped result still violates', async () => {
    const { plugin, seenContexts } = makeScriptedPlugin([
      makeValidEnvelope({ result: { summary: 'no findings at all' } }),
    ]);
    const llm = vi.fn<LlmClient['complete']>().mockResolvedValue({
      content: '{"summary": "no findings at all"}',
      model: 'anthropic/claude-sonnet-4',
      usage: { promptTokens: 10, completionTokens: 5 },
    });

    const result = await runner.runWithWorkflowStep(plugin, { ...makeSchemaStepContext(), llm: { complete: llm } });

    expect(seenContexts).toHaveLength(1);
    expect(result.status).toBe('escalated');
    expect(result.fallbackReason).toBe('output_schema');
    expect(result.errorMessage).toBe(
      'result does not match agent.outputSchema: missing required keys: findings '
      + '(reshaping it did not fix it: missing required keys: findings)',
    );
    expect(result.envelope?.result).toEqual({ summary: 'no findings at all' });
    const instance = await instanceRepository.getById('instance-1');
    expect(instance?.pauseReason).toBe('agent_escalated');
  });

  it('escalates with the original violation when the repair answer is not a JSON object or the call fails', async () => {
    const { plugin } = makeScriptedPlugin([makeValidEnvelope({ result: { summary: 'still wrong' } })]);
    const prose = vi.fn<LlmClient['complete']>().mockResolvedValue({
      content: 'I cannot produce findings from this.',
      model: 'anthropic/claude-sonnet-4',
      usage: { promptTokens: 10, completionTokens: 5 },
    });
    const broken = vi.fn<LlmClient['complete']>().mockRejectedValue(new Error('OpenRouter API error 502'));

    const fromProse = await runner.runWithWorkflowStep(plugin, { ...makeSchemaStepContext(), llm: { complete: prose } });
    const fromError = await runner.runWithWorkflowStep(plugin, { ...makeSchemaStepContext(), llm: { complete: broken } });

    expect(fromProse.fallbackReason).toBe('output_schema');
    expect(fromProse.errorMessage).toBe(
      'result does not match agent.outputSchema: missing required keys: findings '
      + '(reshaping it did not fix it: the answer was not a JSON object)',
    );
    expect(fromError.fallbackReason).toBe('output_schema');
    expect(fromError.errorMessage).toBe(
      'result does not match agent.outputSchema: missing required keys: findings '
      + '(reshaping it did not fix it: OpenRouter API error 502)',
    );
  });

  it('does not retry a non-schema failure', async () => {
    let attempts = 0;
    const plugin: StepExecutorPlugin = {
      initialize: async () => {},
      run: async () => {
        attempts += 1;
        throw new Error('container exited 1');
      },
    };

    const result = await runner.runWithWorkflowStep(plugin, makeSchemaStepContext());

    expect(result.fallbackReason).toBe('error');
    expect(attempts).toBe(1);
  });

  describe('output gate — production Evaluators (D13)', () => {
    function gatedContext(gate: AgentOutputGate): WorkflowAgentContext {
      return { ...makeSchemaStepContext(), outputGate: gate };
    }

    it('hands a conforming result to the gate with its Agent Run and lets a pass through', async () => {
      const gate = vi.fn<AgentOutputGate>().mockResolvedValue({ failure: null, errors: [] });
      const { plugin } = makeScriptedPlugin([makeValidEnvelope({ result: { findings: [] } })]);

      const result = await runner.runWithWorkflowStep(plugin, gatedContext(gate));

      expect(result.status).toBe('completed');
      expect(result.fallbackReason).toBeNull();
      expect(gate).toHaveBeenCalledOnce();
      const [call] = gate.mock.calls[0]!;
      expect(call.agentRunId).toBe(result.agentRunId);
      expect(call.envelope.result).toEqual({ findings: [] });
    });

    it('escalates a gate failure with reason production_evaluator', async () => {
      const auditRepository = new InMemoryAuditRepository();
      runner = new AgentRunner(instanceRepository, auditRepository, eventLog);
      const gate: AgentOutputGate = async () => ({ failure: "Evaluator 'grade-5-flagged' v1 failed: grade 4 on a fatal AE", errors: [] });
      const { plugin } = makeScriptedPlugin([makeValidEnvelope({ result: { findings: [] } })]);

      const result = await runner.runWithWorkflowStep(plugin, gatedContext(gate));

      expect(result.status).toBe('escalated');
      expect(result.fallbackReason).toBe('production_evaluator');
      expect(result.errorMessage).toContain('grade 4 on a fatal AE');
      expect((await instanceRepository.getById('instance-1'))?.pauseReason).toBe('agent_escalated');
      expect(statusEvents().some((payload) => payload.includes('failed a production Evaluator'))).toBe(true);
      const [audit] = await auditRepository.getByProcess('instance-1');
      expect(audit?.outputSnapshot).toMatchObject({ error: expect.stringContaining('grade 4 on a fatal AE') });
    });

    it('never gates a result that still broke outputSchema', async () => {
      const gate = vi.fn<AgentOutputGate>().mockResolvedValue({ failure: null, errors: [] });
      const { plugin } = makeScriptedPlugin([makeValidEnvelope({ result: { summary: 'still wrong' } })]);

      const result = await runner.runWithWorkflowStep(plugin, gatedContext(gate));

      expect(result.fallbackReason).toBe('output_schema');
      expect(gate).not.toHaveBeenCalled();
    });

    it('records checks that could not run, and a gate that throws, without failing the run', async () => {
      const { plugin } = makeScriptedPlugin([makeValidEnvelope({ result: { findings: [] } })]);
      const withErrors = await runner.runWithWorkflowStep(
        plugin,
        gatedContext(async () => ({ failure: null, errors: ['grade-5-flagged: script crashed'] })),
      );
      const thrown = await runner.runWithWorkflowStep(plugin, gatedContext(async () => {
        throw new Error('database unreachable');
      }));

      expect(withErrors.status).toBe('completed');
      expect(thrown.status).toBe('completed');
      expect(statusEvents()).toEqual(expect.arrayContaining([
        expect.stringContaining('grade-5-flagged: script crashed'),
        expect.stringContaining('database unreachable'),
      ]));
    });
  });

  it('escalates when the reshape does not answer within what is left of the step timeout', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const context = makeSchemaStepContext();
      const timedContext = { ...context, step: { ...context.step, agent: { ...context.step.agent, timeoutMinutes: 10 } } };
      const { plugin } = makeScriptedPlugin([makeValidEnvelope({ result: { summary: 'no findings key' } })]);
      const run = plugin.run;
      plugin.run = async (emit: EmitFn) => {
        vi.setSystemTime(Date.now() + 10 * 60_000 - 20);
        await run(emit);
      };
      const never = vi.fn<LlmClient['complete']>().mockReturnValue(new Promise(() => {}));

      const result = await runner.runWithWorkflowStep(plugin, { ...timedContext, llm: { complete: never } });

      expect(never).toHaveBeenCalledOnce();
      expect(result.fallbackReason).toBe('output_schema');
      expect(result.errorMessage).toBe(
        'result does not match agent.outputSchema: missing required keys: findings '
        + '(reshaping it did not fix it: the step timeout ran out)',
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('skips the repair and takes the output_schema fallback when the step timeout is spent', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const context = makeSchemaStepContext();
      const timedContext = { ...context, step: { ...context.step, agent: { ...context.step.agent, timeoutMinutes: 10 } } };
      const { plugin } = makeScriptedPlugin([makeValidEnvelope({ result: { summary: 'no findings key' } })]);
      const run = plugin.run;
      plugin.run = async (emit: EmitFn) => {
        vi.setSystemTime(Date.now() + 10 * 60_000);
        await run(emit);
      };
      const llm = vi.fn<LlmClient['complete']>();

      const result = await runner.runWithWorkflowStep(plugin, { ...timedContext, llm: { complete: llm } });

      expect(llm).not.toHaveBeenCalled();
      expect(result.fallbackReason).toBe('output_schema');
      expect(result.errorMessage).toBe('result does not match agent.outputSchema: missing required keys: findings');
      expect(statusEvents().some((payload) => payload.includes('no time left in the step timeout'))).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('AgentRunner Agent Trajectory (ADR-0023 D8)', () => {
  function makeRecordingPlugin(): StepExecutorPlugin {
    let context: WorkflowAgentContext | null = null;
    return {
      initialize: async (ctx) => {
        context = ctx as WorkflowAgentContext;
      },
      run: async (emit: EmitFn) => {
        context?.trajectory?.record([
          { ts: '2026-09-23T08:00:00.000Z', type: 'assistant', subtype: 'tool_call', tool: 'Read', input: { file_path: '/data/ae.csv' } },
        ]);
        await emit({ type: 'result', payload: makeValidEnvelope(), timestamp: new Date().toISOString() });
      },
    };
  }

  async function setup(captureContent: boolean) {
    const instanceRepository = new InMemoryProcessInstanceRepository();
    await createTestInstance(instanceRepository);
    const agentRunRepo = new InMemoryAgentRunRepository();
    const trajectoryRepo = new InMemoryAgentTrajectoryRepository(agentRunRepo);
    const runner = new AgentRunner(
      instanceRepository, new InMemoryAuditRepository(), new InMemoryAgentEventLog(), agentRunRepo,
      { captureContent }, trajectoryRepo,
    );
    return { runner, agentRunRepo, trajectoryRepo };
  }

  it('stores what the plugin recorded under the Agent Run id, flushed before the run returns', async () => {
    const { runner, agentRunRepo, trajectoryRepo } = await setup(true);

    await runner.runWithWorkflowStep(makeRecordingPlugin(), makeWorkflowContext());

    const [agentRun] = await agentRunRepo.getByInstanceId('instance-1');
    const entries = await trajectoryRepo.list(agentRun!.id);
    expect(entries).toEqual([
      { seq: 0, ts: '2026-09-23T08:00:00.000Z', type: 'assistant', subtype: 'tool_call', tool: 'Read', input: { file_path: '/data/ae.csv' } },
    ]);
  });

  it('keeps full content when span content capture is off — the switch governs exported spans only (ADR-0007 D5)', async () => {
    const { runner, agentRunRepo, trajectoryRepo } = await setup(false);

    await runner.runWithWorkflowStep(makeRecordingPlugin(), makeWorkflowContext());

    const [agentRun] = await agentRunRepo.getByInstanceId('instance-1');
    const [entry] = (await trajectoryRepo.list(agentRun!.id)) ?? [];
    expect(entry).toEqual({
      seq: 0, ts: '2026-09-23T08:00:00.000Z', type: 'assistant', subtype: 'tool_call', tool: 'Read', input: { file_path: '/data/ae.csv' },
    });
  });
});
