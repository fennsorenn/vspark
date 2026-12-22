/**
 * The `Progress` feed-template helper: a bar that advances on the page from a
 * published { startedAt, durationMs, isPlaying } (no per-second publishes).
 */
import { describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import {
  compileTemplate,
  FeedContent,
  progressFraction,
  progressInfo,
} from '../src/lib/feedTemplate';
import { renderWithProviders } from './helpers/render';
import { validateFeedTemplate } from '@vspark/shared/feedValidation';

describe('Progress', () => {
  it('computes the fraction while playing, paused, and without data', () => {
    expect(
      progressFraction(
        { startedAt: 1000, durationMs: 10_000, isPlaying: true },
        6000
      )
    ).toBe(0.5);
    expect(
      progressFraction(
        {
          startedAt: 0,
          durationMs: 10_000,
          isPlaying: false,
          progressMs: 2500,
        },
        99_999
      )
    ).toBe(0.25);
    expect(
      progressFraction(
        { startedAt: 0, durationMs: 10_000, isPlaying: true },
        50_000
      )
    ).toBe(1);
    expect(progressFraction(null, 0)).toBe(0);
    expect(progressFraction({ durationMs: 0 }, 0)).toBe(0);
  });

  it('is in scope in templates (renderer and server-side validation) and advances by itself', () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    const src = '<${Progress} state=${np} className="bar" />';
    expect(validateFeedTemplate(src)).toBeNull();
    const { render } = compileTemplate(src);
    const np = { startedAt: 0, durationMs: 40_000, isPlaying: true };
    const { container } = renderWithProviders(
      <FeedContent render={render!} channels={{ np }} />
    );
    const inner = () =>
      (container.querySelector('.bar > div') as HTMLElement).style.width;
    expect(inner()).toBe('25%');
    act(() => {
      vi.setSystemTime(20_000);
      vi.advanceTimersByTime(300);
    });
    expect(parseFloat(inner())).toBeCloseTo(50.75, 1); // 20 s + the 300 ms advanced
    vi.useRealTimers();
  });

  it('gives a function child the position as numbers and clocks', () => {
    expect(
      progressInfo(
        { startedAt: 0, durationMs: 200_000, isPlaying: true },
        87_400
      )
    ).toEqual({
      fraction: 0.437,
      elapsedMs: 87_400,
      remainingMs: 112_600,
      durationMs: 200_000,
      playing: true,
      elapsed: '1:27',
      remaining: '1:53',
    });
    expect(progressInfo(null, 0)).toMatchObject({
      fraction: 0,
      elapsed: '0:00',
      remaining: '0:00',
      playing: false,
    });
  });

  it('calls a function child instead of drawing the bar, and keeps advancing it', () => {
    vi.useFakeTimers();
    vi.setSystemTime(30_000);
    const src =
      '<div className="np"><${Progress} state=${np}>${(p) => html`<span className="pos" style=${{ "--p": p.fraction }}>${p.elapsed} / ${p.remaining}</span>`}<//></div>';
    expect(validateFeedTemplate(src)).toBeNull();
    const { render } = compileTemplate(src);
    const np = { startedAt: 0, durationMs: 120_000, isPlaying: true };
    const { container } = renderWithProviders(
      <FeedContent render={render!} channels={{ np }} />
    );
    const pos = () => container.querySelector('.np .pos') as HTMLElement;
    expect(container.querySelector('.np > div')).toBeNull(); // no bar of its own
    expect(pos().textContent).toBe('0:30 / 1:30');
    expect(pos().style.getPropertyValue('--p')).toBe('0.25');
    act(() => {
      vi.setSystemTime(60_000);
      vi.advanceTimersByTime(250);
    });
    expect(pos().textContent).toBe('1:00 / 1:00');
    vi.useRealTimers();
  });
});

describe('Countdown with a function child', () => {
  it('gives the time left as seconds and text', () => {
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    const src =
      '<${Countdown} state=${t}>${(c) => html`<i className="c">${c.text}|${Math.round(c.seconds)}|${String(c.running)}</i>`}<//>';
    expect(validateFeedTemplate(src)).toBeNull();
    const { render } = compileTemplate(src);
    const { container, rerender } = renderWithProviders(
      <FeedContent
        render={render!}
        channels={{ t: { running: true, endsAt: 190 } }}
      />
    );
    expect(container.querySelector('.c')!.textContent).toBe('1:30|90|true');
    rerender(
      <FeedContent
        render={render!}
        channels={{ t: { running: false, remaining: 5 } }}
      />
    );
    expect(container.querySelector('.c')!.textContent).toBe('0:05|5|false');
    vi.useRealTimers();
  });
});
