import { z } from 'zod';
import {
  HumanTaskSchema,
  HumanTaskStatusSchema,
  ProcessInstanceSchema,
  CompleteHumanTaskPayloadSchema,
  AttachmentSchema,
  AssignmentItemSchema,
  TableEditorRowSchema,
  StepAgentOutputSchema,
  InstanceStatusSchema,
  type HumanTaskStatus,
  type Attachment,
  type AssignmentItem,
  type TableEditorRow,
  type CompleteHumanTaskPayload,
} from '@mediforce/platform-core';

/**
 * Contract for `GET /api/tasks`.
 *
 * Three base axes, all optional. The handler picks the narrowest applicable
 * path:
 *   - `instanceId` — return tasks belonging to that process instance
 *   - `role`       — return tasks assigned to that role
 *   - neither      — caller-scope: every task whose parent run belongs to
 *                    a workspace the caller is a member of (system actors
 *                    see everything). GitHub-like default — no axis means
 *                    "my queue across the workspaces I belong to".
 *
 * `instanceId` and `role` are mutually exclusive; passing both is rejected.
 * `stepId`, `status[]` and `actionable` further narrow whichever base set is
 * chosen.
 */
export const ListTasksInputSchema = z
  .object({
    instanceId: z.string().min(1).optional(),
    role: z.string().min(1).optional(),
    stepId: z.string().min(1).optional(),
    status: z.array(HumanTaskStatusSchema).min(1).optional(),
    /**
     * Narrows the `role` / caller-scope axes to the named workspaces.
     * Intersection semantics like `runs.list`: a workspace the caller is not a
     * member of contributes nothing, rather than turning the whole query into
     * a 403 — so a selection that mixes workspaces the caller has since left
     * degrades to the ones they still hold.
     *
     * Accepts one workspace or several, because the caller asking is a
     * multi-select: the inbox opens on the workspace in the URL and lets a
     * member widen to any set of the workspaces they belong to. A bare string
     * (client callers, and the single `?namespace=x` a query string carries)
     * normalises to a one-element list so the handler has one shape to read.
     */
    namespace: z
      .union([z.string().min(1), z.array(z.string().min(1)).min(1)])
      .transform((value) => (typeof value === 'string' ? [value] : value))
      .optional(),
    /**
     * `true` narrows the result to the tasks the caller can actually act on:
     * assigned to them, or `pending` and unassigned with a step whose
     * `allowedRoles` they hold for that workflow (or which declares none).
     * Omitted returns what the axis returns today, byte for byte — the
     * unfiltered view stays reachable, which is what makes narrowing the
     * default inbox a choice rather than a regression (issue #1251).
     *
     * A system actor has no roles to hold and no inbox of its own, so
     * `actionable` is a no-op for apiKey callers rather than an empty list.
     *
     * Accepts a real boolean (client callers) or the `'true'` / `'false'` a
     * query string carries (the route adapter), so one schema serves both —
     * see `ListRunsPageClientInputSchema` for what the alternative costs.
     */
    actionable: z
      .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
      .optional(),
  })
  .refine(
    (val) => !(val.instanceId !== undefined && val.role !== undefined),
    { message: '`instanceId` and `role` are mutually exclusive' },
  );

export const ListTasksOutputSchema = z.object({
  tasks: z.array(HumanTaskSchema),
});

/**
 * Common shortcut — the set of statuses a human would see in an "actionable
 * tasks" queue. Exported so UI and agents agree on what "actionable" means.
 */
export const ACTIONABLE_STATUSES: readonly HumanTaskStatus[] = ['pending', 'claimed'] as const;

interface ListTasksFilters {
  stepId?: string;
  status?: HumanTaskStatus[];
  /**
   * Post-parse shape: always a list, because the schema normalises the single
   * `?namespace=x` a query string carries into a one-element one. Callers pass
   * a list; the handler and the repositories read one shape.
   */
  namespace?: readonly string[];
  actionable?: boolean;
}

/**
 * Three-way discriminated union — exactly one of `instanceId` / `role` /
 * "neither" is the post-parse guarantee. The `.refine()` on
 * `ListTasksInputSchema` enforces the mutual-exclusion at parse time; this
 * type describes what a successful parse delivers to the handler.
 */
export type ListTasksInput =
  | (ListTasksFilters & { instanceId: string; role?: undefined })
  | (ListTasksFilters & { role: string; instanceId?: undefined })
  | (ListTasksFilters & { instanceId?: undefined; role?: undefined });

export type ListTasksOutput = z.infer<typeof ListTasksOutputSchema>;

/**
 * Contract for `GET /api/tasks/:taskId`.
 *
 * Output is the raw `HumanTaskSchema` — single resource, no wrapper. A
 * missing task surfaces as 404 (handler throws `NotFoundError`, adapter maps
 * it). Same shape as `tasks[i]` from the list endpoint, so clients reuse the
 * type.
 */
export const GetTaskInputSchema = z.object({
  taskId: z.string().min(1),
});

export const GetTaskOutputSchema = HumanTaskSchema;

export type GetTaskInput = z.infer<typeof GetTaskInputSchema>;
export type GetTaskOutput = z.infer<typeof GetTaskOutputSchema>;

/**
 * Contract for `GET /api/tasks/:taskId/context`.
 *
 * Everything a reviewer needs to decide a task, in one read shared by the
 * step page and headless callers: the task and who may act on it, its run,
 * the output of the step before it, the agent output under review, the files
 * to inspect, and the JSON Schema of the completion payload this task
 * accepts. Read-gated like `GET /api/tasks/:taskId`; acting stays role-gated
 * in `complete`.
 */
export const GetTaskContextInputSchema = z.object({
  taskId: z.string().min(1),
});

export const TaskContextFileSchema = z.discriminatedUnion('source', [
  z.object({
    source: z.literal('output'),
    stepId: z.string().min(1),
    name: z.string().min(1),
    path: z.string().min(1),
    size: z.number().int().nonnegative(),
    /** Authenticated download path, relative to the platform base URL. */
    downloadPath: z.string().min(1),
  }),
  z.object({
    source: z.literal('attachment'),
    attachmentId: z.string().min(1),
    name: z.string().min(1),
    contentType: z.string().min(1),
    size: z.number().int().nonnegative(),
    downloadPath: z.string().min(1),
  }),
]);

export const GetTaskContextOutputSchema = z.object({
  task: HumanTaskSchema.extend({
    /**
     * Roles that may act on this task, `workflow-manager` floor included.
     * `null` when the step restricts nothing. `[]` when the run's workflow
     * version cannot be read, so no user may act.
     */
    allowedRoles: z.array(z.string()).nullable(),
  }),
  run: z.object({
    id: z.string().min(1),
    namespace: z.string().optional(),
    definitionName: z.string().min(1),
    definitionVersion: z.string().min(1),
    status: InstanceStatusSchema,
    currentStepId: z.string().nullable(),
    triggerPayload: z.record(z.string(), z.unknown()),
  }),
  /** The completed step execution that led into this entry of the task's step. */
  previousStepOutput: z.object({
    stepId: z.string().min(1),
    executionId: z.string().min(1),
    output: z.record(z.string(), z.unknown()),
  }).nullable(),
  agentOutput: StepAgentOutputSchema.nullable(),
  files: z.array(TaskContextFileSchema),
  /** `null` once the task is completed or cancelled. */
  completion: z.object({
    kind: z.enum(['verdict', 'params', 'verdict-with-params', 'upload', 'assignment', 'rows']),
    /** JSON Schema of the body `POST /api/tasks/:taskId/complete` accepts. */
    schema: z.record(z.string(), z.unknown()),
  }).nullable(),
});

export type GetTaskContextInput = z.infer<typeof GetTaskContextInputSchema>;
export type GetTaskContextOutput = z.infer<typeof GetTaskContextOutputSchema>;
export type TaskContextFile = z.infer<typeof TaskContextFileSchema>;

/**
 * Contract for `POST /api/tasks/:taskId/claim`.
 *
 * Input is just the path-derived `taskId` — the claimer's identity comes from
 * the auth carrier (NextAuth session cookie for browser, `X-Api-Key` for S2S), not
 * the request body. Per ADR-0005 §5 the response echoes the post-mutation
 * entity (status `claimed`, `assignedUserId` set).
 */
export const ClaimTaskInputSchema = z.object({
  taskId: z.string().min(1),
});

export const ClaimTaskOutputSchema = z.object({
  task: HumanTaskSchema,
});

export type ClaimTaskInput = z.infer<typeof ClaimTaskInputSchema>;
export type ClaimTaskOutput = z.infer<typeof ClaimTaskOutputSchema>;

/**
 * Contract for `POST /api/tasks/:taskId/viewed`.
 *
 * Fire-and-forget instrumentation — records that the caller opened the task
 * view, so Monitoring → Tasks can show a real `task.viewed` audit trail
 * instead of having no signal for "someone looked at this". Same
 * path-derived-taskId shape as `claim`; no state change on the task itself.
 */
export const RecordTaskViewedInputSchema = z.object({
  taskId: z.string().min(1),
});

export const RecordTaskViewedOutputSchema = z.object({
  recorded: z.literal(true),
});

export type RecordTaskViewedInput = z.infer<typeof RecordTaskViewedInputSchema>;
export type RecordTaskViewedOutput = z.infer<typeof RecordTaskViewedOutputSchema>;

// Payload schemas live in platform-core so workflow-engine can import them
// without an upward dep on platform-api.
export {
  AttachmentSchema,
  AssignmentItemSchema,
  TableEditorRowSchema,
  CompleteHumanTaskPayloadSchema as CompleteTaskPayloadSchema,
};
export type { Attachment, AssignmentItem, TableEditorRow };
export type CompleteTaskPayload = CompleteHumanTaskPayload;

export const CompleteTaskInputSchema = z.object({
  taskId: z.string().min(1),
  payload: CompleteHumanTaskPayloadSchema,
});

export const CompleteTaskOutputSchema = z.object({
  task: HumanTaskSchema,
  run: ProcessInstanceSchema,
});

export type CompleteTaskInput = z.infer<typeof CompleteTaskInputSchema>;
export type CompleteTaskOutput = z.infer<typeof CompleteTaskOutputSchema>;
