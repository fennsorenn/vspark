/**
 * A template's `State` helper and the element's "When idle" setting (user
 * decision 2026-12-21): the content says it is idle, the element fades.
 */
import { describe, expect, it } from 'vitest';
import { act } from '@testing-library/react';
import {
  compileTemplate,
  ElementStateContext,
  FeedContent,
  useElementIdle,
} from '../src/lib/feedTemplate';
import { idleOf, reportsIdle } from '../src/components/editor/elementIdle';
import { renderWithProviders } from './helpers/render';

function Box({ channels }: { channels: Record<string, unknown> }) {
  const { idle, sink } = useElementIdle();
  const { render } = compileTemplate(
    '<span>${song.title}</span><${State} idle=${!song.isPlaying} />'
  );
  return (
    <div data-testid="box" data-idle={idle ? '' : undefined}>
      <ElementStateContext.Provider value={sink}>
        <FeedContent render={render!} channels={channels} />
      </ElementStateContext.Provider>
    </div>
  );
}

describe('State', () => {
  it('reports idle to the element and draws nothing', () => {
    const r = renderWithProviders(
      <Box channels={{ song: { title: 'A', isPlaying: true } }} />
    );
    const box = r.getByTestId('box');
    expect(box.textContent).toBe('A');
    expect(box.hasAttribute('data-idle')).toBe(false);
    act(() =>
      r.rerender(<Box channels={{ song: { title: 'A', isPlaying: false } }} />)
    );
    expect(r.getByTestId('box').hasAttribute('data-idle')).toBe(true);
    act(() =>
      r.rerender(<Box channels={{ song: { title: 'B', isPlaying: true } }} />)
    );
    expect(r.getByTestId('box').hasAttribute('data-idle')).toBe(false);
  });

  it('does nothing outside an element', () => {
    const { render } = compileTemplate('<b>x</b><${State} idle=${true} />');
    const r = renderWithProviders(
      <FeedContent render={render!} channels={{}} />
    );
    expect(r.container.textContent).toBe('x');
  });

  it('idle while any State says so; no longer once it is gone', () => {
    function Two({ a, b, showB }: { a: boolean; b: boolean; showB: boolean }) {
      const { idle, sink } = useElementIdle();
      const { render } = compileTemplate(
        '<${State} idle=${a} />${showB ? html`<${State} idle=${b} />` : null}'
      );
      return (
        <div data-testid="two" data-idle={idle ? '' : undefined}>
          <ElementStateContext.Provider value={sink}>
            <FeedContent render={render!} channels={{ a, b, showB }} />
          </ElementStateContext.Provider>
        </div>
      );
    }
    const r = renderWithProviders(<Two a={false} b={true} showB />);
    const idle = () => r.getByTestId('two').hasAttribute('data-idle');
    expect(idle()).toBe(true);
    act(() => r.rerender(<Two a={false} b={true} showB={false} />));
    expect(idle()).toBe(false);
  });
});

describe('When idle', () => {
  it('defaults to 40 % over 0.4 s, clamps what is set', () => {
    expect(idleOf({})).toEqual({ opacity: 0.4, fade: 0.4 });
    expect(idleOf({ idle: { opacity: 0 } })).toEqual({ opacity: 0, fade: 0.4 });
    expect(idleOf({ idle: { opacity: 2, fade: -1 } })).toEqual({
      opacity: 1,
      fade: 0,
    });
    expect(reportsIdle('feed')).toBe(true);
    expect(reportsIdle('image')).toBe(false);
  });
});
