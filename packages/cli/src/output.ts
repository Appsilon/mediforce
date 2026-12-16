/**
 * Output helpers — split human-readable vs JSON modes.
 *
 * Each command takes a `--json` flag. When set, the command emits a single
 * JSON object to stdout and nothing else. When unset, it emits human-friendly
 * lines to stderr (status/progress) and stdout (data only when relevant).
 *
 * Errors always go through `printError` — JSON mode emits the structured
 * shape, human mode prints a plain message.
 */

export interface OutputSink {
  stdout: (line: string) => void;
  stderr: (line: string) => void;
}

export const consoleOutput: OutputSink = {
  stdout: (line) => process.stdout.write(`${line}\n`),
  stderr: (line) => process.stderr.write(`${line}\n`),
};

export interface ErrorPayload {
  error: string;
  status?: number;
  body?: unknown;
  cause?: {
    code?: string;
    message: string;
    address?: string;
    port?: number;
    hostname?: string;
  };
  hints?: string[];
}

export function printJson(sink: OutputSink, payload: unknown): void {
  sink.stdout(JSON.stringify(payload, null, 2));
}

/**
 * Print a list of `label: value` rows with the labels padded to the widest
 * label in the array. Used by `*-get` / `*-claim` / `*-cancel` commands to
 * keep their human-mode output visually consistent across the CLI.
 *
 * `undefined` rows are skipped unless `nullDisplay` is set — that lets a
 * caller opt into "show even when the field is missing". `null` always
 * renders as `nullDisplay` (default `(none)`).
 */
export function printKv(
  sink: OutputSink,
  rows: ReadonlyArray<readonly [label: string, value: string | number | null | undefined]>,
  options?: { nullDisplay?: string; indent?: number },
): void {
  const nullDisplay = options?.nullDisplay ?? '(none)';
  const indent = ' '.repeat(options?.indent ?? 2);
  const visible = rows.filter(
    ([, value]) => value !== undefined || options?.nullDisplay !== undefined,
  );
  if (visible.length === 0) return;
  const width = Math.max(...visible.map(([label]) => label.length));
  for (const [label, value] of visible) {
    const rendered = value === null || value === undefined ? nullDisplay : String(value);
    sink.stdout(`${indent}${`${label}:`.padEnd(width + 1)}  ${rendered}`);
  }
}

/**
 * Width of one column in a `padEnd` table: the widest of its header and the
 * values `pick` reads out of `rows`. Used by the `*-list` commands that print
 * a header row followed by aligned data rows.
 */
export function columnWidth<TRow>(
  header: string,
  rows: readonly TRow[],
  pick: (row: TRow) => string,
): number {
  return Math.max(header.length, ...rows.map((row) => pick(row).length));
}

/**
 * Stream contract — load-bearing, do not change without updating tests:
 *
 *   --json mode:  error payload is written to STDOUT (single channel for
 *                 machine consumers; pipe `... | jq` works for both
 *                 success and error responses without flag-juggling).
 *   human mode:   error message is written to STDERR (success output stays
 *                 on stdout uncluttered, so `cmd > out.txt` only captures
 *                 success and `cmd 2> err.log` only captures errors).
 *
 * The regression tests in `__tests__/output.test.ts` and the per-command
 * tests in `__tests__/run-get.test.ts` and
 * `__tests__/workflow-register.test.ts` lock this behaviour in. The
 * top-level `mediforce --help` text also documents this contract under
 * the "Output streams" section so consumers don't have to read code.
 *
 * Rationale:
 *   - JSON mode: a single output channel is what `jq`, log shippers, and
 *     CI parsers expect. Splitting JSON across stdout/stderr breaks them.
 *   - Human mode: separating diagnostics from data lets shell users
 *     compose commands (`cmd | next-tool`) without errors corrupting
 *     the pipe.
 */
export function printError(
  sink: OutputSink,
  payload: ErrorPayload,
  jsonMode: boolean,
): void {
  if (jsonMode) {
    sink.stdout(JSON.stringify(payload, null, 2));
    return;
  }
  const suffix =
    payload.status !== undefined ? ` (HTTP ${String(payload.status)})` : '';
  sink.stderr(`Error${suffix}: ${payload.error}`);
  if (payload.cause !== undefined) {
    sink.stderr(`  Reason: ${formatCause(payload.cause)}`);
  }
  if (payload.hints !== undefined && payload.hints.length > 0) {
    sink.stderr('');
    sink.stderr('Hints:');
    for (const hint of payload.hints) {
      sink.stderr(`  - ${hint}`);
    }
  }
}

/**
 * `onProgress` callback for an assistant `ask` call: narrates each tool call to
 * stderr in human mode, silent in JSON mode (the final result carries
 * everything a machine consumer needs).
 */
export function toolProgressReporter(
  sink: OutputSink,
  jsonMode: boolean,
): (event: { type: string; tool?: string; status?: 'running' | 'done' | 'failed'; error?: string }) => void {
  return (event) => {
    if (jsonMode === true || event.type !== 'tool' || event.status === 'done') return;
    sink.stderr(event.status === 'running' ? `… ${event.tool}` : `✗ ${event.tool}: ${event.error ?? 'failed'}`);
  };
}

function formatCause(cause: NonNullable<ErrorPayload['cause']>): string {
  const details: string[] = [];
  if (cause.code !== undefined) details.push(cause.code);
  if (cause.address !== undefined && cause.port !== undefined) {
    details.push(`${cause.address}:${String(cause.port)}`);
  } else if (cause.hostname !== undefined) {
    details.push(cause.hostname);
  }
  return details.length > 0 ? `${cause.message} (${details.join(' ')})` : cause.message;
}
