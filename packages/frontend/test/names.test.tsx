/**
 * Names already in use, suggested by the inputs that name a variable, a
 * scope, a cooldown group or a named trigger (mesh/names.ts), and the unique
 * variable name a Goal gets on placement. The names themselves are tested
 * with @vspark/shared/placement (shared/test/placement.names.test.ts).
 */
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { COOLDOWN_SCOPE, nodePortNameSpec } from '../src/mesh/names';
import { DraftText } from '../src/components/editor/actions/draftInputs';

describe('names in use', () => {
  it('which node inputs name what', () => {
    expect(nodePortNameSpec('variable', 'name', 'g1', '')).toEqual({
      kind: 'variable',
      scope: 'g1',
    });
    expect(nodePortNameSpec('variable', 'name', null, '')).toBeNull();
    expect(nodePortNameSpec('tally', 'scope', '', 'S')).toEqual({
      kind: 'scope',
      sharedLabel: 'S',
    });
    expect(nodePortNameSpec('cooldown', 'group', '', '')).toEqual({
      kind: 'variable',
      scope: COOLDOWN_SCOPE,
    });
    expect(nodePortNameSpec('send_trigger', 'name', '', '')).toEqual({
      kind: 'trigger',
    });
    expect(nodePortNameSpec('text_format', 'template', '', '')).toBeNull();
  });
});

describe('a suggesting text input', () => {
  it('offers the suggestions as a datalist and still takes free text', () => {
    const { container } = render(
      <DraftText
        className="vs-x"
        value=""
        onCommit={() => {}}
        suggestions={['alert', { value: 'g1', label: 'Countdown' }]}
      />
    );
    const input = container.querySelector('input')!;
    const list = [...container.querySelectorAll('datalist')].find(
      (d) => d.id === input.getAttribute('list')
    )!;
    expect([...list.querySelectorAll('option')].map((o) => o.value)).toEqual([
      'alert',
      'g1',
    ]);
    expect(list.querySelectorAll('option')[1].getAttribute('label')).toBe(
      'Countdown'
    );
  });
});
