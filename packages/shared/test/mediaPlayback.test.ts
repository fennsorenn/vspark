import { describe, expect, it } from 'vitest';
import {
  applyMediaCommand,
  autoplayFrom,
  driftCorrection,
  emptyMediaPlayback,
  mediaPlaybackDocId,
  mediaTargetAt,
  MEDIA_MAX_NUDGE,
  type MediaPlaybackDoc,
} from '../src/mediaPlayback';

const T0 = 1_000_000;
const empty = () => emptyMediaPlayback('compose_layer', 'L1');
const run = (doc: MediaPlaybackDoc, ...steps: [string, number, object?][]) =>
  steps.reduce(
    (d, [action, now, extra]) =>
      applyMediaCommand(d, { action: action as never, ...(extra ?? {}) }, now),
    doc
  );

describe('media playback document', () => {
  it('has a derived id', () => {
    expect(empty().id).toBe(mediaPlaybackDocId('L1'));
  });

  it('play starts at 0; pause freezes; play resumes from there', () => {
    const playing = run(empty(), ['play', T0]);
    expect(playing).toMatchObject({ state: 'playing', startEpoch: T0 });
    const paused = run(playing, ['pause', T0 + 2500]);
    expect(paused).toMatchObject({ state: 'paused', pausedAtT: 2.5 });
    const resumed = run(paused, ['play', T0 + 10_000]);
    expect(resumed).toMatchObject({
      state: 'playing',
      startEpoch: T0 + 10_000 - 2500,
    });
  });

  it('a play while playing changes nothing (same object, no write)', () => {
    const playing = run(empty(), ['play', T0]);
    expect(applyMediaCommand(playing, { action: 'play' }, T0 + 5)).toBe(
      playing
    );
  });

  it('seek re-anchors while playing and pauses on the frame otherwise', () => {
    const playing = run(empty(), ['play', T0], ['seek', T0 + 1000, { t: 4 }]);
    expect(playing.startEpoch).toBe(T0 + 1000 - 4000);
    const stopped = run(empty(), ['seek', T0, { t: 3 }]);
    expect(stopped).toMatchObject({ state: 'paused', pausedAtT: 3 });
  });

  it('a play with an asset swaps it in until stop', () => {
    const swapped = run(empty(), ['play', T0, { assetId: 'A' }]);
    expect(swapped.sourceAssetId).toBe('A');
    expect(run(swapped, ['restart', T0 + 50]).sourceAssetId).toBe('A');
    expect(run(swapped, ['stop', T0 + 50]).sourceAssetId).toBeNull();
  });

  it('volume and mute are kept across stop and autoplay', () => {
    const d = run(
      empty(),
      ['setVolume', T0, { volume: 2 }],
      ['mute', T0],
      ['stop', T0]
    );
    expect(d).toMatchObject({ volume: 1, muted: true });
    expect(autoplayFrom(d, T0)).toMatchObject({
      state: 'playing',
      origin: 'autoplay',
      volume: 1,
      muted: true,
    });
  });
});

describe('mediaTargetAt', () => {
  const playing = run(empty(), ['play', T0]);

  it('is null without a document, stopped for a stopped one', () => {
    expect(mediaTargetAt(undefined, T0, 10, true)).toBeNull();
    expect(mediaTargetAt(empty(), T0, 10, true)).toMatchObject({
      stopped: true,
      playing: false,
      t: 0,
    });
  });

  it('wraps a looping media and ends a non-looping one', () => {
    expect(mediaTargetAt(playing, T0 + 12_000, 10, true)).toMatchObject({
      t: 2,
      playing: true,
    });
    expect(mediaTargetAt(playing, T0 + 12_000, 10, false)).toMatchObject({
      t: 10,
      playing: false,
      ended: true,
    });
  });

  it('a swapped-in video plays once even on a looping entity', () => {
    const swapped = run(empty(), ['play', T0, { assetId: 'A' }]);
    expect(mediaTargetAt(swapped, T0 + 12_000, 10, true)).toMatchObject({
      ended: true,
    });
  });

  it('runs unwrapped while the duration is unknown', () => {
    expect(mediaTargetAt(playing, T0 + 3000, NaN, true)).toMatchObject({
      t: 3,
      playing: true,
    });
  });
});

describe('driftCorrection', () => {
  it('seeks when far off, nudges when close, runs normally in the deadband', () => {
    expect(driftCorrection(1, 2, 10, false)).toEqual({ seek: 2, rate: 1 });
    const behind = driftCorrection(1, 1.06, 10, false);
    expect(behind.seek).toBeNull();
    expect(behind.rate).toBeGreaterThan(1);
    expect(behind.rate).toBeLessThanOrEqual(1 + MEDIA_MAX_NUDGE);
    expect(driftCorrection(1, 1.01, 10, false)).toEqual({
      seek: null,
      rate: 1,
    });
  });

  it('measures drift the short way round a loop', () => {
    // At 9.98 s of a 10 s loop the target 0.01 s is 0.03 s ahead, not 9.97 behind.
    const r = driftCorrection(9.98, 0.01, 10, true);
    expect(r.seek).toBeNull();
    expect(r.rate).toBeGreaterThan(1);
  });
});
