/**
 * Moving several compose layers together (multi-select step 7): the same
 * screen distance for each layer in its own parent frame, locked layers stay,
 * and the release commits all of them inside one meshBatch (one undo step).
 */
import { describe, expect, test, vi } from 'vitest';

const commits: [string, unknown][] = [];
let batches = 0;
vi.mock('../src/mesh/layerWrites', () => ({
  commitLayerPatch: (id: string, patch: unknown) => commits.push([id, patch]),
  previewLayerFields: () => {},
}));
vi.mock('../src/mesh/peer', () => ({
  meshBatch: (fn: () => unknown) => {
    batches++;
    return fn();
  },
}));

import {
  movedLayerPosition,
  startDragMany,
} from '../src/components/editor/composeLayerInteractions';
import type { ComposeLayerRecord } from '../src/store/editorStore';

const layer = (
  id: string,
  extra: Partial<ComposeLayerRecord> = {}
): ComposeLayerRecord =>
  ({
    id,
    x: 10,
    y: 20,
    anchorH: 'left',
    anchorV: 'top',
    config: {},
    ...extra,
  }) as ComposeLayerRecord;

describe('movedLayerPosition', () => {
  test('px and stage scale', () => {
    expect(
      movedLayerPosition(
        layer('a'),
        { width: 100, height: 100, scale: 2 },
        10,
        4
      )
    ).toEqual({
      x: 15,
      y: 22,
    });
  });
  test('percent units and a right/bottom anchor', () => {
    const l = layer('a', {
      anchorH: 'right',
      anchorV: 'bottom',
      config: { xUnit: '%', yUnit: '%' },
    });
    const p = movedLayerPosition(l, { width: 200, height: 100 }, 20, 10);
    expect(p.x).toBeCloseTo(0);
    expect(p.y).toBeCloseTo(10);
  });
  test('a parent turned 90° maps screen-right to its local -y', () => {
    const p = movedLayerPosition(
      layer('a'),
      { width: 100, height: 100, angle: Math.PI / 2 },
      10,
      0
    );
    expect(p.x).toBeCloseTo(10);
    expect(p.y).toBeCloseTo(10);
  });
});

describe('startDragMany', () => {
  test('moves the unlocked layers and commits them in one batch', () => {
    startDragMany({ clientX: 0, clientY: 0 }, [
      { layer: layer('a'), frame: { width: 100, height: 100 } },
      { layer: layer('b', { x: 0, y: 0 }), frame: { width: 100, height: 100 } },
      { layer: layer('locked', { config: { locked: true } }) },
    ]);
    window.dispatchEvent(
      new MouseEvent('pointermove', { clientX: 5, clientY: 7 }) as PointerEvent
    );
    window.dispatchEvent(new MouseEvent('pointerup') as PointerEvent);
    expect(batches).toBe(1);
    expect(commits).toEqual([
      ['a', { x: 15, y: 27 }],
      ['b', { x: 5, y: 7 }],
    ]);
  });
});
