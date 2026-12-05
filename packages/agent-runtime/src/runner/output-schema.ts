import { z } from 'zod';
import {
  OutputSchemaPropertyTypeSchema,
  type OutputSchemaPropertyType,
  type OutputSchemaShape,
} from '@mediforce/platform-core';
import type { LlmClient, LlmMessage } from '../interfaces/step-executor-plugin';
import { parseAnswer } from './llm-answer';

const TYPE_CHECKS: Record<OutputSchemaPropertyType, (value: unknown) => boolean> = {
  string: (value) => typeof value === 'string',
  number: (value) => typeof value === 'number',
  integer: (value) => Number.isInteger(value),
  boolean: (value) => typeof value === 'boolean',
  null: (value) => value === null,
  array: (value) => Array.isArray(value),
  object: (value) => typeof value === 'object' && value !== null && Array.isArray(value) === false,
};

function jsonTypeOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

/** Checks an output against the structural JSON Schema subset shared by cowork
 *  artifacts and `agent.outputSchema`. Returns the first violation, or `null`. */
export function validateOutputSchema(
  output: Record<string, unknown>,
  schema: OutputSchemaShape,
): string | null {
  let data = output;

  if ('raw' in output && typeof output.raw === 'string' && Object.keys(output).length === 1) {
    try {
      const parsed = JSON.parse(output.raw);
      if (Array.isArray(parsed)) return 'expected object, got array';
      if (typeof parsed !== 'object' || parsed === null) return 'output is not valid JSON';
      data = parsed as Record<string, unknown>;
    } catch {
      return 'output is not valid JSON';
    }
  }

  if (Object.keys(data).length === 0
    || (Object.keys(data).length === 1 && 'raw' in data && (data.raw === '' || data.raw == null))) {
    return 'output is empty';
  }

  const required = schema.required ?? [];
  const missing = required.filter((key) => !(key in data));
  if (missing.length > 0) return `missing required keys: ${missing.join(', ')}`;

  const properties = schema.properties ?? {};
  for (const [key, spec] of Object.entries(properties)) {
    if (!(key in data)) continue;
    // Cowork's looser schema can name a type outside the subset; it goes unchecked.
    const expectedType = OutputSchemaPropertyTypeSchema.safeParse(spec.type);
    if (expectedType.success === false) continue;

    const value = data[key];
    if (TYPE_CHECKS[expectedType.data](value) === false) {
      return `property "${key}" expected ${expectedType.data}, got ${jsonTypeOf(value)}`;
    }
  }

  return null;
}

type LooseSchema = Record<string, unknown>;

function asLooseSchema(value: unknown): LooseSchema | null {
  return typeof value === 'object' && value !== null && Array.isArray(value) === false
    ? value as LooseSchema
    : null;
}

/** A type-appropriate placeholder for one property spec. The schema type only
 *  names `type`, but definitions carry the rest of JSON Schema through as
 *  guidance (`enum`, `const`, `default`, nested `properties`/`required`), so
 *  read those too: a mock that ignores an enum hands downstream gates a value
 *  the schema never allows. */
function placeholderFor(spec: LooseSchema | null): unknown {
  if (spec === null) return '';
  if ('const' in spec) return spec.const;
  if (Array.isArray(spec.enum) && spec.enum.length > 0) return spec.enum[0];
  if ('default' in spec) return spec.default;
  switch (spec.type) {
    case 'string': return '';
    case 'number':
    case 'integer': return 0;
    case 'boolean': return false;
    case 'null': return null;
    case 'array': return [];
    case 'object': return mockObject(spec);
    default: return 'properties' in spec || 'required' in spec ? mockObject(spec) : '';
  }
}

/** Every declared property filled with a placeholder, plus any required key
 *  the schema does not declare. */
function mockObject(schema: LooseSchema): Record<string, unknown> {
  const properties = asLooseSchema(schema.properties) ?? {};
  const result: Record<string, unknown> = {};
  for (const [key, spec] of Object.entries(properties)) {
    result[key] = placeholderFor(asLooseSchema(spec));
  }
  const required = Array.isArray(schema.required) ? schema.required : [];
  for (const key of required) {
    if (typeof key === 'string' && !(key in result)) result[key] = '';
  }
  return result;
}

/**
 * The result a mocked agent step returns when the step declares
 * `agent.outputSchema`: shaped like the schema, so a Dry Run (or `MOCK_AGENT`)
 * gets past the step and the transitions and gates after it receive the data
 * the schema declares — instead of a generic payload that fails validation
 * and sends the runner off to reshape it with a real LLM call. The usual
 * `mock`/`summary` markers ride along only where the schema allows them:
 * undeclared, they need extra keys to be allowed; declared, they keep the
 * marker value when their spec is a plain boolean/string.
 */
export function mockResultForOutputSchema(
  schema: OutputSchemaShape,
  stepId: string,
): Record<string, unknown> {
  const loose = schema as LooseSchema;
  const result = mockObject(loose);
  const properties = asLooseSchema(loose.properties) ?? {};
  const allowsExtraKeys = loose.additionalProperties !== false;
  const marker = (key: string, type: string, value: unknown) => {
    if (!(key in properties)) {
      if (allowsExtraKeys) result[key] = value;
      return;
    }
    const spec = asLooseSchema(properties[key]);
    const plain = spec === null
      || ((spec.type === undefined || spec.type === type)
        && !('const' in spec) && !('enum' in spec) && !('default' in spec));
    if (plain) result[key] = value;
  };
  marker('mock', 'boolean', true);
  marker('summary', 'string', `Mock output for step ${stepId}`);
  return result;
}

type Leaf = string | number | boolean;

function leavesOf(value: unknown): Leaf[] {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return [value];
  if (Array.isArray(value)) return value.flatMap(leavesOf);
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(leavesOf);
  return [];
}

/**
 * The values of a reshaped result the original never states, as JSON: a
 * string must appear inside one of the original's strings, a number or boolean
 * must be one of its values or be written in one of its strings. What the
 * repair prompt asks for, checked rather than trusted.
 */
function introducedValues(original: Record<string, unknown>, repaired: Record<string, unknown>): string[] {
  const originalLeaves = leavesOf(original);
  const originalTexts = originalLeaves.map((leaf) => String(leaf).toLowerCase());
  const stated = (leaf: Leaf) => {
    if (typeof leaf === 'string') return originalTexts.some((text) => text.includes(leaf.toLowerCase()));
    if (originalLeaves.includes(leaf)) return true;
    const written = new RegExp(`(^|[^\\w.])${String(leaf).replace('.', '\\.')}($|[^\\w])`, 'i');
    return originalTexts.some((text) => written.test(text));
  };
  return leavesOf(repaired).filter((leaf) => stated(leaf) === false).map((leaf) => JSON.stringify(leaf));
}

/**
 * What the model that reshapes a result is sent: the schema, the violation
 * and the rejected result, with the rule that it may only rearrange what the
 * result already says — a key it cannot fill from there stays missing, so the
 * reshaped result fails validation instead of carrying an invented value.
 */
export function outputRepairMessages(
  result: Record<string, unknown>,
  schema: OutputSchemaShape,
  violation: string,
): LlmMessage[] {
  return [
    {
      role: 'system',
      content: [
        'An AI agent in a pharmaceutical workflow returned a JSON result that was rejected because it does not match the JSON Schema its step requires.',
        `Why it was rejected: ${violation}`,
        [
          'Return the same result reshaped to match the schema. Only rename, move or restructure keys,',
          'convert a value to the type the schema names, or copy a value the result states word for word.',
          'Never invent, infer, summarise or reword findings, values or judgments:',
          'if a required key cannot be filled with a value the result states, leave it out.',
          'Keep every other key and value as it is.',
        ].join(' '),
        'Answer with the corrected JSON object and nothing else.',
      ].join('\n\n'),
    },
    {
      role: 'user',
      content: [
        `JSON Schema:\n\`\`\`json\n${JSON.stringify(schema, null, 2)}\n\`\`\``,
        `Rejected result:\n\`\`\`json\n${JSON.stringify(result, null, 2)}\n\`\`\``,
      ].join('\n\n'),
    },
  ];
}

export type OutputRepair =
  | { ok: true; result: Record<string, unknown>; model: string }
  | { ok: false; reason: string };

/**
 * Reshapes a result that broke `agent.outputSchema` with one LLM call instead
 * of rerunning the agent (ADR-0023 D13), then validates it again and checks it
 * carries no value the result did not state. `ok: false` says why the result
 * still cannot be used.
 */
export async function repairOutput(
  llm: LlmClient,
  model: string,
  result: Record<string, unknown>,
  schema: OutputSchemaShape,
  violation: string,
): Promise<OutputRepair> {
  let content: string;
  let answeredBy: string;
  try {
    const response = await llm.complete(outputRepairMessages(result, schema, violation), model, { temperature: 0 });
    content = response.content;
    answeredBy = response.model;
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
  const repaired = parseAnswer(content, z.record(z.string(), z.unknown()));
  if (repaired === null) return { ok: false, reason: 'the answer was not a JSON object' };
  const remaining = validateOutputSchema(repaired, schema);
  if (remaining !== null) return { ok: false, reason: remaining };
  const introduced = introducedValues(result, repaired);
  if (introduced.length > 0) {
    return { ok: false, reason: `it introduced values the result does not contain: ${introduced.join(', ')}` };
  }
  return { ok: true, result: repaired, model: answeredBy };
}
