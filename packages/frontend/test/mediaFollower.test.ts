/**
 * Players follow their entity's shared playback state: one follow step brings
 * an element to where the `media_playback` document says it should be.
 */
import { describe, expect, it } from 'vitest';
import {
  applyMediaCommand,
  emptyMediaPlayback,
  type MediaPlaybackDoc,
} from '@vspark/shared/mediaPlayback';
import {
  followStep,
  type Followable,
} from '../src/components/editor/mediaFollower';

const T0 = 1_000_000;

/** A media element stand-in that advances only when told to. */
function element(duration = 10): Followable & { plays: number } {
  return {
    currentTime: 0,
    duration,
    paused: true,
    playbackRate: 1,
    plays: 0,
    play() {
      this.paused = false;
      this.plays++;
    },
    pause() {
      this.paused = true;
    },
  };
}

const playingSince = (epoch: number): MediaPlaybackDoc =>
  applyMediaCommand(
    emptyMediaPlayback('compose_layer', 'L'),
    { action: 'play' },
    epoch
  );

describe('followStep', () => {
  it('holds still without a document', () => {
    const el = element();
    expect(followStep(el, undefined, true, T0)).toBeNull();
    expect(el.paused).toBe(true);
  });

  it('starts a stopped element at the shared position', () => {
    const el = element();
    followStep(el, playingSince(T0 - 3000), true, T0);
    expect(el).toMatchObject({ paused: false, currentTime: 3 });
  });

  it('two players that start at different moments play the same frame', () => {
    const doc = playingSince(T0);
    const early = element();
    const late = element();
    followStep(early, doc, true, T0 + 500);
    followStep(late, doc, true, T0 + 4200);
    // `early` has been playing for 3.7 s since its own start.
    early.currentTime += 3.7;
    expect(Math.abs(early.currentTime - late.currentTime)).toBeLessThan(0.001);
  });

  it('seeks when far off and nudges the rate when slightly behind', () => {
    const el = element();
    const doc = playingSince(T0);
    followStep(el, doc, true, T0);
    el.currentTime = 1; // should be 2
    followStep(el, doc, true, T0 + 2000);
    expect(el.currentTime).toBe(2);
    el.currentTime = 2.94; // should be 3, a little behind
    followStep(el, doc, true, T0 + 3000);
    expect(el.currentTime).toBe(2.94);
    expect(el.playbackRate).toBeGreaterThan(1);
  });

  it('pauses on the frozen frame, and ends a non-looping media at its end', () => {
    const el = element(10);
    const paused = applyMediaCommand(
      playingSince(T0),
      { action: 'pause' },
      T0 + 4000
    );
    followStep(el, paused, false, T0 + 9000);
    expect(el).toMatchObject({ paused: true, currentTime: 4 });
    const target = followStep(el, playingSince(T0), false, T0 + 12_000);
    expect(target).toMatchObject({ ended: true });
    expect(el).toMatchObject({ paused: true, currentTime: 10 });
  });

  it('a stopped entity rewinds and reports stopped (a video may hide)', () => {
    const el = element();
    el.currentTime = 5;
    const stopped = applyMediaCommand(playingSince(T0), { action: 'stop' }, T0);
    expect(followStep(el, stopped, true, T0)).toMatchObject({ stopped: true });
    expect(el.currentTime).toBe(0);
  });
});
