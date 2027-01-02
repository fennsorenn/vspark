/**
 * Several compose layers at once (multi-select, dev-notes/plans/
 * multi-select.md): deleting and moving them is one undo action; a layer
 * inside another selected one goes with it; composite parts are skipped.
 */
import { describe, it, expect } from 'vitest';
import {
  commitLayersDelete,
  commitLayersMove,
  commitPromoteLayerToNode,
  layersDeletePlan,
} from '../src/mesh/layerWrites';
import { topmostIds } from '../src/store/listSelection';
import { compareByOrder } from '@vspark/shared/orderKeys';
import { seedEditor, testPeer } from './helpers/mesh';
import { typedCollection } from '@vspark/shared/models';
import { parentIdOf } from '../src/mesh/tree';

type Doc = Record<string, unknown> & { id: string };
const layers = () => typedCollection<Doc>(testPeer(), 'compose_layer');

const layer = (
  id: string,
  parentId: string | null,
  orderKey = 'a0',
  extra: Record<string, unknown> = {}
) => ({
  id,
  projectId: 'p1',
  rootComposeSceneId: 'cs',
  parentId,
  name: id,
  kind: 'text',
  assetId: null,
  config: {},
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  rotation: 0,
  anchorH: 'left',
  anchorV: 'top',
  orderKey,
  visible: true,
  ...extra,
});

/**   cs
 *    ├ A (front)  ─ a1, a2
 *    ├ B
 *    └ C (back)
 *    W (a composite) ─ part */
function seed() {
  seedEditor({
    projectId: 'p1',
    nodes: [
      {
        id: 's1',
        projectId: 'p1',
        rootSceneNodeId: 's1',
        kind: 'scene',
        name: 'S',
      },
    ] as never,
    composeLayers: [
      layer('cs', null, 'a0', { kind: 'compose_scene' }),
      layer('A', 'cs', 'a3', { kind: 'group' }),
      layer('a1', 'A', 'a2'),
      layer('a2', 'A', 'a1'),
      layer('B', 'cs', 'a2'),
      layer('C', 'cs', 'a1'),
      layer('W', 'cs', 'a0', {
        kind: 'group',
        config: { composite: { type: 'alert', parts: { caption: 'part' } } },
      }),
      layer('part', 'W'),
    ],
  });
}

/** Children of `pid`, front-first, as the tree lists them. */
const childrenOf = (pid: string) =>
  layers()
    .all()
    .filter((l) => parentIdOf(l) === pid)
    .sort((a, b) => compareByOrder(b as never, a as never))
    .map((l) => l.id);

describe('topmostIds', () => {
  it('drops ids inside another selected one', () => {
    const parent: Record<string, string | null> = {
      a: null,
      b: 'a',
      c: 'b',
      d: null,
    };
    expect(topmostIds(['c', 'a', 'd'], (id) => parent[id])).toEqual(['a', 'd']);
  });
});

describe('a layer promoted to a 3D node', () => {
  it('goes with what is in it, and comes back with it in one undo', async () => {
    seed();
    const nodes = () => typedCollection<Doc>(testPeer(), 'scene_node');
    const node = { id: 'n-new', name: 'A', kind: 'group' };
    await commitPromoteLayerToNode(node as never, 's1', 'A');
    expect(childrenOf('cs')).toEqual(['B', 'C', 'W']);
    for (const id of ['A', 'a1', 'a2'])
      expect(layers().get(id)).toBeUndefined();
    expect(nodes().get('n-new')).toBeDefined();

    expect(testPeer().undo()).toBe(true);
    expect(childrenOf('A')).toEqual(['a1', 'a2']);
    expect(nodes().get('n-new')).toBeUndefined();
  });
});

describe('several layers', () => {
  it('plans a delete: parts skipped, layers with kept children counted', () => {
    seed();
    expect(layersDeletePlan(['A', 'part', 'B'])).toEqual({
      ids: ['A', 'B'],
      skippedParts: 1,
      withChildren: 1,
    });
    // A's children are deleted too: nothing is left to keep.
    expect(layersDeletePlan(['A', 'a1', 'a2']).withChildren).toBe(0);
  });

  it('deletes subtrees as one undo action', async () => {
    seed();
    expect(await commitLayersDelete(['A', 'a1', 'C'], false)).toBe(true);
    expect(childrenOf('cs')).toEqual(['B', 'W']);
    expect(layers().get('a2')).toBeUndefined();
    expect(testPeer().undo()).toBe(true);
    expect(childrenOf('cs')).toEqual(['A', 'B', 'C', 'W']);
    expect(childrenOf('A')).toEqual(['a1', 'a2']);
    expect(testPeer().undoStatus().canUndo).toBe(false);
  });

  it('keeping children moves them to the nearest ancestor that stays', async () => {
    seed();
    await commitLayersDelete(['A', 'B'], true);
    expect(layers().get('A')).toBeUndefined();
    expect(parentIdOf(layers().get('a1'))).toBe('cs');
    expect(parentIdOf(layers().get('a2'))).toBe('cs');
    expect(testPeer().undo()).toBe(true);
    expect(parentIdOf(layers().get('a1'))).toBe('A');
    expect(layers().get('B')).toBeDefined();
  });

  it('moves several into a slot, keeping their order, as one undo action', () => {
    seed();
    // B and C (front-first) to the front of A's children.
    expect(commitLayersMove(['B', 'C'], 'A', 0)).toEqual(['B', 'C']);
    expect(childrenOf('A')).toEqual(['B', 'C', 'a1', 'a2']);
    expect(childrenOf('cs')).toEqual(['A', 'W']);
    expect(testPeer().undo()).toBe(true);
    expect(childrenOf('cs')).toEqual(['A', 'B', 'C', 'W']);
    expect(testPeer().undoStatus().canUndo).toBe(false);
  });

  it('top-level layers (no parent) are ordered within their own scene', () => {
    seedEditor({
      projectId: 'p1',
      composeLayers: [
        layer('cs', null, 'a0', { kind: 'compose_scene' }),
        layer('other', null, 'a5', {
          kind: 'compose_scene',
          rootComposeSceneId: 'other',
        }),
        layer('X', null, 'a3'),
        layer('Y', null, 'a2'),
        layer('Z', null, 'a1'),
      ],
    });
    // X behind Z: slot 2 of [Y, Z].
    commitLayersMove(['X'], null, 2);
    expect(childrenOf('cs')).toEqual(['Y', 'Z', 'X']);
  });

  it('moves between siblings; leaves out parts and a move into itself', () => {
    seed();
    // a1 goes along with A; A can't go inside itself; the part stays.
    expect(commitLayersMove(['A', 'a1', 'part'], 'A', 0)).toEqual([]);
    // C and A between B and W (slot 1 of [B, W] once both leave).
    expect(commitLayersMove(['A', 'C'], 'cs', 1)).toEqual(['A', 'C']);
    expect(childrenOf('cs')).toEqual(['B', 'A', 'C', 'W']);
  });
});
