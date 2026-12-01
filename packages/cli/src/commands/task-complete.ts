import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import type { CompleteTaskInput, CompleteTaskOutput } from '@mediforce/platform-api';
import type { Mediforce } from '@mediforce/platform-api/client';
import {
  mimeTypeForFilePath,
  uploadCompletionAttachment,
  type Attachment,
} from '@mediforce/platform-core';
import { defineCommand, repeatedFlagValues } from '../define-command';
import { printJson, printError, printKv } from '../output';

interface LocalFile {
  readonly name: string;
  readonly contentType: string;
  readonly content: Uint8Array;
}

export const taskCompleteCommand = defineCommand({
  name: 'mediforce task complete',
  description:
    'Complete a human task with a JSON payload, or upload files to an upload step ' +
    '(--file, repeatable) and complete it with them.',
  args: {
    taskId: { type: 'positional', required: true, description: 'Task id' },
    payload: { type: 'string', description: 'Inline JSON payload' },
    'payload-file': { type: 'string', description: 'Read payload from file (use - for stdin)' },
    file: {
      type: 'string',
      description:
        'Upload this file and complete with {kind:"upload"} (repeat for multiple). ' +
        'If completion fails, the uploaded files are deleted again.',
    },
  },
  async run({ args, argv, output, stdin, mediforce, jsonMode }) {
    const filePaths = repeatedFlagValues(argv, 'file');
    const payloadSources = [
      args.payload !== undefined ? '--payload' : null,
      args['payload-file'] !== undefined ? '--payload-file' : null,
      filePaths.length > 0 ? '--file' : null,
    ].filter((flag): flag is string => flag !== null);
    if (payloadSources.length > 1) {
      printError(output, { error: `Flags are mutually exclusive: ${payloadSources.join(', ')}` }, jsonMode);
      return 2;
    }

    let result: CompleteTaskOutput;
    if (filePaths.length > 0) {
      const files: LocalFile[] = [];
      for (const filePath of filePaths) {
        try {
          files.push({
            name: basename(filePath),
            contentType: mimeTypeForFilePath(filePath),
            content: new Uint8Array(await readFile(filePath)),
          });
        } catch (err) {
          printError(output, { error: `Cannot read --file '${filePath}': ${String(err)}` }, jsonMode);
          return 2;
        }
      }
      result = await uploadAndComplete(mediforce, args.taskId, files, output.stderr);
    } else {
      let raw: string | undefined;
      if (typeof args.payload === 'string') {
        raw = args.payload;
      } else if (typeof args['payload-file'] === 'string') {
        if (args['payload-file'] === '-') {
          if (typeof stdin !== 'function') {
            printError(output, { error: 'stdin not available' }, jsonMode);
            return 2;
          }
          raw = await stdin();
        } else {
          try {
            raw = await readFile(args['payload-file'], 'utf-8');
          } catch (err) {
            printError(output, { error: `Cannot read --payload-file '${args['payload-file']}': ${String(err)}` }, jsonMode);
            return 2;
          }
        }
      }

      if (raw === undefined) {
        printError(output, { error: 'Provide --payload, --payload-file or --file' }, jsonMode);
        return 2;
      }

      let payload: unknown;
      try {
        payload = JSON.parse(raw);
      } catch {
        printError(output, { error: 'Payload is not valid JSON' }, jsonMode);
        return 2;
      }

      result = await mediforce.tasks.complete({
        taskId: args.taskId,
        payload: payload as CompleteTaskInput['payload'],
      });
    }

    if (jsonMode) {
      printJson(output, result);
      return 0;
    }
    output.stdout(`Task ${result.task.id} completed`);
    printKv(output, [
      ['taskStatus', result.task.status],
      ['runId', result.run.id],
      ['runStatus', result.run.status],
    ]);
    return 0;
  },
});

/**
 * Upload each file to the task, then complete it with `{kind:'upload'}` — the
 * same two calls the step page makes. Any failure deletes what was uploaded so
 * the task is left without orphan attachment rows, then rethrows.
 */
async function uploadAndComplete(
  mediforce: Mediforce,
  taskId: string,
  files: readonly LocalFile[],
  warn: (line: string) => void,
): Promise<CompleteTaskOutput> {
  const uploadedIds: string[] = [];
  try {
    const attachments: Attachment[] = [];
    for (const file of files) {
      const { attachment } = await mediforce.tasks.attachments.upload({ taskId, ...file });
      uploadedIds.push(attachment.id);
      attachments.push(
        uploadCompletionAttachment(attachment, mediforce.attachments.blobUrl(attachment.id)),
      );
    }
    return await mediforce.tasks.complete({ taskId, payload: { kind: 'upload', attachments } });
  } catch (err) {
    for (const attachmentId of uploadedIds) {
      try {
        await mediforce.tasks.attachments.delete({ attachmentId });
      } catch (cleanupErr) {
        warn(`Could not delete uploaded attachment '${attachmentId}': ${String(cleanupErr)}`);
      }
    }
    throw err;
  }
}
