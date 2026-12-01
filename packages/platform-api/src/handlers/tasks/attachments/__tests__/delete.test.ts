import { describe, it, expect, beforeEach } from 'vitest';
import {
  InMemoryBlobStore,
  InMemoryHumanTaskRepository,
  InMemoryProcessInstanceRepository,
  InMemoryProcessRepository,
  InMemoryTaskAttachmentRepository,
  buildHumanTask,
  buildProcessInstance,
  buildWorkflowDefinition,
} from '@mediforce/platform-core/testing';
import type { TaskAttachment } from '@mediforce/platform-core';
import { createTestScope, userCaller } from '../../../../repositories/__tests__/create-test-scope';
import type { CallerScope } from '../../../../repositories/index';
import { ForbiddenError, NotFoundError, PreconditionFailedError } from '../../../../errors';
import { uploadAttachment } from '../upload';
import { listAttachments } from '../list';
import { deleteAttachment } from '../delete';

const WORKSPACE = 'ws-1';
const INSTANCE_ID = 'inst-attach-1';
const TASK_ID = 'task-attach-1';
const STEP_ROLE = 'uploader';

const holdsStepRole = new Map([[WORKSPACE, new Set([STEP_ROLE])]]);

describe('deleteAttachment', () => {
  let instanceRepo: InMemoryProcessInstanceRepository;
  let humanTaskRepo: InMemoryHumanTaskRepository;
  let processRepo: InMemoryProcessRepository;
  let blobStore: InMemoryBlobStore;
  let attachmentRepo: InMemoryTaskAttachmentRepository;
  let scope: CallerScope;

  function scopeFor(
    uid: string,
    processRoles: ReadonlyMap<string, ReadonlySet<string>> = holdsStepRole,
    namespaces: readonly string[] = [WORKSPACE],
  ): CallerScope {
    return createTestScope({
      caller: userCaller(uid, namespaces, undefined, processRoles),
      instanceRepo,
      humanTaskRepo,
      processRepo,
      blobStore,
      taskAttachmentRepo: attachmentRepo,
    });
  }

  async function uploadOne(content = Buffer.from('keep-my-bytes', 'utf-8')): Promise<TaskAttachment> {
    const { attachment } = await uploadAttachment(
      { taskId: TASK_ID, name: 'd.txt', contentType: 'text/plain', content },
      scope,
    );
    return attachment;
  }

  beforeEach(async () => {
    instanceRepo = new InMemoryProcessInstanceRepository();
    humanTaskRepo = new InMemoryHumanTaskRepository(instanceRepo);
    processRepo = new InMemoryProcessRepository();
    blobStore = new InMemoryBlobStore();
    attachmentRepo = new InMemoryTaskAttachmentRepository();

    const run = buildProcessInstance({ id: INSTANCE_ID, namespace: WORKSPACE });
    await instanceRepo.create(run);
    await processRepo.saveWorkflowDefinition(
      buildWorkflowDefinition({
        name: run.definitionName,
        version: Number.parseInt(run.definitionVersion, 10),
        namespace: WORKSPACE,
        steps: [
          {
            id: 'step-review',
            name: 'Upload',
            type: 'creation',
            executor: 'human',
            allowedRoles: [STEP_ROLE],
          },
          { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
        ],
        transitions: [{ from: 'step-review', to: 'done' }],
      }),
    );
    await humanTaskRepo.create(
      buildHumanTask({ id: TASK_ID, processInstanceId: INSTANCE_ID }),
    );

    scope = scopeFor('uid-uploader');
  });

  it('soft-deletes: row flagged, blob retained, list excludes it', async () => {
    const content = Buffer.from('keep-my-bytes', 'utf-8');
    const attachment = await uploadOne(content);

    const { attachment: deleted } = await deleteAttachment(
      { attachmentId: attachment.id },
      scope,
    );
    expect(deleted.deletedAt).not.toBeNull();

    // Blob bytes survive the soft-delete (GC is a later sweep).
    expect(blobStore.getBytes(attachment.blobKey)).toEqual(content);

    const { attachments } = await listAttachments({ taskId: TASK_ID }, scope);
    expect(attachments).toHaveLength(0);
  });

  it('hides a foreign-workspace attachment (404)', async () => {
    const attachment = await uploadOne();

    await expect(
      deleteAttachment(
        { attachmentId: attachment.id },
        scopeFor('uid-intruder', new Map(), ['ws-other']),
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('refuses a workspace member without the step role (403), keeping the row', async () => {
    const attachment = await uploadOne();

    await expect(
      deleteAttachment({ attachmentId: attachment.id }, scopeFor('uid-no-role', new Map())),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(await attachmentRepo.list(TASK_ID)).toHaveLength(1);
  });

  it('refuses when the task is claimed by another user (403)', async () => {
    const attachment = await uploadOne();
    await humanTaskRepo.claim(TASK_ID, 'uid-someone-else');

    await expect(
      deleteAttachment({ attachmentId: attachment.id }, scope),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('refuses once the task is completed (412) — its files are the record', async () => {
    const attachment = await uploadOne();
    await humanTaskRepo.complete(TASK_ID, {});

    await expect(
      deleteAttachment({ attachmentId: attachment.id }, scope),
    ).rejects.toBeInstanceOf(PreconditionFailedError);
  });
});
