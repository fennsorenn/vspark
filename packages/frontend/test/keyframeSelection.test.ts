/**
 * Several keyframes in the clip timeline (multi-select step 8): click rules,
 * pruning, and the group time shift that keeps the group inside the clip.
 */
import { describe, expect, test } from 'vitest';
import {
  allKfKeys,
  kfKey,
  nextKfSelection,
  pruneKfSelection,
  shiftKfs,
  snapshotKfs,
} from '../src/components/editor/keyframeSelection';
import { useSelectionStore } from '../src/store/selectionStore';
import type { TrackClipRecord } from '../src/api/client';

const kf = (id: string, t: number) => ({ id, t, value: 0 }) as never;
const clip = {
  id: 'c',
  duration: 10,
  lanes: [
    { id: 'L1', keyframes: [kf('a', 1), kf('c', 5), kf('b', 3)] },
    { id: 'L2', keyframes: [kf('x', 2)] },
  ],
} as unknown as TrackClipRecord;

const k = (lane: string, id: string) => kfKey(lane, id);

describe('nextKfSelection', () => {
  test('plain click replaces, but keeps a group the key is part of', () => {
    expect([
      ...nextKfSelection(clip, new Set(), null, k('L1', 'a'), {}),
    ]).toEqual([k('L1', 'a')]);
    const group = new Set([k('L1', 'a'), k('L2', 'x')]);
    expect(nextKfSelection(clip, group, null, k('L2', 'x'), {}).size).toBe(2);
    expect([...nextKfSelection(clip, group, null, k('L1', 'b'), {})]).toEqual([
      k('L1', 'b'),
    ]);
  });
  test('Ctrl toggles', () => {
    const cur = new Set([k('L1', 'a')]);
    const added = nextKfSelection(clip, cur, null, k('L2', 'x'), {
      ctrlKey: true,
    });
    expect(added.size).toBe(2);
    const removed = nextKfSelection(clip, added, null, k('L1', 'a'), {
      metaKey: true,
    });
    expect([...removed]).toEqual([k('L2', 'x')]);
  });
  test('Shift adds the lane keyframes between anchor and click, in time', () => {
    const out = nextKfSelection(
      clip,
      new Set([k('L1', 'a')]),
      k('L1', 'a'),
      k('L1', 'c'),
      {
        shiftKey: true,
      }
    );
    expect([...out].sort()).toEqual([k('L1', 'a'), k('L1', 'b'), k('L1', 'c')]);
    const other = nextKfSelection(clip, new Set(), k('L1', 'a'), k('L2', 'x'), {
      shiftKey: true,
    });
    expect([...other]).toEqual([k('L2', 'x')]);
  });
});

describe('prune / all / shift', () => {
  test('all keys in lane and time order; prune drops gone ones', () => {
    expect(allKfKeys(clip)).toEqual([
      k('L1', 'a'),
      k('L1', 'b'),
      k('L1', 'c'),
      k('L2', 'x'),
    ]);
    expect([
      ...pruneKfSelection(clip, new Set([k('L1', 'a'), k('L1', 'zz')])),
    ]).toEqual([k('L1', 'a')]);
  });
  test('the group keeps its spacing and stays inside the clip', () => {
    const snap = snapshotKfs(clip, new Set([k('L1', 'a'), k('L1', 'c')]));
    const right = shiftKfs(snap, 9, 10);
    expect(right.dt).toBe(5);
    expect(right.moved.map((m) => m.kf.t)).toEqual([6, 10]);
    const left = shiftKfs(snap, -4, 10);
    expect(left.dt).toBe(-1);
  });
});

describe('track_clip selection in the store', () => {
  test('the primary follows selectedTrackClipId', () => {
    const s = useSelectionStore.getState();
    s.setSelection('track_clip', ['c1', 'c2']);
    expect(useSelectionStore.getState().selectedTrackClipId).toBe('c2');
    s.selectTrackClip('c1');
    expect(useSelectionStore.getState().selections.track_clip?.ids).toEqual([
      'c1',
      'c2',
    ]);
    s.selectTrackClip('c9');
    expect(useSelectionStore.getState().selections.track_clip?.ids).toEqual([
      'c9',
    ]);
  });
});
