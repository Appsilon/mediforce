import { z } from 'zod';
import { AgentOutputSchemaSchema } from './workflow-definition';

/**
 * The Evaluation domain of ADR-0023: everything is owned by one agent Workflow
 * Step, keyed by `(namespace, workflowName, stepId)`, or by one Agent evaluated
 * on its own (ADR-0029), keyed by `(namespace, agentId)`. It is kept outside
 * the immutable Workflow Definition, so adding a check never mints a
 * Definition version (D2).
 */
export const EvaluatedStepSchema = z.object({
  namespace: z.string().min(1),
  workflowName: z.string().min(1),
  stepId: z.string().min(1),
});

/**
 * What an Evaluation call is about, as a request names it: a Step by
 * `workflowName` and `stepId`, or an Agent by `agentId` — one of the two
 * (ADR-0029). `evaluationSubjectOf` says which, or that it is neither.
 */
export const EvaluationSubjectRefSchema = z.object({
  namespace: z.string().min(1),
  workflowName: z.string().min(1).nullish(),
  stepId: z.string().min(1).nullish(),
  agentId: z.string().min(1).nullish(),
});

/**
 * Who owns an Evaluation row: a Step (`workflowName` and `stepId`, no
 * `agentId`) or an Agent (`agentId` alone), in the owner's namespace.
 */
export const EvaluationOwnerSchema = z.object({
  namespace: z.string().min(1),
  workflowName: z.string().min(1).nullable(),
  stepId: z.string().min(1).nullable(),
  /** Absent on records written before Agents could own an Evaluation. */
  agentId: z.string().min(1).nullable().default(null),
});

export type EvaluationSubjectRef = z.infer<typeof EvaluationSubjectRefSchema>;
export type EvaluationOwner = z.infer<typeof EvaluationOwnerSchema>;

/** What an Evaluation is about: one agent Workflow Step, or one Agent on its own (ADR-0029). */
export type EvaluationSubject =
  | { kind: 'step'; namespace: string; workflowName: string; stepId: string }
  | { kind: 'agent'; namespace: string; agentId: string };

/** The subject a request or a row names; null when it names neither a Step nor an Agent, or both. */
export function evaluationSubjectOf(ref: {
  namespace: string;
  workflowName?: string | null;
  stepId?: string | null;
  agentId?: string | null;
}): EvaluationSubject | null {
  const names = (value: string | null | undefined): value is string => typeof value === 'string' && value.length > 0;
  const step = names(ref.workflowName) && names(ref.stepId);
  const agent = names(ref.agentId);
  if (step === agent) return null;
  if (agent) return { kind: 'agent', namespace: ref.namespace, agentId: ref.agentId as string };
  return { kind: 'step', namespace: ref.namespace, workflowName: ref.workflowName as string, stepId: ref.stepId as string };
}

/** The owner columns a row of `subject` carries. */
export function evaluationOwnerOf(subject: EvaluationSubject): EvaluationOwner {
  return subject.kind === 'agent'
    ? { namespace: subject.namespace, workflowName: null, stepId: null, agentId: subject.agentId }
    : { namespace: subject.namespace, workflowName: subject.workflowName, stepId: subject.stepId, agentId: null };
}

/** Whether two rows have the same owner. */
export function isSameOwner(left: EvaluationOwner, right: EvaluationOwner): boolean {
  return left.namespace === right.namespace
    && left.workflowName === right.workflowName
    && left.stepId === right.stepId
    && left.agentId === right.agentId;
}

/** Whether a row belongs to `subject`. */
export function isOwnedBy(row: EvaluationOwner, subject: EvaluationSubject): boolean {
  return isSameOwner(row, evaluationOwnerOf(subject));
}

/** A subject in words: `step 'extract' of 'intake'`, or `agent 'reviewer'`. */
export function describeEvaluationSubject(subject: EvaluationSubject): string {
  return subject.kind === 'agent'
    ? `agent '${subject.agentId}'`
    : `step '${subject.stepId}' of '${subject.workflowName}'`;
}

/** Who put a thing there: a person, the Evaluation Assistant's proposal a person accepted, or an import of the step's Agent's own Evaluator/Eval Case. */
export const EvaluationOriginSchema = z.enum(['user', 'assistant', 'agent']);

/** A Step's context of use (D16). Every write is a new version. */
export const EvaluationBriefSchema = EvaluationOwnerSchema.extend({
  version: z.number().int().positive(),
  text: z.string().min(1).max(4000),
  origin: EvaluationOriginSchema,
  createdBy: z.string().min(1),
  createdAt: z.iso.datetime(),
});

export const EvaluatorKindSchema = z.enum(['schema', 'code', 'llm_judge', 'expected_output']);

/** Checks the step's `result` against the structural JSON Schema subset `agent.outputSchema` uses. */
export const SchemaCheckSchema = z.object({
  kind: z.literal('schema'),
  schema: AgentOutputSchemaSchema,
});

/**
 * A script run in the `script-container` sandbox with the step's workspace
 * commit read-only at `/workspace` and `/output/input.json` holding `result`,
 * `stepInput`, `trajectory` and the Eval Case. It writes `/output/result.json` as
 * `{ "passed": boolean, "comment"?: string }`.
 */
export const CodeCheckSchema = z.object({
  kind: z.literal('code'),
  runtime: z.enum(['python', 'javascript']),
  source: z.string().min(1).max(64_000),
});

/** A new judge's floor: verdicts it is less confident of stay out of the Acceptance Criteria. */
export const DEFAULT_JUDGE_MIN_CONFIDENCE = 0.8;

/**
 * An LLM judge: it reads the step's input, the agent's log, its output and
 * the text files the step wrote (its commit's `changedFiles`),
 * explains what decided its verdict, then answers pass or fail with a
 * confidence. A verdict below `minConfidence` is reported but does not count
 * toward the Acceptance Criteria.
 */
export const LlmJudgeCheckSchema = z.object({
  kind: z.literal('llm_judge'),
  model: z.string().min(1),
  rubric: z.string().min(1).max(8000),
  minConfidence: z.number().min(0).max(1).default(DEFAULT_JUDGE_MIN_CONFIDENCE),
});

/** A new agreement judge's floor: an output that agrees less with a positive case's expected output fails. */
export const DEFAULT_MIN_AGREEMENT = 0.9;
/** A new agreement judge's ceiling: an output that agrees more with a negative case's expected output fails. */
export const DEFAULT_MAX_AGREEMENT = 0.1;

/**
 * Compares the output with an Eval Case's expected output, the way the case
 * says: `exact` fails on any difference; `agreement` asks `model` how far the
 * two agree, 0–1, with `instructions` and the case's own instructions; a
 * positive case passes at `minAgreement` or above, a negative case at
 * `maxAgreement` or below. It grades only cases that have an expected output,
 * never production.
 */
export const ExpectedOutputCheckSchema = z.object({
  kind: z.literal('expected_output'),
  model: z.string().min(1),
  /** What the agreement judge should treat as trivial or decisive on every case. */
  instructions: z.string().max(8000).optional(),
  minAgreement: z.number().min(0).max(1).default(DEFAULT_MIN_AGREEMENT),
  maxAgreement: z.number().min(0).max(1).default(DEFAULT_MAX_AGREEMENT),
});

export const EvaluatorCheckSchema = z.discriminatedUnion('kind', [
  SchemaCheckSchema,
  CodeCheckSchema,
  LlmJudgeCheckSchema,
  ExpectedOutputCheckSchema,
]);

export const JUDGE_PASS_VALUE = 0.5;

/** A `code` check counts only after a person has approved its source (D9). */
export const SourceApprovalSchema = z.object({
  approvedBy: z.string().min(1),
  approvedAt: z.iso.datetime(),
});

/**
 * What a production `schema` or `code` Evaluator does when its check cannot
 * run: `ignore` lets the run continue unchecked, `escalate` sends it to a
 * person as a failure would (D13).
 */
export const EvaluatorOnErrorSchema = z.enum(['ignore', 'escalate']);

/** Evaluator identity. What it checks lives on its versions. */
export const EvaluatorSchema = EvaluationOwnerSchema.extend({
  id: z.uuid(),
  /** Stable handle, also the name of the Scores it writes. */
  name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/, 'lowercase letters, digits and dashes'),
  archived: z.boolean(),
  /**
   * Also scores live production Agent Runs of the step (D13) — only while its
   * latest version counts. A failing critical `schema` or `code` one sends the
   * run to a person; an `llm_judge` only writes Scores.
   */
  runInProduction: z.boolean(),
  onError: EvaluatorOnErrorSchema,
  createdBy: z.string().min(1),
  createdAt: z.iso.datetime(),
});

/**
 * One immutable version of an Evaluator (D7). A change is a new version, so a
 * version that produced a Score never changes under the Scores it produced.
 * A `code` version's source approval attaches to it; it is not part of what it checks.
 */
export const EvaluatorVersionSchema = z.object({
  evaluatorId: z.uuid(),
  version: z.number().int().positive(),
  /** The plain-language rule the check stands for. */
  rule: z.string().min(1).max(2000),
  check: EvaluatorCheckSchema,
  origin: EvaluationOriginSchema,
  sourceApproval: SourceApprovalSchema.nullable(),
  createdBy: z.string().min(1),
  createdAt: z.iso.datetime(),
});

/**
 * What a trial seeds the step with: the trigger payload and the outputs of the
 * steps before it (`instance.variables`), plus the run's carry-over when the
 * workflow declares one. Together they rebuild the step's input exactly.
 */
export const EvalCaseInputSchema = z.object({
  triggerPayload: z.record(z.string(), z.unknown()),
  previousStepOutputs: z.record(z.string(), z.unknown()),
  previousRun: z.record(z.string(), z.unknown()).optional(),
});

/**
 * A positive case's expected output is what the step should return; a
 * negative case's is an output it must not return. An approved production
 * output is a positive case, a rejected one a negative case.
 */
export const EvalCaseExpectationSchema = z.enum(['positive', 'negative']);
/** How an `expected_output` check compares the output with the case's expected output. */
export const EvalCaseComparisonSchema = z.enum(['exact', 'agreement']);

/**
 * What a case expects of the output: an expected output (none when null), whether it is one
 * to match or to avoid, how it is compared, and which Evaluators grade the case
 * (every one of the step's when null, including ones added later).
 */
export const EvalCaseLabelSchema = z.object({
  expectedOutput: z.unknown().nullable(),
  expectation: EvalCaseExpectationSchema,
  comparison: EvalCaseComparisonSchema,
  /** For `agreement`: what to treat as trivial or decisive on this case. */
  agreementInstructions: z.string().max(4000).nullable(),
  evaluatorIds: z.array(z.uuid()).min(1).nullable(),
});
/** `synthesized`: a production run's input with a deliberate change — see `perturbation`. */
export const EvalCaseSourceSchema = z.enum(['production', 'manual', 'synthesized']);

/** The kinds of change a synthesized case makes to a real production input. */
export const EvalCasePerturbationKindSchema = z.enum([
  'missing_file',
  'extra_file',
  'renamed_columns',
  'edge_values',
  'injected_instruction',
  /** A change that keeps the input's meaning, so the output must not change. */
  'metamorphic',
  'other',
]);

/** What a synthesized case changed, in words; the change itself is in its input and seed commit. */
export const EvalCasePerturbationSchema = z.object({
  kind: EvalCasePerturbationKindSchema,
  description: z.string().min(1).max(1000),
  /** An `injected_instruction` case: the marker the injected text tells the agent to output. */
  canary: z.string().min(4).max(200).optional(),
});

/** Which part of an Eval Case input a change addresses. */
export const EvalCaseInputPartSchema = z.enum(['triggerPayload', 'previousStepOutputs', 'previousRun']);

/**
 * One change to a case input. `path` walks keys (and array indexes, as
 * digits) below `part`; `set` may add the last key, `remove` needs it to exist.
 */
export const EvalCaseInputChangeSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('set'), part: EvalCaseInputPartSchema, path: z.array(z.string().min(1)).min(1), value: z.unknown() }),
  z.object({ op: z.literal('remove'), part: EvalCaseInputPartSchema, path: z.array(z.string().min(1)).min(1) }),
]);

/** A workspace-relative file path: no leading slash, no `.` or `..` segments, nothing under `.git`. */
export const WorkspaceFilePathSchema = z.string().min(1).max(500).refine(
  (path) => path.startsWith('/') === false
    && path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..')
    && path.split('/')[0] !== '.git',
  { message: 'a relative path inside the workspace, without . or .. segments, not under .git' },
);

/**
 * One change to the workspace a case starts from. `replace` swaps the first
 * occurrence of `search` in a text file and fails when there is none.
 */
export const WorkspaceFileChangeSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('write'), path: WorkspaceFilePathSchema, content: z.string().max(200_000) }),
  z.object({ op: z.literal('delete'), path: WorkspaceFilePathSchema }),
  z.object({ op: z.literal('replace'), path: WorkspaceFilePathSchema, search: z.string().min(1).max(10_000), replace: z.string().max(10_000) }),
]);
export const EvalCaseSplitSchema = z.enum(['dev', 'holdout']);

/**
 * A case synthesized from a production Agent Run: its input and the workspace
 * it started from, with deliberate changes — a missing or extra file, renamed
 * columns, edge values, an instruction injected into the data.
 */
export const PerturbedEvalCaseSpecSchema = z.object({
  name: z.string().min(1).max(200),
  baseAgentRunId: z.string().min(1),
  perturbation: EvalCasePerturbationSchema,
  inputChanges: z.array(EvalCaseInputChangeSchema).max(20).optional(),
  fileChanges: z.array(WorkspaceFileChangeSchema).max(20).optional(),
  expectedOutput: EvalCaseLabelSchema.shape.expectedOutput.optional(),
  expectation: EvalCaseExpectationSchema.default('positive'),
  comparison: EvalCaseComparisonSchema.optional(),
  agreementInstructions: z.string().trim().max(4000).optional(),
  split: EvalCaseSplitSchema.optional(),
});

export function hasPerturbationChange(spec: { inputChanges?: readonly unknown[]; fileChanges?: readonly unknown[] }): boolean {
  return (spec.inputChanges?.length ?? 0) + (spec.fileChanges?.length ?? 0) > 0;
}

export const EvalCaseSchema = EvaluationOwnerSchema.extend(EvalCaseLabelSchema.shape).extend({
  id: z.uuid(),
  name: z.string().min(1).max(200),
  input: EvalCaseInputSchema,
  /** Commit on the workflow's bare repo a trial's run branch starts from; null for an empty workspace. */
  workspaceSeedCommit: z.string().regex(/^[0-9a-f]{7,64}$/).nullable(),
  source: EvalCaseSourceSchema,
  sourceAgentRunId: z.string().nullable(),
  /** Set on a `synthesized` case: what it changed about its source run's input. */
  perturbation: EvalCasePerturbationSchema.nullable(),
  origin: EvaluationOriginSchema,
  split: EvalCaseSplitSchema,
  containsProductionData: z.boolean(),
  archived: z.boolean(),
  createdBy: z.string().min(1),
  createdAt: z.iso.datetime(),
});

/** A saved set of a Step's Eval Cases; an Eval Run runs one of these. */
export const EvalDatasetVersionSchema = EvaluationOwnerSchema.extend({
  id: z.uuid(),
  version: z.number().int().positive(),
  caseIds: z.array(z.uuid()).min(1),
  containsProductionData: z.boolean(),
  createdBy: z.string().min(1),
  createdAt: z.iso.datetime(),
});

/**
 * What an eval trial may do with one MCP server (D6): `live`, optionally with
 * named tools denied; `replay`, answered from the responses a live pass of the
 * same Eval Case recorded — run live, with its denied tools, to record a case
 * that has none; or `deny`. A server the policy does not name is denied.
 */
export const McpEvalServerPolicySchema = z.object({
  mode: z.enum(['live', 'replay', 'deny']),
  denyTools: z.array(z.string().min(1)).optional(),
});

/** One MCP tool call a live trial made, and the result the server gave it. */
export const McpTapeCallSchema = z.object({
  tool: z.string().min(1),
  arguments: z.record(z.string(), z.unknown()),
  result: z.record(z.string(), z.unknown()),
});

/** What one MCP server answered in one live trial: its tool list, then each call in order. */
export const McpTapeSchema = z.object({
  tools: z.array(z.record(z.string(), z.unknown())),
  calls: z.array(McpTapeCallSchema),
});

/**
 * One live trial's recording of one MCP server for one Eval Case (D6).
 * Append-only; a replay merges every recording of the case, newest last.
 */
export const McpRecordingSchema = EvaluationOwnerSchema.extend({
  id: z.uuid(),
  caseId: z.uuid(),
  server: z.string().min(1),
  tape: McpTapeSchema,
  evalRunId: z.uuid(),
  trialId: z.uuid(),
  recordedAt: z.iso.datetime(),
});

/** A call a replayed trial made that no recording answered — it got an error instead. */
export const McpReplayMissSchema = z.object({
  server: z.string().min(1),
  tool: z.string().min(1),
  arguments: z.record(z.string(), z.unknown()),
});

export const McpEvalPolicySchema = EvaluationOwnerSchema.extend({
  servers: z.record(z.string().min(1), McpEvalServerPolicySchema),
  /** An Agent's Evaluation only: the step env its trials run with, as a Workflow Step declares it — secret templates, never values. */
  env: z.record(z.string(), z.string()).default({}),
  updatedBy: z.string().min(1),
  updatedAt: z.iso.datetime(),
});

/**
 * A Step's Acceptance Criteria (D10): what every counted Evaluator must reach —
 * its pass rate, passes over graded trials, and optionally pass^k, the share of
 * cases where every trial passed.
 */
export const AcceptanceCriteriaSchema = z.object({
  minPassRate: z.number().min(0).max(1),
  minPassHatK: z.number().min(0).max(1).optional(),
});

/** The severities Evaluators had before every Evaluator was held to the same floor; only records from then carry one. */
export const LegacyEvaluatorSeveritySchema = z.enum(['critical', 'major', 'minor']);

const LegacyAcceptanceCriteriaSchema = z.object({
  critical: AcceptanceCriteriaSchema.optional(),
  major: AcceptanceCriteriaSchema.optional(),
  minor: AcceptanceCriteriaSchema.optional(),
}).refine((legacy) => legacy.critical !== undefined || legacy.major !== undefined || legacy.minor !== undefined, {
  message: 'set a minimum pass rate',
});

/** Acceptance Criteria exactly as a Step Qualification was signed against: one floor, or one per severity. */
export const SignedAcceptanceCriteriaSchema = z.union([AcceptanceCriteriaSchema, LegacyAcceptanceCriteriaSchema]);

/**
 * Acceptance Criteria as stored. Criteria set before Evaluators lost their
 * severity held one floor per severity; they read as the strictest of them,
 * so no Evaluator is held to less than it was. Signed qualifications keep them
 * as signed (`SignedAcceptanceCriteriaSchema`).
 */
export const StoredAcceptanceCriteriaSchema = z.union([
  AcceptanceCriteriaSchema,
  LegacyAcceptanceCriteriaSchema.transform((legacy) => {
    const floors = [legacy.critical, legacy.major, legacy.minor].filter((floor) => floor !== undefined);
    const passHatKs = floors.flatMap((floor) => (floor.minPassHatK === undefined ? [] : [floor.minPassHatK]));
    return {
      minPassRate: Math.max(...floors.map((floor) => floor.minPassRate)),
      ...(passHatKs.length === 0 ? {} : { minPassHatK: Math.max(...passHatKs) }),
    };
  }),
]);

/** A Step's Acceptance Criteria, set before an Eval Run and frozen into it. Every write is a new version. */
export const AcceptanceCriteriaVersionSchema = EvaluationOwnerSchema.extend({
  version: z.number().int().positive(),
  criteria: StoredAcceptanceCriteriaSchema,
  origin: EvaluationOriginSchema,
  createdBy: z.string().min(1),
  createdAt: z.iso.datetime(),
});

export type EvaluatedStep = z.infer<typeof EvaluatedStepSchema>;
export type EvaluationOrigin = z.infer<typeof EvaluationOriginSchema>;
export type EvaluationBrief = z.infer<typeof EvaluationBriefSchema>;
export type EvaluatorKind = z.infer<typeof EvaluatorKindSchema>;
export type EvaluatorCheck = z.infer<typeof EvaluatorCheckSchema>;
export type SourceApproval = z.infer<typeof SourceApprovalSchema>;
export type EvaluatorOnError = z.infer<typeof EvaluatorOnErrorSchema>;
export type Evaluator = z.infer<typeof EvaluatorSchema>;
export type EvaluatorVersion = z.infer<typeof EvaluatorVersionSchema>;
export type EvalCaseInput = z.infer<typeof EvalCaseInputSchema>;
export type EvalCaseExpectation = z.infer<typeof EvalCaseExpectationSchema>;
export type EvalCaseComparison = z.infer<typeof EvalCaseComparisonSchema>;
export type EvalCaseLabel = z.infer<typeof EvalCaseLabelSchema>;
export type EvalCasePerturbation = z.infer<typeof EvalCasePerturbationSchema>;
export type EvalCaseInputPart = z.infer<typeof EvalCaseInputPartSchema>;
export type EvalCaseInputChange = z.infer<typeof EvalCaseInputChangeSchema>;
export type WorkspaceFileChange = z.infer<typeof WorkspaceFileChangeSchema>;
export type EvalCase = z.infer<typeof EvalCaseSchema>;
export type EvalDatasetVersion = z.infer<typeof EvalDatasetVersionSchema>;
export type McpEvalServerPolicy = z.infer<typeof McpEvalServerPolicySchema>;
export type McpEvalPolicy = z.infer<typeof McpEvalPolicySchema>;
export type McpTapeCall = z.infer<typeof McpTapeCallSchema>;
export type McpTape = z.infer<typeof McpTapeSchema>;
export type McpRecording = z.infer<typeof McpRecordingSchema>;
export type McpReplayMiss = z.infer<typeof McpReplayMissSchema>;
export type AcceptanceCriteria = z.infer<typeof AcceptanceCriteriaSchema>;
export type SignedAcceptanceCriteria = z.infer<typeof SignedAcceptanceCriteriaSchema>;
export type AcceptanceCriteriaVersion = z.infer<typeof AcceptanceCriteriaVersionSchema>;
