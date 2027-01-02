/**
 * A layer inside a hidden group (or other hidden parent layer) is not shown
 * — the stack's `visibility: inherit` / LayerShownContext — so clicking the
 * canvas must not pick it either. Hit-testing applies the renderer's rule
 * (composeGeometry `layerVisible`) to the layer and every layer enclosing it.
 */
import { describe, expect, it } from 'vitest';
import { testPeer } from './helpers/mesh';
import type { ComposeLayerRecord } from '../src/api/client';
import {
  layerShownNow,
  layersAtClientPoint,
} from '../src/components/editor/composeHitTest';
import { RUNTIME } from '@vspark/shared/models';
import { putDoc } from './helpers/mesh';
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

/** A graph's `visible` override on a layer (the test peer is reset per test). */
function graphShows(id: string, value: boolean) {
  const docId = `compose_layer:${id}:visible`;
  putDoc(
    testPeer().collection('runtime_override'),
    {
      id: docId,
      targetKind: 'compose_layer',
      targetId: id,
      paramPath: 'visible',
      value,
    },
    { channel: RUNTIME }
  );
}

const rect = { left: 0, top: 0, width: 400, height: 400 } as DOMRect;

describe('hit-testing hidden layers', () => {
  it('does not pick a layer inside a hidden group', () => {
    const layers = [
      L('group', { kind: 'group', visible: false, width: 400, height: 400 }),
      L('child', { parentId: 'group' }),
    ];
    expect(layersAtClientPoint(rect, layers, 50, 50)).toEqual([]);
  });

  it('does not pick a layer two levels inside a hidden group', () => {
    const layers = [
      L('outer', { kind: 'group', visible: false, width: 400, height: 400 }),
      L('inner', { kind: 'group', parentId: 'outer' }),
      L('child', { parentId: 'inner' }),
    ];
    expect(layersAtClientPoint(rect, layers, 50, 50)).toEqual([]);
  });

  it('does not pick a layer inside a hidden scene_include layer', () => {
    const layers = [
      L('inc', { kind: 'scene_include', visible: false }),
      L('child', { parentId: 'inc' }),
    ];
    expect(layersAtClientPoint(rect, layers, 50, 50)).toEqual([]);
  });

  it('does not pick a layer inside a group a graph hides', () => {
    graphShows('group', false);
    const layers = [
      L('group', { kind: 'group', width: 400, height: 400 }),
      L('child', { parentId: 'group' }),
    ];
    expect(layersAtClientPoint(rect, layers, 50, 50)).toEqual([]);
  });

  it('picks a layer inside a saved-hidden group a graph shows', () => {
    graphShows('group', true);
    const layers = [
      L('group', { kind: 'group', visible: false, width: 400, height: 400 }),
      L('child', { parentId: 'group' }),
    ];
    expect(layersAtClientPoint(rect, layers, 50, 50)).toEqual([
      'child',
      'group',
    ]);
  });

  it('still picks a shown layer beside a hidden group', () => {
    const layers = [
      L('group', { kind: 'group', visible: false, orderKey: 'b' }),
      L('child', { parentId: 'group' }),
      L('other', { orderKey: 'a' }),
    ];
    expect(layersAtClientPoint(rect, layers, 50, 50)).toEqual(['other']);
  });

  it("ignores the compose_scene row's flag, which the stack never renders", () => {
    const layers = [
      L('cs', { kind: 'compose_scene', visible: false, width: 400 }),
      L('child', { parentId: 'cs' }),
    ];
    const byId = new Map(layers.map((l) => [l.id, l] as const));
    expect(layerShownNow(layers[1]!, byId)).toBe(true);
  });

  it('treats a parent outside the set as a root, as the stack does', () => {
    expect(layerShownNow(L('child', { parentId: 'gone' }), new Map())).toBe(
      true
    );
  });

  it('survives a parent cycle', () => {
    const a = L('a', { parentId: 'b' });
    const b = L('b', { parentId: 'a' });
    const byId = new Map([
      ['a', a],
      ['b', b],
    ]);
    expect(layerShownNow(a, byId)).toBe(true);
  });
});
