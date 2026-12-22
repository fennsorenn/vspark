/**
 * Element Visibility (user decisions 2026-12-21): a template's `State` and a
 * widget type's `states` say idle / changed; the element shows idle, a
 * change for a while, or normal — idle wins, a look's `State` replaces the
 * type's say.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { useContext, useLayoutEffect, useRef } from 'react';
import {
  compileTemplate,
  ElementStateContext,
  FeedContent,
  useElementState,
  type ElementStateSink,
} from '../src/lib/feedTemplate';
import {
  opacityFor,
  reportsState,
  visibilityOf,
} from '../src/components/editor/elementVisibility';
import { renderWithProviders } from './helpers/render';

/** A stand-in for the widget type's say (ComposeLayerStack's
 *  useWidgetStates): idle, and a change on each new `pulse`, as fallback. */
function TypeSays({ idle, pulse }: { idle?: boolean; pulse: number }) {
  const sink = useContext(ElementStateContext)!;
  const owner = useRef({}).current;
  const first = useRef(true);
  useLayoutEffect(() => {
    sink.setIdle(owner, idle ?? null, true);
  }, [sink, owner, idle]);
  useLayoutEffect(() => {
    sink.watchChanges(owner, true, true);
    if (first.current) {
      first.current = false;
      return;
    }
    sink.changed(owner);
  }, [sink, owner, pulse]);
  return null;
}

function Box({
  template,
  channels,
  hold = 5,
  type,
}: {
  template: string;
  channels: Record<string, unknown>;
  hold?: number;
  type?: { idle?: boolean; pulse: number };
}) {
  const { state, recent, sink } = useElementState(hold);
  const { render } = compileTemplate(template);
  return (
    <div
      data-testid="box"
      data-state={state}
      data-recent={recent ? '' : undefined}
    >
      <ElementStateContext.Provider value={sink}>
        <FeedContent render={render!} channels={channels} />
        {type && <TypeSays idle={type.idle} pulse={type.pulse} />}
      </ElementStateContext.Provider>
    </div>
  );
}

const T =
  '<span>${song.title}</span><${State} idle=${!song.isPlaying} changed=${song.title} />';
const song = (title: string, isPlaying = true) => ({
  song: { title, isPlaying },
});

describe('element state', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('normal, then "changed" for the hold time after a change (not on the first value)', () => {
    const r = renderWithProviders(<Box template={T} channels={song('A')} />);
    const st = () => r.getByTestId('box').getAttribute('data-state');
    expect(st()).toBe('normal');
    act(() => r.rerender(<Box template={T} channels={song('A')} />));
    expect(st()).toBe('normal');
    act(() => r.rerender(<Box template={T} channels={song('B')} />));
    expect(st()).toBe('changed');
    act(() => vi.advanceTimersByTime(4000));
    expect(st()).toBe('changed');
    // Another change restarts the hold.
    act(() => r.rerender(<Box template={T} channels={song('C')} />));
    act(() => vi.advanceTimersByTime(4000));
    expect(st()).toBe('changed');
    act(() => vi.advanceTimersByTime(1100));
    expect(st()).toBe('normal');
  });

  it('idle wins over a change', () => {
    const r = renderWithProviders(<Box template={T} channels={song('A')} />);
    const st = () => r.getByTestId('box').getAttribute('data-state');
    act(() => r.rerender(<Box template={T} channels={song('B', false)} />));
    expect(st()).toBe('idle');
    // The change still marks the element (data-changed) for the look's CSS.
    expect(r.getByTestId('box').hasAttribute('data-recent')).toBe(true);
  });

  it("the widget type's say counts only where the look says nothing", () => {
    const plain = '<span>x</span>';
    const r = renderWithProviders(
      <Box template={plain} channels={{}} type={{ idle: true, pulse: 0 }} />
    );
    const st = () => r.getByTestId('box').getAttribute('data-state');
    expect(st()).toBe('idle');
    act(() =>
      r.rerender(
        <Box template={plain} channels={{}} type={{ idle: false, pulse: 1 }} />
      )
    );
    expect(st()).toBe('changed');

    r.unmount();
    // A look that says idle/changed itself overrides both.
    const own = '<${State} idle=${false} changed=${k} />';
    const r2 = renderWithProviders(
      <Box template={own} channels={{ k: 1 }} type={{ idle: true, pulse: 0 }} />
    );
    const st2 = () => r2.getByTestId('box').getAttribute('data-state');
    expect(st2()).toBe('normal');
    act(() =>
      r2.rerender(
        <Box
          template={own}
          channels={{ k: 1 }}
          type={{ idle: true, pulse: 1 }}
        />
      )
    );
    expect(st2()).toBe('normal');
  });

  it('does nothing outside an element', () => {
    const { render } = compileTemplate(
      '<b>x</b><${State} idle=${true} changed=${1} />'
    );
    const r = renderWithProviders(
      <FeedContent render={render!} channels={{}} />
    );
    expect(r.container.textContent).toBe('x');
  });
});

describe('Visibility settings', () => {
  it('defaults, clamping and the level per state', () => {
    const d = visibilityOf({});
    expect(d).toEqual({
      idle: 0.4,
      normal: 1,
      changed: null,
      hold: 8,
      fadeIn: 0.3,
      fadeOut: 0.6,
    });
    expect(opacityFor(d, 'changed')).toBe(1);
    const v = visibilityOf({
      visibility: { idle: 0, normal: 0.3, changed: 0.9, hold: -2, fadeOut: 99 },
    });
    expect(v).toMatchObject({
      idle: 0,
      normal: 0.3,
      changed: 0.9,
      hold: 0,
      fadeOut: 10,
    });
    expect(opacityFor(v, 'idle')).toBe(0);
    expect(opacityFor(v, 'normal')).toBe(0.3);
    expect(opacityFor(v, 'changed')).toBe(0.9);
    expect(reportsState('feed')).toBe(true);
    expect(reportsState('image')).toBe(false);
  });
});
