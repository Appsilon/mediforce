import { z } from 'zod';
import {
  AttachmentSchema,
  CompleteHumanTaskPayloadSchema,
  FileUploadUiConfigSchema,
  type CompleteHumanTaskPayload,
  type HumanTask,
} from '@mediforce/platform-core';
import { DEFAULT_VERDICT_KEYS, isEmptyAgentReview, resolveTaskKind } from './complete-human-task';

type StepParam = NonNullable<HumanTask['params']>[number];
type PayloadKind = CompleteHumanTaskPayload['kind'];

const NON_BLANK = /\S/;

/**
 * The completion payload one task accepts, as a Zod schema — the
 * `CompleteHumanTaskPayloadSchema` variant `resolveTaskKind` picks, narrowed
 * to this task's verdicts, comment rules, required params, option range and
 * upload limits.
 *
 * It describes, it does not enforce: `completeHumanTask` keeps its own
 * validation. Where the UI asks for more than the engine checks (a required
 * param, an option picked before approving), the schema follows the UI, so a
 * payload valid against it is one the engine accepts and the UI would send.
 */
export function buildCompletionPayloadSchema(task: HumanTask): z.ZodType {
  switch (resolveTaskKind(task)) {
    case 'verdict':
      return anyOf(allowedVerdicts(task).map((verdict) => verdictVariant(task, verdict.key).extend({
        verdict: z.literal(verdict.key),
        comment: commentSchema(verdict.requiresComment),
      })));
    case 'verdict-with-params':
      return anyOf(allowedVerdicts(task).map((verdict) => payloadVariant('verdict-with-params').extend({
        verdict: z.literal(verdict.key),
        comment: commentSchema(verdict.requiresComment),
        paramValues: paramValuesSchema(task.params ?? [], (param) =>
          param.required === true || param.requiredForVerdicts?.includes(verdict.key) === true),
      })));
    case 'params':
      return payloadVariant('params').extend({
        paramValues: paramValuesSchema(task.params ?? [], (param) => param.required === true),
      });
    case 'upload':
      return payloadVariant('upload').extend({ attachments: attachmentsSchema(task) });
    case 'assignment':
      return payloadVariant('assignment');
    case 'rows':
      return payloadVariant('rows');
  }
}

function payloadVariant(kind: PayloadKind): z.ZodObject {
  const variant = CompleteHumanTaskPayloadSchema.options.find((option) => option.shape.kind.value === kind);
  if (variant === undefined) throw new Error(`CompleteHumanTaskPayloadSchema has no '${kind}' variant`);
  return variant;
}

function anyOf(variants: z.ZodObject[]): z.ZodType {
  if (variants.length === 1) return variants[0];
  if (variants.length === 0) return z.never();
  return z.union(variants);
}

/** The task's verdicts, minus `approve` on an L3 review whose agent produced
 *  nothing — the engine refuses to rubber-stamp an empty result. */
function allowedVerdicts(task: HumanTask): Array<{ key: string; requiresComment: boolean }> {
  const verdicts = task.verdicts
    ?? DEFAULT_VERDICT_KEYS.map((key) => ({ key, requiresComment: false }));
  if (isEmptyAgentReview(task) === false) return verdicts;
  return verdicts.filter((verdict) => verdict.key !== 'approve');
}

function commentSchema(requiresComment: boolean): z.ZodType {
  return requiresComment ? z.string().regex(NON_BLANK) : z.string().optional();
}

/** `selectedIndex` only where the task has options. Picking one is how a
 *  selection task is approved; any other verdict may still name one. */
function verdictVariant(task: HumanTask, verdictKey: string): z.ZodObject {
  const variant = payloadVariant('verdict');
  const optionCount = task.options?.length ?? 0;
  if (optionCount === 0) return variant.omit({ selectedIndex: true });
  const index = z.number().int().min(0).max(optionCount - 1);
  const pickRequired = task.selection !== undefined && verdictKey === 'approve';
  return variant.extend({ selectedIndex: pickRequired ? index : index.optional() });
}

function paramValuesSchema(
  params: readonly StepParam[],
  isRequired: (param: StepParam) => boolean,
): z.ZodType {
  const shape: Record<string, z.ZodType> = {};
  for (const param of params) {
    const value = paramValueSchema(param, isRequired(param));
    shape[param.name] = isRequired(param) ? value : value.optional();
  }
  return z.looseObject(shape);
}

/** Value types as the param form submits them: a picked option, an ISO
 *  datetime and the JSON text of an `object` param all arrive as strings. A
 *  widget hint this does not know stays unconstrained rather than guessed. */
function paramValueSchema(param: StepParam, required: boolean): z.ZodType {
  const options = param.options ?? [];
  switch (param.type) {
    case 'number':
      return z.number();
    case 'boolean':
      return z.boolean();
    case 'multiselect':
      return z.array(options.length > 0 ? z.enum(options) : z.string());
    case 'select':
      return options.length > 0 ? z.enum(options) : textSchema(required);
    case 'string':
    case 'textarea':
    case 'date':
    case 'datetime':
    case 'object':
      return textSchema(required);
    default:
      return z.unknown();
  }
}

function textSchema(required: boolean): z.ZodType {
  return required ? z.string().regex(NON_BLANK) : z.string();
}

function attachmentsSchema(task: HumanTask): z.ZodType {
  const config = FileUploadUiConfigSchema.safeParse(task.ui?.config ?? {}).data ?? {};
  const acceptedTypes = config.acceptedTypes ?? [];
  const item = acceptedTypes.length === 0
    ? AttachmentSchema
    : anyOf(acceptedTypes.map(acceptedAttachmentSchema));
  const list = z.array(item).min(Math.max(1, config.minFiles ?? 0));
  return config.maxFiles === undefined ? list : list.max(config.maxFiles);
}

/** One `acceptedTypes` entry, matched the way `validateUploadPayload` does:
 *  `.ext` by file name (any case), `type/*` by MIME prefix, else exact MIME. */
function acceptedAttachmentSchema(accepted: string): z.ZodObject {
  if (accepted.startsWith('.')) {
    return AttachmentSchema.extend({ name: z.string().regex(caseInsensitiveSuffix(accepted)) });
  }
  if (accepted.endsWith('/*')) {
    return AttachmentSchema.extend({ type: z.string().regex(new RegExp(`^${escapeRegExp(accepted.slice(0, -1))}`)) });
  }
  return AttachmentSchema.extend({ type: z.literal(accepted) });
}

/** JSON Schema patterns carry no flags, so case-insensitivity is spelled out
 *  per letter: `.CSV` → `\.[cC][sS][vV]$`. */
function caseInsensitiveSuffix(suffix: string): RegExp {
  const pattern = [...suffix].map((char) => {
    const lower = char.toLowerCase();
    const upper = char.toUpperCase();
    return lower === upper ? escapeRegExp(char) : `[${lower}${upper}]`;
  }).join('');
  return new RegExp(`${pattern}$`);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}
