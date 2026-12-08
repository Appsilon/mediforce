import { describe, it, expect, beforeEach } from 'vitest';
import type { EvaluationSubject } from '@mediforce/platform-core';
import { InMemoryUserDirectoryService } from '@mediforce/platform-core/testing';
import { ForbiddenError } from '../../../../errors';
import { InMemoryNamespaceRepo } from '../../../../testing/index';
import type { CallerScope } from '../../../../repositories/index';
import { userCaller } from '../../../../repositories/__tests__/create-test-scope';
import { assertNamedReviewerMayEdit } from '../named-reviewer';
import { evaluationFixture, NAMESPACE, WORKFLOW, type EvaluationFixture } from '../../__tests__/fixture';

const STEP_SUBJECT: EvaluationSubject = { kind: 'step', namespace: NAMESPACE, workflowName: WORKFLOW, stepId: 'grade-aes' };
const AGENT_SUBJECT: EvaluationSubject = { kind: 'agent', namespace: NAMESPACE, agentId: 'ae-grader' };

describe('assertNamedReviewerMayEdit', () => {
  let fixture: EvaluationFixture;
  let apiKey: CallerScope;

  beforeEach(async () => {
    fixture = await evaluationFixture();
    const namespaceRepo = new InMemoryNamespaceRepo();
    const directory = new InMemoryUserDirectoryService();
    for (const uid of ['editor', 'runner']) {
      namespaceRepo.seedMember(NAMESPACE, { uid, role: 'member', joinedAt: '2026-09-01T00:00:00.000Z' });
      directory.addMember(uid, NAMESPACE);
    }
    directory.addRole('editor', NAMESPACE, 'ae-editor', WORKFLOW);
    directory.addRole('runner', NAMESPACE, 'ae-runner');
    await fixture.processRepo.setWorkflowAccess(NAMESPACE, WORKFLOW, { run: ['ae-runner'], edit: ['ae-editor'] });
    apiKey = fixture.scope({ kind: 'apiKey', isSystemActor: true }, { namespaceRepo, userDirectory: directory });
  });

  it('leaves a user caller to the subject\'s own access check', async () => {
    await expect(assertNamedReviewerMayEdit(fixture.scope(userCaller('author-1', [NAMESPACE])), STEP_SUBJECT, 'outsider'))
      .resolves.toBeUndefined();
  });

  it('refuses a uid that is not a member of the subject\'s workspace', async () => {
    await expect(assertNamedReviewerMayEdit(apiKey, STEP_SUBJECT, 'outsider')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(assertNamedReviewerMayEdit(apiKey, AGENT_SUBJECT, 'outsider')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('accepts any workspace member for an Agent subject', async () => {
    await expect(assertNamedReviewerMayEdit(apiKey, AGENT_SUBJECT, 'runner')).resolves.toBeUndefined();
  });

  it('holds a Step subject\'s named member to the workflow\'s edit roles', async () => {
    await expect(assertNamedReviewerMayEdit(apiKey, STEP_SUBJECT, 'runner')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(assertNamedReviewerMayEdit(apiKey, STEP_SUBJECT, 'editor')).resolves.toBeUndefined();
  });
});
