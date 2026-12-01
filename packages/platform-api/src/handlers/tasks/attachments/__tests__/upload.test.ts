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
import type { HumanTask } from '@mediforce/platform-core';
import { createTestScope, userCaller } from '../../../../repositories/__tests__/create-test-scope';
import type { CallerScope } from '../../../../repositories/index';
import {
  ForbiddenError,
  NotFoundError,
  PreconditionFailedError,
  ValidationError,
} from '../../../../errors';
import { uploadAttachment } from '../upload';

const WORKSPACE = 'ws-1';
const INSTANCE_ID = 'inst-attach-1';
const TASK_ID = 'task-attach-1';
const STEP_ROLE = 'uploader';

const holdsStepRole = new Map([[WORKSPACE, new Set([STEP_ROLE])]]);

describe('uploadAttachment', () => {
  let instanceRepo: InMemoryProcessInstanceRepository;
  let humanTaskRepo: InMemoryHumanTaskRepository;
  let processRepo: InMemoryProcessRepository;
  let blobStore: InMemoryBlobStore;
  let attachmentRepo: InMemoryTaskAttachmentRepository;
  let scope: CallerScope;

  async function seedTask(overrides: Partial<HumanTask> = {}): Promise<void> {
    await humanTaskRepo.create(
      buildHumanTask({ id: TASK_ID, processInstanceId: INSTANCE_ID, ...overrides }),
    );
  }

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

  const upload = (target: CallerScope) =>
    uploadAttachment(
      {
        taskId: TASK_ID,
        name: 'ae.csv',
        contentType: 'text/csv',
        content: Buffer.from('drug-name,grade\naspirin,2\n', 'utf-8'),
      },
      target,
    );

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

    scope = scopeFor('uid-uploader');
  });

  it('writes a metadata row + bytes to the blob store', async () => {
    await seedTask();
    const content = Buffer.from('drug-name,grade\naspirin,2\n', 'utf-8');
    const { attachment } = await uploadAttachment(
      { taskId: TASK_ID, name: 'ae.csv', contentType: 'text/csv', content },
      scope,
    );

    expect(attachment.taskId).toBe(TASK_ID);
    expect(attachment.workspace).toBe(WORKSPACE);
    expect(attachment.name).toBe('ae.csv');
    expect(attachment.contentType).toBe('text/csv');
    expect(attachment.sizeBytes).toBe(content.length);
    expect(attachment.uploadedBy).toBe('uid-uploader');
    expect(attachment.deletedAt).toBeNull();

    // Bytes live in the blob store under blobKey, not in the metadata.
    expect(blobStore.getBytes(attachment.blobKey)).toEqual(content);
  });

  it('rejects an oversize upload', async () => {
    await seedTask();
    const prev = process.env.MEDIFORCE_ATTACHMENT_MAX_BYTES;
    process.env.MEDIFORCE_ATTACHMENT_MAX_BYTES = '10';
    try {
      await expect(
        uploadAttachment(
          {
            taskId: TASK_ID,
            name: 'too-big.bin',
            contentType: 'application/octet-stream',
            content: Buffer.alloc(20),
          },
          scope,
        ),
      ).rejects.toBeInstanceOf(ValidationError);
    } finally {
      if (prev === undefined) delete process.env.MEDIFORCE_ATTACHMENT_MAX_BYTES;
      else process.env.MEDIFORCE_ATTACHMENT_MAX_BYTES = prev;
    }
  });

  it('hides a foreign-workspace task (404)', async () => {
    await seedTask();
    await expect(
      upload(scopeFor('uid-intruder', new Map(), ['ws-other'])),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('refuses a workspace member without the step role (403), writing nothing', async () => {
    await seedTask();

    await expect(upload(scopeFor('uid-no-role', new Map()))).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(await attachmentRepo.list(TASK_ID)).toHaveLength(0);
  });

  it('refuses when the task is claimed by another user (403)', async () => {
    await seedTask({ status: 'claimed', assignedUserId: 'uid-someone-else' });

    await expect(upload(scope)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('accepts the claimant', async () => {
    await seedTask({ status: 'claimed', assignedUserId: 'uid-uploader' });

    const { attachment } = await upload(scope);

    expect(attachment.taskId).toBe(TASK_ID);
  });

  it('refuses a task that is no longer open (412)', async () => {
    await seedTask({ status: 'completed' });

    await expect(upload(scope)).rejects.toBeInstanceOf(PreconditionFailedError);
  });
});
