/**
 * What the built-in widget types count as a change (CompositeTypeDef.states;
 * user decision 2026-12-21), for the element's Visibility.
 */
import { describe, expect, it } from 'vitest';
import { COMPOSITE_TYPES, fieldChanged } from '../src/composites';

const changed = (type: string, now: object, before: object) =>
  COMPOSITE_TYPES[type]!.states!.changed!(
    now as Record<string, unknown>,
    before as Record<string, unknown>
  );

describe('widget states', () => {
  it('compares by value', () => {
    expect(fieldChanged({ a: { x: 1 } }, { a: { x: 1 } }, (f) => f.a)).toBe(
      false
    );
    expect(fieldChanged({ a: { x: 2 } }, { a: { x: 1 } }, (f) => f.a)).toBe(
      true
    );
    expect(fieldChanged({}, {}, (f) => f.a)).toBe(false);
  });

  it('latest event: a new event', () => {
    const e = (name: string, at: number) => ({ last: { name, at } });
    expect(changed('latest_event', e('a', 1), e('a', 1))).toBe(false);
    expect(changed('latest_event', e('b', 2), e('a', 1))).toBe(true);
  });

  it('top supporter: someone new on top, not a new total', () => {
    const t = (name: string, total: number) => ({ top: [{ name, total }] });
    expect(changed('top_supporter', t('a', 200), t('a', 100))).toBe(false);
    expect(changed('top_supporter', t('b', 300), t('a', 200))).toBe(true);
  });

  it('top supporters / recent events / chat: the list or its newest entry', () => {
    expect(
      changed(
        'top_supporters',
        { top: [{ name: 'a', total: 2 }] },
        { top: [{ name: 'a', total: 1 }] }
      )
    ).toBe(true);
    expect(
      changed(
        'recent_events',
        { recent: [{ at: 2 }, { at: 1 }] },
        { recent: [{ at: 1 }] }
      )
    ).toBe(true);
    expect(
      changed('recent_events', { recent: [{ at: 1 }] }, { recent: [{ at: 1 }] })
    ).toBe(false);
    expect(
      changed(
        'chat_overlay',
        { chat: [{ id: 'a' }, { id: 'b' }] },
        { chat: [{ id: 'a' }] }
      )
    ).toBe(true);
    expect(
      changed('chat_overlay', { chat: [{ id: 'a' }] }, { chat: [{ id: 'a' }] })
    ).toBe(false);
  });

  it('goal: only moving up', () => {
    expect(changed('goal', { current: 5 }, { current: 4 })).toBe(true);
    expect(changed('goal', { current: 3 }, { current: 4 })).toBe(false);
    expect(changed('goal', { current: 5 }, {})).toBe(false);
  });

  it('subathon: time added, not the clock running or a pause', () => {
    const run = (endsAt: number, now: number) => ({
      timer: { running: true, endsAt, now },
    });
    expect(changed('subathon', run(1000, 110), run(1000, 100))).toBe(false);
    expect(changed('subathon', run(1300, 110), run(1000, 100))).toBe(true);
    expect(
      changed(
        'subathon',
        { timer: { running: false, remaining: 890 } },
        run(1000, 110)
      )
    ).toBe(false);
  });

  it('countdown and ad break have none', () => {
    expect(COMPOSITE_TYPES.countdown?.states).toBeUndefined();
    expect(COMPOSITE_TYPES.ad_break?.states).toBeUndefined();
  });
});
