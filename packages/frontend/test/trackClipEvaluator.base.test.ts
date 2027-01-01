/**
 * A relative-mode lane adds its keyframe offset (value − lane default) to the
 * target's saved value. The evaluator reads that saved value through the
 * shared paramPath registry, the same reader a new lane's default comes from.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { testPeer } from './helpers/mesh';
import { useOverridesStore } from '../src/store/overridesStore';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';

vi.mock('../src/mesh/nodes', () => ({
  sceneNodesNow: () => [
    { id: 'n1', components: { transform: { sx: 2 } } },
    { id: 'n2', components: {} },
  ],
}));
vi.mock('../src/mesh/compose', () => ({
  composeLayersNow: () => [
    {
      id: 'l1',
      x: 40,
      y: 0,
      rotation: 0,
      width: 320,
      height: 100,
      config: { opacity: 0.5 },
    },
  ],
}));

const { useTrackClipEvaluator } =
  await import('../src/hooks/useTrackClipEvaluator');

const NOW = 1_700_000_000_000;
let frames: FrameRequestCallback[] = [];
const runFrame = () => {
  const due = frames;
  frames = [];
  for (const f of due) f(0);
};

const lane = (
  id: string,
  targetKind: string,
  targetId: string,
  paramPath: string,
  defaultValue: number,
  value: number
) => ({
  id,
  clipId: 'c1',
  targetKind,
  targetId,
  paramPath,
  defaultValue,
  keyframes: { k: { id: 'k', t: 0, value } },
});

function seed(): void {
  loadDoc(
    typedCollection<Record<string, unknown>>(testPeer(), 'track_clip'),
    {
      id: 'c1',
      name: 'Clip',
      duration: 10,
      mode: 'relative',
      lanes: {
        a: lane('a', 'scene_node', 'n1', 'scale.x', 2, 2.5),
        // no saved scale → the registry default 1
        b: lane('b', 'scene_node', 'n2', 'scale.y', 1, 1.25),
        c: lane('c', 'compose_layer', 'l1', 'x', 40, 50),
        d: lane('d', 'compose_layer', 'l1', 'opacity', 0.5, 0.25),
        // not an animatable Float path → skipped
        e: lane('e', 'scene_node', 'n1', 'text.content', 0, 9),
      },
    },
    { v: { t: 1, c: 0, n: 'seed' } }
  );
  loadDoc(
    typedCollection<Record<string, unknown>>(testPeer(), 'clip_playback'),
    {
      id: 'pb:c1',
      clipId: 'c1',
      state: 'playing',
      startEpoch: NOW - 1000,
      pausedAtT: null,
      speed: 1,
      loop: false,
    },
    { v: { t: 1, c: 0, n: 'seed' } }
  );
}

describe('track clip evaluator base values', () => {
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

  it('offsets relative lanes from the saved value in the registry', () => {
    seed();
    const { unmount } = renderHook(() => useTrackClipEvaluator());
    runFrame();
    unmount();
    const s = useOverridesStore.getState();
    expect(s.nodeTransformOverrides.n1?.scale?.x).toBeCloseTo(2.5);
    expect(s.nodeTransformOverrides.n2?.scale?.y).toBeCloseTo(1.25);
    expect(s.composeLayerOverrides.l1).toMatchObject({ x: 50 });
    expect(s.composeLayerOverrides.l1?.opacity).toBeCloseTo(0.25);
  });
});
