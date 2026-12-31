import { describe, it, expect, vi } from 'vitest';
import type { LlmClient } from '../../interfaces/step-executor-plugin';
import { mockResultForOutputSchema, repairOutput, validateOutputSchema } from '../output-schema';

describe('validateOutputSchema', () => {
  const schema = {
    type: 'object',
    required: ['articles', 'metadata'],
    properties: {
      articles: { type: 'array' },
      metadata: { type: 'object' },
    },
  };

  it('returns null for valid structured output', () => {
    expect(validateOutputSchema({ articles: [], metadata: {} }, schema)).toBeNull();
  });

  it('returns null for valid JSON inside raw wrapper', () => {
    const raw = JSON.stringify({ articles: [{ id: 1 }], metadata: { count: 1 } });
    expect(validateOutputSchema({ raw }, schema)).toBeNull();
  });

  it('returns error for empty output', () => {
    expect(validateOutputSchema({}, schema)).toBe('output is empty');
  });

  it('returns error for non-JSON raw string', () => {
    expect(validateOutputSchema({ raw: "I'll process each source sequentially." }, schema))
      .toBe('output is not valid JSON');
  });

  it('returns error for missing required keys', () => {
    const raw = JSON.stringify({ articles: [] });
    expect(validateOutputSchema({ raw }, schema)).toBe('missing required keys: metadata');
  });

  it('returns error for wrong type', () => {
    const raw = JSON.stringify({ articles: 'not an array', metadata: {} });
    expect(validateOutputSchema({ raw }, schema)).toBe('property "articles" expected array, got string');
  });

  it('passes when no required keys specified', () => {
    const looseSchema = { type: 'object', properties: { report: { type: 'string' } } };
    expect(validateOutputSchema({ report: 'hello' }, looseSchema)).toBeNull();
  });

  it('returns error when raw is an array instead of object', () => {
    expect(validateOutputSchema({ raw: '[]' }, schema))
      .toBe('expected object, got array');
  });

  it('returns error when raw is null', () => {
    expect(validateOutputSchema({ raw: null } as Record<string, unknown>, schema))
      .toBe('output is empty');
  });

  it('returns error when raw is undefined', () => {
    expect(validateOutputSchema({ raw: undefined } as Record<string, unknown>, schema))
      .toBe('output is empty');
  });

  it('returns error when raw is a primitive JSON value', () => {
    expect(validateOutputSchema({ raw: '42' }, schema))
      .toBe('output is not valid JSON');
  });

  it.each([
    ['boolean', 'yes', 'property "flag" expected boolean, got string'],
    ['integer', 2.5, 'property "flag" expected integer, got number'],
    ['integer', '3', 'property "flag" expected integer, got string'],
    ['null', 0, 'property "flag" expected null, got number'],
    ['number', null, 'property "flag" expected number, got null'],
    ['object', [], 'property "flag" expected object, got array'],
  ])('rejects a %s property holding %j', (type, value, message) => {
    const typedSchema = { type: 'object', properties: { flag: { type } } };
    expect(validateOutputSchema({ flag: value }, typedSchema)).toBe(message);
  });

  it.each([
    ['boolean', false],
    ['integer', 3],
    ['null', null],
    ['number', 2.5],
  ])('accepts a %s property holding %j', (type, value) => {
    const typedSchema = { type: 'object', properties: { flag: { type } } };
    expect(validateOutputSchema({ flag: value }, typedSchema)).toBeNull();
  });
});

describe('repairOutput', () => {
  it('repairs from the last object of an answer that quotes another first', async () => {
    const llm: LlmClient = { complete: vi.fn<LlmClient['complete']>().mockResolvedValue({ content: 'I kept {"term": "x"} and wrote:\n{"term": "x", "grade": 3}', model: 'repair-model', usage: { promptTokens: 1, completionTokens: 1 } }) };
    const repair = await repairOutput(llm, 'm', { term: 'x', grade: 3 }, { type: 'object', required: ['term', 'grade'] }, 'missing required keys: grade');
    expect(repair).toMatchObject({ ok: true, result: { term: 'x', grade: 3 } });
  });

  const schema = {
    type: 'object',
    required: ['grade', 'serious', 'term'],
    properties: { grade: { type: 'integer' }, serious: { type: 'boolean' }, term: { type: 'string' } },
  };

  function answering(content: string): LlmClient {
    return { complete: vi.fn<LlmClient['complete']>().mockResolvedValue({ content, model: 'repair-model', usage: { promptTokens: 1, completionTokens: 1 } }) };
  }

  it('accepts a reshape that only renames keys and converts types', async () => {
    const original = { ctcae_grade: '3', is_serious: 'true', ae_term: 'Neutropenia' };

    const llm = answering('{"grade": 3, "serious": true, "term": "Neutropenia"}');
    const repair = await repairOutput(llm, 'm', original, schema, 'missing required keys: grade, serious, term');

    expect(repair).toEqual({ ok: true, result: { grade: 3, serious: true, term: 'Neutropenia' }, model: 'repair-model' });
    expect(llm.complete).toHaveBeenCalledWith(expect.any(Array), 'm', { temperature: 0 });
  });

  it('pulls values out of a prose result', async () => {
    const original = { raw: 'Neutropenia, CTCAE grade 3, serious: true.' };

    const repair = await repairOutput(
      answering('{"grade": 3, "serious": true, "term": "Neutropenia"}'), 'm', original, schema, 'output is not valid JSON',
    );

    expect(repair.ok).toBe(true);
  });

  it('rejects a reshape that carries a value the result never stated', async () => {
    const original = { ctcae_grade: 3, ae_term: 'Neutropenia' };

    const repair = await repairOutput(
      answering('{"grade": 3, "serious": false, "term": "Febrile neutropenia"}'), 'm', original, schema, 'missing required keys: serious, term',
    );

    expect(repair).toEqual({
      ok: false,
      reason: 'it introduced values the result does not contain: false, "Febrile neutropenia"',
    });
  });
});

describe('mockResultForOutputSchema', () => {
  it('fills required keys, the first enum value and nested objects, and passes validation', () => {
    const schema = {
      type: 'object',
      required: ['classification', 'scriptFailedFlag', 'detail', 'undeclared'],
      properties: {
        classification: { type: 'string', enum: ['pass', 'fail'] },
        scriptFailedFlag: { type: 'boolean' },
        score: { type: 'number' },
        tags: { type: 'array' },
        detail: {
          type: 'object',
          required: ['reason'],
          properties: { reason: { type: 'string' } },
        },
      },
    };

    const result = mockResultForOutputSchema(schema, 'self-diagnostics');

    expect(result).toEqual({
      classification: 'pass',
      scriptFailedFlag: false,
      score: 0,
      tags: [],
      detail: { reason: '' },
      undeclared: '',
      mock: true,
      summary: 'Mock output for step self-diagnostics',
    });
    expect(validateOutputSchema(result, schema)).toBeNull();
  });

  it('drops the mock/summary markers when the schema forbids extra keys', () => {
    const schema = {
      type: 'object',
      required: ['findings'],
      properties: { findings: { type: 'array' } },
      additionalProperties: false,
    };

    expect(mockResultForOutputSchema(schema, 'step-1')).toEqual({ findings: [] });
  });

  it('keeps the markers when the schema declares them', () => {
    const schema = {
      type: 'object',
      required: ['mock', 'summary'],
      properties: { mock: { type: 'boolean' }, summary: { type: 'string' } },
      additionalProperties: false,
    };

    expect(mockResultForOutputSchema(schema, 'step-1')).toEqual({
      mock: true,
      summary: 'Mock output for step step-1',
    });
  });
});
