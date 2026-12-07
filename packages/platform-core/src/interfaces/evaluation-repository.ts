import type { EvalRun, EvalRunAcceptance, EvalRunStatus, EvalTrial, EvalTrialStatus } from '../schemas/eval-run';
import type { EvalComparison, EvalComparisonStatus } from '../schemas/eval-comparison';
import type { StepQualification } from '../schemas/step-qualification';
import type {
  AcceptanceCriteriaVersion,
  EvalCase,
  EvalDatasetVersion,
  EvaluationSubject,
  EvaluationBrief,
  Evaluator,
  EvaluatorVersion,
  McpEvalPolicy,
  McpRecording,
  SourceApproval,
} from '../schemas/evaluation';

export interface McpRecordingFilter {
  caseId?: string;
  server?: string;
  limit?: number;
}

export interface McpRecordedCaseFilter {
  evalRunId?: string;
}

export interface McpRecordedCase {
  server: string;
  caseId: string;
}

/**
 * Storage for the Evaluation domain (ADR-0023): Briefs, Evaluators and their
 * versions, Eval Cases, saved Eval Dataset versions, MCP eval policies and
 * recordings, Acceptance Criteria, Eval Runs and Step Qualifications.
 * Every row carries its Step's namespace, so the authorized wrapper gates each
 * call on the namespace it names or the row it returns.
 *
 * Versioned rows are append-only: a Brief, Acceptance Criteria or Evaluator
 * change is a new version, and the only in-place writes are the ones that do
 * not change what was checked — archiving, a source approval. A signed Step Qualification is never changed.
 */
export interface EvaluationRepository {
  appendBrief(brief: EvaluationBrief): Promise<EvaluationBrief>;
  /** Newest first. */
  listBriefs(subject: EvaluationSubject): Promise<EvaluationBrief[]>;

  createEvaluator(evaluator: Evaluator, firstVersion: EvaluatorVersion): Promise<void>;
  getEvaluator(id: string): Promise<Evaluator | null>;
  listEvaluators(subject: EvaluationSubject): Promise<Evaluator[]>;
  setEvaluatorArchived(id: string, archived: boolean): Promise<void>;
  setEvaluatorProduction(id: string, settings: Pick<Evaluator, 'runInProduction' | 'onError'>): Promise<void>;
  appendEvaluatorVersion(version: EvaluatorVersion): Promise<EvaluatorVersion>;
  /** Oldest first. */
  listEvaluatorVersions(evaluatorId: string): Promise<EvaluatorVersion[]>;
  setSourceApproval(evaluatorId: string, version: number, approval: SourceApproval): Promise<void>;

  createCase(evalCase: EvalCase): Promise<EvalCase>;
  getCase(id: string): Promise<EvalCase | null>;
  /** Newest first, archived cases included. */
  listCases(subject: EvaluationSubject): Promise<EvalCase[]>;
  setCaseArchived(id: string, archived: boolean): Promise<void>;

  appendDatasetVersion(dataset: EvalDatasetVersion): Promise<EvalDatasetVersion>;
  getDatasetVersion(id: string): Promise<EvalDatasetVersion | null>;
  /** Newest first. */
  listDatasetVersions(subject: EvaluationSubject): Promise<EvalDatasetVersion[]>;

  getMcpPolicy(subject: EvaluationSubject): Promise<McpEvalPolicy | null>;
  putMcpPolicy(policy: McpEvalPolicy): Promise<McpEvalPolicy>;

  appendMcpRecording(recording: McpRecording): Promise<void>;
  /** Oldest first; narrowed to one case and one server when `filter` names them, and to the newest `limit`. */
  listMcpRecordings(subject: EvaluationSubject, filter?: McpRecordingFilter): Promise<McpRecording[]>;
  /** Each server and Eval Case the Step has a recording for, once — without the tapes; only one Eval Run's when `filter` names it. */
  listMcpRecordedCases(subject: EvaluationSubject, filter?: McpRecordedCaseFilter): Promise<McpRecordedCase[]>;

  appendAcceptanceCriteria(criteria: AcceptanceCriteriaVersion): Promise<AcceptanceCriteriaVersion>;
  /** Newest first. */
  listAcceptanceCriteria(subject: EvaluationSubject): Promise<AcceptanceCriteriaVersion[]>;

  createQualification(qualification: StepQualification): Promise<StepQualification>;
  /** Newest first. */
  listQualifications(subject: EvaluationSubject): Promise<StepQualification[]>;

  createEvalRun(run: EvalRun, trials: readonly EvalTrial[]): Promise<void>;
  getEvalRun(id: string): Promise<EvalRun | null>;
  /** Newest first. */
  listEvalRuns(subject: EvaluationSubject): Promise<EvalRun[]>;
  /**
   * Every Eval Run the heartbeat must move on, across workspaces: the running
   * ones, and any other — a cancelled one — with a trial still running or scoring.
   * Never one of a deleted workspace: its delete ends them.
   */
  listEvalRunIdsToDrive(): Promise<string[]>;
  /** Applies `patch` only while the run is in `from`; true when it did. */
  transitionEvalRun(
    id: string,
    from: EvalRunStatus,
    patch: Partial<Pick<EvalRun, 'status' | 'startedAt' | 'completedAt'>>,
  ): Promise<boolean>;
  /** Atomically adds a trial's cost to the run's spend. */
  addEvalRunSpend(id: string, usd: number): Promise<void>;
  setEvalRunAcceptance(id: string, acceptance: EvalRunAcceptance): Promise<void>;
  /** The runs a Comparison prepared, oldest first. */
  listEvalRunsOfComparison(comparisonId: string): Promise<EvalRun[]>;

  createComparison(comparison: EvalComparison): Promise<void>;
  getComparison(id: string): Promise<EvalComparison | null>;
  /** Newest first. */
  listComparisons(subject: EvaluationSubject): Promise<EvalComparison[]>;
  /** Applies `patch` only while the Comparison is in `from`; true when it did. */
  transitionComparison(
    id: string,
    from: EvalComparisonStatus,
    patch: Partial<Pick<EvalComparison, 'status' | 'startedAt' | 'completedAt'>>,
  ): Promise<boolean>;

  /** By case, then trial index. */
  listTrials(evalRunId: string): Promise<EvalTrial[]>;
  getTrialByInstanceId(processInstanceId: string): Promise<EvalTrial | null>;
  /** Applies `patch` only while the trial is in `from`; true when it did. */
  transitionTrial(
    id: string,
    from: EvalTrialStatus,
    patch: Partial<Omit<EvalTrial, 'id' | 'evalRunId' | 'caseId' | 'trialIndex'>>,
  ): Promise<boolean>;
  /** Takes over a `scoring` claim made before `staleBefore`, restamping it `now` and counting the attempt; true when it did. */
  renewScoringClaim(id: string, staleBefore: string, now: string): Promise<boolean>;
}
