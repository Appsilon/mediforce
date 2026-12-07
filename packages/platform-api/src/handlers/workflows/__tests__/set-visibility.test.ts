import { describe, it, expect, beforeEach } from 'vitest';
import {
  InMemoryAgentDefinitionRepository,
  InMemoryAuditRepository,
  InMemoryProcessInstanceRepository,
  InMemoryProcessRepository,
  buildWorkflowDefinition,
  resetFactorySequence,
} from '@mediforce/platform-core/testing';
import { ValidationError } from '../../../errors';
import { setWorkflowVisibility } from '../set-visibility';
import {
  createTestScope,
  userCaller,
} from '../../../repositories/__tests__/create-test-scope';

describe('setWorkflowVisibility handler', () => {
  let processRepo: InMemoryProcessRepository;
  let auditRepo: InMemoryAuditRepository;
  let agentDefinitionRepo: InMemoryAgentDefinitionRepository;

  beforeEach(() => {
    resetFactorySequence();
    processRepo = new InMemoryProcessRepository();
    const instanceRepo = new InMemoryProcessInstanceRepository();
    auditRepo = new InMemoryAuditRepository(instanceRepo);
    agentDefinitionRepo = new InMemoryAgentDefinitionRepository();
  });

  function buildScope(namespaces = ['team-alpha']) {
    return createTestScope({
      processRepo,
      auditRepo,
      agentDefinitionRepo,
      caller: userCaller('user-42', namespaces),
    });
  }

  it('setWorkflowVisibility changes visibility and emits workflow.visibility_changed audit', async () => {
    await processRepo.saveWorkflowDefinition(
      buildWorkflowDefinition({
        name: 'flow-vis',
        version: 1,
        namespace: 'team-alpha',
        visibility: 'private',
      }),
    );
    const scope = buildScope();

    const result = await setWorkflowVisibility(
      { name: 'flow-vis', namespace: 'team-alpha', visibility: 'public' },
      scope,
    );

    expect(result).toEqual({ success: true, name: 'flow-vis', visibility: 'public' });
    const stored = await processRepo.getWorkflowDefinition('team-alpha', 'flow-vis', 1);
    expect(stored?.visibility).toBe('public');
    const events = auditRepo.getAll();
    expect(events).toHaveLength(1);
    expect(events[0].action).toBe('workflow.visibility_changed');
    expect(events[0].actorId).toBe('user-42');
  });

  it('refuses to make public a workflow whose step agent is private in another workspace (ADR-0034 §2)', async () => {
    const foreignAgentId = 'foreign-agent';
    await agentDefinitionRepo.upsert(foreignAgentId, {
      kind: 'plugin', name: 'Foreign Agent', iconName: 'Bot', description: '', foundationModel: 'anthropic/claude-sonnet-4',
      systemPrompt: '', inputDescription: '', outputDescription: '', namespace: 'other-ns', visibility: 'private',
    });
    await processRepo.saveWorkflowDefinition(buildWorkflowDefinition({
      name: 'flow-foreign-agent',
      version: 1,
      namespace: 'team-alpha',
      visibility: 'private',
      steps: buildWorkflowDefinition().steps.map((step) => (step.id === 'review' ? { ...step, agentId: foreignAgentId } : step)),
    }));
    const scope = buildScope();

    await expect(
      setWorkflowVisibility({ name: 'flow-foreign-agent', namespace: 'team-alpha', visibility: 'public' }, scope),
    ).rejects.toThrow(`agent '${foreignAgentId}' does not exist`);
    expect((await processRepo.getWorkflowDefinition('team-alpha', 'flow-foreign-agent', 1))?.visibility).toBe('private');
  });

  it('refuses to make public a workflow whose step holds its own private Agent', async () => {
    const ownAgentId = 'own-agent';
    await agentDefinitionRepo.upsert(ownAgentId, {
      kind: 'plugin', name: 'Own Agent', iconName: 'Bot', description: '', foundationModel: 'anthropic/claude-sonnet-4',
      systemPrompt: '', inputDescription: '', outputDescription: '', namespace: 'team-alpha', visibility: 'private',
    });
    await processRepo.saveWorkflowDefinition(buildWorkflowDefinition({
      name: 'flow-own-agent',
      version: 1,
      namespace: 'team-alpha',
      visibility: 'private',
      steps: buildWorkflowDefinition().steps.map((step) => (step.id === 'review' ? { ...step, agentId: ownAgentId } : step)),
    }));
    const scope = buildScope();

    await expect(
      setWorkflowVisibility({ name: 'flow-own-agent', namespace: 'team-alpha', visibility: 'public' }, scope),
    ).rejects.toThrow(ValidationError);
    expect((await processRepo.getWorkflowDefinition('team-alpha', 'flow-own-agent', 1))?.visibility).toBe('private');
  });
});
