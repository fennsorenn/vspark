/**
 * A layer that isn't shown, selected from the layer tree, keeps its selection
 * chrome and is moved by it (user, 2026-12-23): a drag may move it only when
 * it starts inside its outline. A shown layer moves from anywhere, as before.
 * The viewport otherwise skips it (`layersAtClientPoint` never lists it).
 */
import { describe, expect, it } from 'vitest';
import type { ComposeLayerRecord } from '../src/api/client';
import {
  clientPointInLayerFrame,
  layersAtClientPoint,
  selectionMovableAt,
} from '../src/components/editor/composeHitTest';
import { asDoc } from '../../shared/test/helpers/docs';

const L = (
  id: string,
  extra: Partial<ComposeLayerRecord> = {}
): ComposeLayerRecord =>
  asDoc('compose_layer', {
    id,
    projectId: 'p1',
    rootComposeSceneId: 'cs',
    cameraNodeId: null,
    parentId: null,
    name: id,
    kind: 'image',
    assetId: null,
    config: {},
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    rotation: 0,
    anchorH: 'left',
    anchorV: 'top',
    orderKey: 'a',
    visible: true,
    ...extra,
  });

const rect = { left: 0, top: 0, width: 400, height: 400 } as DOMRect;

describe('moving a selected layer that is not shown', () => {
  it('a shown layer moves from anywhere', () => {
    const a = L('a');
    expect(selectionMovableAt(rect, [a], 'a', 50, 50)).toBe(true);
    expect(selectionMovableAt(rect, [a], 'a', 300, 300)).toBe(true);
  });

  it('a hidden layer moves only from inside its outline', () => {
    const a = L('a', { visible: false });
    expect(selectionMovableAt(rect, [a], 'a', 50, 50)).toBe(true);
    expect(selectionMovableAt(rect, [a], 'a', 300, 300)).toBe(false);
    // ...and the viewport still doesn't pick it.
    expect(layersAtClientPoint(rect, [a], 50, 50)).toEqual([]);
  });

  it('a layer inside a hidden group moves only from inside its own outline', () => {
    const group = L('g', {
      kind: 'group',
      visible: false,
      width: 400,
      height: 400,
    });
    const child = L('c', {
      parentId: 'g',
      x: 200,
      y: 200,
      width: 50,
      height: 50,
    });
    const layers = [group, child];
    expect(clientPointInLayerFrame(rect, layers, 'c', 220, 220)).toBe(true);
    expect(selectionMovableAt(rect, layers, 'c', 220, 220)).toBe(true);
    expect(selectionMovableAt(rect, layers, 'c', 20, 20)).toBe(false);
  });

  it('an unknown layer id does not block the drag', () => {
    expect(selectionMovableAt(rect, [], 'ghost', 10, 10)).toBe(true);
  });
});
