/**
 * Compose keyboard: Escape cancels a gesture (U102), Shift constrains move,
 * resize and rotate (U89), arrows nudge the selection with one write per
 * burst (U88).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const commits: [string, unknown][] = [];
const previews: [string, unknown][] = [];
let batches = 0;
vi.mock('../src/mesh/layerWrites', () => ({
  commitLayerPatch: (id: string, patch: unknown) => commits.push([id, patch]),
  previewLayerFields: (id: string, patch: unknown) =>
    previews.push([id, patch]),
}));
vi.mock('../src/mesh/peer', () => ({
  meshBatch: (fn: () => unknown) => {
    batches++;
    return fn();
  },
}));
let layers: ComposeLayerRecord[] = [];
vi.mock('../src/mesh/compose', () => ({
  composeLayersNow: () => layers,
}));

import {
  keepAspectBox,
  lockToAxis,
  snapRotation,
  startDrag,
  startRotate,
} from '../src/components/editor/composeLayerInteractions';
import {
  createNudger,
  NUDGE_COMMIT_MS,
} from '../src/components/editor/composeKeys';

import { useSelectionStore } from '../src/store/selectionStore';
import { useComposeViewStore } from '../src/store/composeViewStore';
import { type ComposeLayerRecord } from '../src/api/client';

const layer = (
  id: string,
  extra: Partial<ComposeLayerRecord> = {}
): ComposeLayerRecord =>
  ({
    id,
    x: 10,
    y: 20,
    width: 100,
    height: 50,
    rotation: 0,
    anchorH: 'left',
    anchorV: 'top',
    parentId: null,
    config: {},
    ...extra,
  }) as ComposeLayerRecord;

const move = (x: number, y: number, shiftKey = false) =>
  window.dispatchEvent(
    new MouseEvent('pointermove', {
      clientX: x,
      clientY: y,
      shiftKey,
    }) as PointerEvent
  );
const up = () =>
  window.dispatchEvent(new MouseEvent('pointerup') as PointerEvent);
const key = (k: string, shiftKey = false) => {
  const e = new KeyboardEvent('keydown', {
    key: k,
    shiftKey,
    bubbles: true,
    cancelable: true,
  });
  window.dispatchEvent(e);
  return e;
};

beforeEach(() => {
  commits.length = 0;
  previews.length = 0;
  batches = 0;
  useComposeViewStore.setState({ composeSnapEnabled: false });
});

describe('pure Shift helpers', () => {
  test('lockToAxis keeps the larger delta', () => {
    expect(lockToAxis(5, 2)).toEqual({ dx: 5, dy: 0 });
    expect(lockToAxis(1, -4)).toEqual({ dx: 0, dy: -4 });
  });

  test('snapRotation rounds to 15° within (-180, 180]', () => {
    expect(snapRotation(22)).toBe(15);
    expect(snapRotation(23)).toBe(30);
    expect(snapRotation(-179)).toBe(180);
  });

  test('keepAspectBox: corner scales by the side that grew more', () => {
    const b = keepAspectBox(
      { left: 0, top: 0, right: 300, bottom: 60 },
      { e: true, s: true, w: false, n: false },
      100,
      50
    );
    expect(b).toEqual({ left: 0, top: 0, right: 300, bottom: 150 });
  });

  test('keepAspectBox: side grab sets the other side about the centre', () => {
    const b = keepAspectBox(
      { left: 0, top: 0, right: 200, bottom: 50 },
      { e: true, s: false, w: false, n: false },
      100,
      50
    );
    expect(b).toEqual({ left: 0, top: -25, right: 200, bottom: 75 });
  });
});

describe('gestures', () => {
  test('Shift while moving locks to one axis', () => {
    startDrag({ clientX: 0, clientY: 0 }, layer('a'), () => {}, {
      width: 1000,
      height: 1000,
    });
    move(30, 4, true);
    up();
    expect(commits).toEqual([['a', { x: 40, y: 20 }]]);
  });

  test('Escape cancels a move: nothing is written, the preview is put back', () => {
    const l = layer('a');
    startDrag({ clientX: 0, clientY: 0 }, l, () => {}, {
      width: 1000,
      height: 1000,
    });
    move(30, 4);
    const e = key('Escape');
    expect(e.defaultPrevented).toBe(true);
    up();
    move(60, 60);
    expect(commits).toEqual([]);
    expect(previews.at(-1)).toEqual(['a', { x: 10, y: 20 }]);
  });

  test('Shift while rotating snaps to 15°', () => {
    startRotate(
      { clientX: 10, clientY: 0 },
      layer('r'),
      { x: 0, y: 0 },
      () => {}
    );
    // 40° from the start direction.
    const a = (40 * Math.PI) / 180;
    move(10 * Math.cos(a), 10 * Math.sin(a), true);
    up();
    expect(commits).toEqual([['r', { rotation: 45 }]]);
  });
});

describe('arrow nudge', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test('a burst of presses is one write; locked layers stay', () => {
    layers = [
      layer('a'),
      layer('b', { x: 0, y: 0 }),
      layer('l', { config: { locked: true } }),
    ];
    useSelectionStore.setState((s) => ({
      selectedComposeLayerId: 'a',
      selections: {
        ...s.selections,
        compose_layer: { ids: ['a', 'b', 'l'], primary: 'a', anchor: 'a' },
      },
    }));
    const n = createNudger(() => ({ width: 1000, height: 1000, scale: 3 }));
    n.nudge(1, 0);
    n.nudge(1, 0);
    n.nudge(0, 10);
    expect(commits).toEqual([]);
    vi.advanceTimersByTime(NUDGE_COMMIT_MS);
    expect(batches).toBe(1);
    // Stage px, whatever the stage scale.
    expect(commits).toEqual([
      ['a', { x: 12, y: 30 }],
      ['b', { x: 2, y: 10 }],
    ]);
  });
});
