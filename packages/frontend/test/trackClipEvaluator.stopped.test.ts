/**
 * The clip evaluator writes `stopped` only for a clip that was playing and ran
 * past its end. A clip that is already stopped must not be rewritten: the tick
 * runs every animation frame in every tab and viewer, and each write is
 * persisted on the server — rewriting stopped clips flooded a Windows server
 * (slow fsync) until it stopped answering requests.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { testPeer } from './helpers/mesh';
import { useTrackClipEvaluator } from '../src/hooks/useTrackClipEvaluator';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';

const NOW = 1_700_000_000_000;
let frames: FrameRequestCallback[] = [];
const runFrames = (n: number) => {
  for (let i = 0; i < n; i++) {
    const due = frames;
    frames = [];
    for (const f of due) f(0);
  }
};

const pb = () =>
  typedCollection<Record<string, unknown>>(testPeer(), 'clip_playback');

function seed(state: 'stopped' | 'playing'): void {
  loadDoc(
    typedCollection<Record<string, unknown>>(testPeer(), 'track_clip'),
    { id: 'c1', name: 'Clip', duration: 1 },
    { v: { t: 1, c: 0, n: 'seed' } }
  );
  loadDoc(
    pb(),
    {
      id: 'pb:c1',
      clipId: 'c1',
      state,
      // playing: started 5 s ago, so a 1 s clip has run past its end
      startEpoch: state === 'playing' ? NOW - 5000 : null,
      pausedAtT: null,
      speed: 1,
      loop: false,
    },
    { v: { t: 1, c: 0, n: 'seed' } }
  );
}

describe('track clip evaluator', () => {
  beforeEach(() => {
    frames = [];
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) =>
      frames.push(f)
    );
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('never rewrites a clip that is already stopped', () => {
    seed('stopped');
    const before = pb().replica.raw('pb:c1');
    const set = vi.spyOn(pb(), 'set');
    const { unmount } = renderHook(() => useTrackClipEvaluator());
    runFrames(10);
    unmount();
    expect(set).not.toHaveBeenCalled();
    expect(pb().replica.raw('pb:c1')).toBe(before);
  });

  it('stops a playing clip that ran past its end, once', () => {
    seed('playing');
    const { unmount } = renderHook(() => useTrackClipEvaluator());
    runFrames(10);
    unmount();
    expect(pb().get('pb:c1')).toMatchObject({
      state: 'stopped',
      startEpoch: null,
    });
  });
});
