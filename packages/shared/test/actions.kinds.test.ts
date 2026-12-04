import { describe, it, expect } from 'vitest';
import * as A from '../src/actions';

/**
 * The matchers the chat / redemption triggers use, and what each built-in
 * trigger normalizes and derives. (The assembled graphs are covered by
 * actions.model.test.ts; their behaviour end to end by the backend's
 * actions.kinds.test.ts.)
 */
const trig = (type: string, over: Record<string, unknown> = {}) =>
  A.normalizeActionSettings({ trigger: { type, ...over }, steps: [] }).trigger as Record<string, any>;
const derived = (type: string, over: Record<string, unknown> = {}) => trig(type, over).derived as Record<string, unknown>;

describe('matchers', () => {
  it('escapeRegExp escapes syntax characters only (valid with the u flag)', () => {
    expect(new RegExp(A.escapeRegExp('a+b (c)?')).test('a+b (c)?')).toBe(true);
    expect(() => new RegExp(A.escapeRegExp('a-b/c'), 'u')).not.toThrow();
  });

  it('commandNames strips "!", splits aliases, drops empties and duplicates', () => {
    expect(A.commandNames('!hug', 'cuddle, !Snuggle  HUG,,')).toEqual(['hug', 'cuddle', 'Snuggle']);
    expect(A.commandNames('', '')).toEqual([]);
    expect(A.commandNames(7, null)).toEqual([]);
  });

  it('commandPattern matches exactly one name, case-insensitively', () => {
    const re = new RegExp(A.commandPattern(['hug', 'c.d']), 'i');
    expect(re.test('HUG')).toBe(true);
    expect(re.test('hugs')).toBe(false);
    expect(re.test('c.d')).toBe(true);
    expect(re.test('cxd')).toBe(false); // escaped
    expect(A.commandPattern([])).toBe('');
  });

  it('fullTextPattern anchors the pattern to the whole text', () => {
    expect(A.fullTextPattern('ab')).toBe('^(?:ab)$');
    expect(A.fullTextPattern('')).toBe('');
  });

  it('keywordPattern finds whole words / phrases / emotes, case-insensitively', () => {
    const re = new RegExp(A.keywordPattern(A.keywordList('LUL, :), good night, Kappa')), A.KEYWORD_FLAGS);
    expect(re.test('haha lul')).toBe(true);
    expect(re.test('LUL!')).toBe(true);
    expect(re.test('LULZ')).toBe(false);
    expect(re.test('xLUL')).toBe(false);
    expect(re.test('bye :)')).toBe(true);
    expect(re.test('good   night')).toBe(true);
    expect(re.test('ÜLUL')).toBe(false); // letters beyond ASCII count as word chars
    expect(A.keywordPattern([])).toBe('');
    expect(A.keywordList(' a ,\nb\n, A ,')).toEqual(['a', 'b']);
  });

  it('rewardPattern matches the title exactly, case-insensitively', () => {
    const r = new RegExp(A.rewardPattern(' Hydrate! '), 'i');
    expect(r.test('  hydrate! ')).toBe(true);
    expect(r.test('hydrate!!')).toBe(false);
    expect(A.rewardPattern('  ')).toBe('');
  });
});

describe('built-in triggers: normalize and derived values', () => {
  it('chat command: trims the command, derives the command pattern', () => {
    expect(trig('chat_command', { command: ' !hug ', aliases: 'cuddle' })).toMatchObject({ command: '!hug', aliases: 'cuddle', argsPattern: '', account: '' });
    expect(derived('chat_command', { command: '!hug', aliases: 'cuddle' }).commandPattern).toBe(A.commandPattern(['hug', 'cuddle']));
  });
  it('chat message: anchors the pattern', () => {
    expect(derived('chat_message', { pattern: 'a|b' }).fullPattern).toBe('^(?:a|b)$');
  });
  it('chat keyword: derives the keyword pattern', () => {
    expect(derived('chat_keyword', { keywords: 'LUL' }).keywordPattern).toBe(A.keywordPattern(['LUL']));
  });
  it('keyword combo: clamps threshold / window, mode enum, combo key per unique chatter', () => {
    expect(trig('keyword_combo', { threshold: 0.4, window: -3, mode: 'nope' })).toMatchObject({ threshold: 1, window: 0, mode: 'threshold', uniqueChatters: true });
    expect(derived('keyword_combo').comboKey).toBe('${user}');
    expect(derived('keyword_combo', { uniqueChatters: false }).comboKey).toBe('');
  });
  it('redemption: derives the reward pattern; mark complete defaults off', () => {
    expect(derived('redemption', { reward: 'Hydrate' }).rewardPattern).toBe(A.rewardPattern('Hydrate'));
    expect(trig('redemption').markComplete).toBe(false);
  });
  it('named trigger and hotkey: trimmed name, normalized shortcut', () => {
    expect(trig('named_trigger', { name: ' raid ' }).name).toBe('raid');
    expect(trig('hotkey', { shortcut: { key: 'F8', ctrl: 1 } }).shortcut).toEqual({ key: 'F8', ctrl: false, shift: false, alt: false, meta: false });
  });
  it('the per-user cooldown and counter defaults', () => {
    const s = A.normalizeActionSettings({ trigger: { type: 'chat_command' } });
    expect(s.options).toMatchObject({ minRank: 'everyone', userCooldown: { seconds: 0 }, counter: { enabled: false, step: 1, persistent: true } });
    expect(s.derived).toMatchObject({ counterName: 'count', counterScope: '${id}', userCooldownGroup: '${id}:${user}' });
  });
});
