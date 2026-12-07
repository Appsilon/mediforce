/**
 * The files a container step and the engine hand each other through `/output`
 * (ADR-0030): the engine seeds `input.json` and `previous_run.json`, the step
 * writes `result.json`. Every engine-side read and write goes through these
 * schemas, so a change to either side's shape fails a test, not a run.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

export const INPUT_FILE_NAME = 'input.json';
export const PREVIOUS_RUN_FILE_NAME = 'previous_run.json';
export const RESULT_FILE_NAME = 'result.json';

/** An uploaded file as the step sees it: `localPath` is where it can open it. */
export const StepInputFileEntrySchema = z.looseObject({
  name: z.string(),
  downloadUrl: z.string().optional(),
  localPath: z.string().optional(),
});

/** `/output/input.json` — the step input. Keys the engine adds are typed; the
 *  rest is whatever the workflow put there. */
export const StepInputFileSchema = z.looseObject({
  /** Each earlier step's latest result, by step id. */
  steps: z.record(z.string(), z.unknown()).optional(),
  files: z.array(StepInputFileEntrySchema).optional(),
});
export type StepInputFile = z.infer<typeof StepInputFileSchema>;

/** `/output/previous_run.json` — the `inputForNextRun` carry-over; `{}` on a first run. */
export const PreviousRunFileSchema = z.record(z.string(), z.unknown());
export type PreviousRunFile = z.infer<typeof PreviousRunFileSchema>;

/** `/output/result.json` — one JSON object. `confidence` and
 *  `confidence_rationale` are reserved: they move onto the envelope, and the
 *  rest is the result. A reserved key of the wrong type is dropped, not fatal. */
export const StepResultFileSchema = z
  .record(z.string(), z.unknown())
  .transform(({ confidence, confidence_rationale: confidenceRationale, ...result }) => ({
    result,
    confidence: typeof confidence === 'number' ? confidence : undefined,
    confidenceRationale: typeof confidenceRationale === 'string' ? confidenceRationale : undefined,
  }));
export type StepResultFile = z.output<typeof StepResultFileSchema>;

function toJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/** Writes the input even when it breaks the schema — a run that works today
 *  must not start failing — and warns with the Zod issues instead. */
export async function writeStepInputFile(stepOutputDir: string, input: StepInputFile): Promise<void> {
  const checked = StepInputFileSchema.safeParse(input);
  if (checked.success === false) {
    console.warn(`[step-io] ${INPUT_FILE_NAME} does not match StepInputFileSchema; writing it unchanged`, checked.error.issues);
  }
  await writeFile(join(stepOutputDir, INPUT_FILE_NAME), toJson(input), 'utf-8');
}

export async function readStepInputFile(stepOutputDir: string): Promise<StepInputFile> {
  const contents = await readFile(join(stepOutputDir, INPUT_FILE_NAME), 'utf-8');
  return StepInputFileSchema.parse(JSON.parse(contents));
}

export async function writePreviousRunFile(stepOutputDir: string, previousRun: PreviousRunFile): Promise<void> {
  await writeFile(join(stepOutputDir, PREVIOUS_RUN_FILE_NAME), toJson(PreviousRunFileSchema.parse(previousRun)), 'utf-8');
}

/** The step's result file as the step wrote it, untransformed. Throws when it
 *  is missing (with the read error as `cause`), invalid JSON, or not an object (ADR-0030). */
export async function readStepResultObject(stepOutputDir: string): Promise<Record<string, unknown>> {
  let contents: string;
  try {
    contents = await readFile(join(stepOutputDir, RESULT_FILE_NAME), 'utf-8');
  } catch (error) {
    throw new Error(`agent wrote no ${RESULT_FILE_NAME}`, { cause: error });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(contents);
  } catch {
    throw new Error(`${RESULT_FILE_NAME} is not valid JSON`);
  }
  const record = z.record(z.string(), z.unknown()).safeParse(parsed);
  if (record.success === false) throw new Error(`${RESULT_FILE_NAME} is not a JSON object`);
  return record.data;
}

/** The step's result file, with the reserved keys moved onto the envelope. */
export async function readStepResultFile(stepOutputDir: string): Promise<StepResultFile> {
  return StepResultFileSchema.parse(await readStepResultObject(stepOutputDir));
}

/** Overwrite the step's result file — the inverse of `readStepResultFile`. */
export async function writeStepResultFile(stepOutputDir: string, file: StepResultFile): Promise<void> {
  const { result, confidence, confidenceRationale } = file;
  await writeFile(
    join(stepOutputDir, RESULT_FILE_NAME),
    toJson({ ...result, confidence, confidence_rationale: confidenceRationale }),
    'utf-8',
  );
}
