import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { evalArithmetic, pathLookup } from '../src/signal/textTemplate.js';
import { pullValue } from './helpers/nodeHarness.js';

/**
 * The formatters step inputs are rendered with (decided: user, 2026-12-05 —
 * step inputs are templates): dot paths into records, format_number
 * (arithmetic over placeholders) and format_record (payload rows).
 */
let logSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => logSpy.mockRestore());

describe('evalArithmetic', () => {
  it.each([
    ['3', 3],
    [' 3 - 1 ', 2],
    ['2 + 3 * 4', 14],
    ['(2 + 3) * 4', 20],
    ['10 / 4', 2.5],
    ['7 % 3', 1],
    ['-2 * -(1 + 1)', 4],
    ['+.5', 0.5],
    ['1.25', 1.25],
  ])('%s = %s', (src, v) => expect(evalArithmetic(src)).toBe(v));

  it.each(['', '  ', 'abc', '3 apples', '1 +', '(1', '1)', '1 / 0', 'alert(1)', '2 ** 3', '1..2', '- '])(
    '%j is not a number',
    (src) => expect(evalArithmetic(src)).toBeNull()
  );
});

describe('pathLookup', () => {
  const lookup = pathLookup((h) => ({ p: { song: 'x', deep: { a: 1 } }, s: 'str' })[h]);
  it('reads into records by own keys', () => {
    expect(lookup('p.song')).toBe('x');
    expect(lookup('p.deep.a')).toBe(1);
    expect(lookup('p.nope')).toBeUndefined();
    expect(lookup('s.length')).toBeUndefined(); // not a record
    expect(lookup('p.toString')).toBeUndefined(); // own keys only
    expect(lookup('missing.x')).toBeUndefined();
  });
});

describe('text_format dot paths', () => {
  it('reads a record port by path', () => {
    expect(
      pullValue('text_format', 'text', {
        template: '${payload.song} by ${payload.who.name} ${payload.none}',
        fields: ['payload'],
        payload: { song: 'Song', who: { name: 'Al' } },
      })
    ).toBe('Song by Al ');
  });
});

describe('text_format escape (a step input that tells viewer text apart)', () => {
  it('puts a backslash before the listed characters and backslashes in values only', () => {
    expect(
      pullValue('text_format', 'text', {
        template: '[robot] ${message} \\[x] ${n}',
        fields: ['message', 'n'],
        message: 'hi [volume=0] a\\b',
        n: 3,
        escape: '[]',
      })
    ).toBe('[robot] hi \\[volume=0\\] a\\\\b \\[x] 3');
  });

  it('changes nothing without escape', () => {
    expect(
      pullValue('text_format', 'text', {
        template: '${message}',
        fields: ['message'],
        message: '[a]',
      })
    ).toBe('[a]');
  });
});

describe('format_number', () => {
  it('evaluates the rendered expression', () => {
    expect(pullValue('format_number', 'value', { template: '${message} - 1', fields: ['message'], message: '3' })).toBe(2);
    expect(pullValue('format_number', 'value', { template: '${a} * ${b.c}', fields: ['a', 'b'], a: 2, b: { c: 5 } })).toBe(10);
    expect(pullValue('format_number', 'value', { template: '7' })).toBe(7);
  });
  it('gives no value for a non-number', () => {
    expect(pullValue('format_number', 'value', { template: '${message}', fields: ['message'], message: 'hello' })).toBeNull();
    expect(pullValue('format_number', 'value', { template: '' })).toBeNull();
    expect(pullValue('format_number', 'value', {})).toBeNull();
  });
});

describe('format_record', () => {
  const rows = [
    { key: 'song', value: '${message}' },
    { key: ' who ', value: 'by ${user}' },
    { key: '', value: 'skipped' },
    'junk',
    { key: 'n', value: 3 },
  ];
  it('renders the rows', () => {
    expect(
      pullValue('format_record', 'record', { templates: rows, fields: ['message', 'user'], message: 'x', user: 'Al' })
    ).toEqual({ song: 'x', who: 'by Al', n: '' });
  });
  it('merges the rows over the base record when forwarding', () => {
    const base = { song: 'old', extra: 1 };
    expect(pullValue('format_record', 'record', { templates: rows.slice(0, 1), base, forward: true, fields: ['message'], message: 'new' })).toEqual({
      song: 'new',
      extra: 1,
    });
    expect(pullValue('format_record', 'record', { templates: [], base, forward: false })).toEqual({});
    // A non-record base passes through when there are no rows.
    expect(pullValue('format_record', 'record', { templates: [], base: 'text', forward: true })).toBe('text');
    expect(pullValue('format_record', 'record', { templates: rows.slice(0, 1), base: 'text', forward: true, fields: ['message'], message: 'm' })).toEqual({
      song: 'm',
    });
    expect(pullValue('format_record', 'record', { forward: true })).toEqual({});
  });
});
