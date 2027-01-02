/**
 * Several scene nodes at once (multi-select step 4): a move and a delete are
 * each one undo action; a node inside another selected one goes with it;
 * composite parts are left out.
 */
import { describe, it, expect } from 'vitest';
import {
  commitElementsDelete,
  commitNodesMove,
  elementsDeletePlan,
} from '../src/mesh/elementBatch';
import { seedEditor, testPeer } from './helpers/mesh';
import { typedCollection } from '@vspark/shared/models';
import { parentIdOf } from '../src/mesh/tree';

type Doc = Record<string, unknown> & { id: string };
const nodes = () => typedCollection<Doc>(testPeer(), 'scene_node');

const node = (
  id: string,
  parentId: string | null,
  extra: Record<string, unknown> = {}
) => ({
  id,
  rootSceneNodeId: 's1',
  parentId,
  name: id,
  kind: 'group',
  components: {},
  properties: {},
  ...extra,
});

/** s1: A ─ a1; B; C; W (composite) ─ part */
function seed() {
  seedEditor({
    projectId: 'p1',
    nodes: [
      node('A', null),
      node('a1', 'A'),
      node('B', null),
      node('C', null, { boneAttachment: null }),
      node('W', null, {
        properties: {
          composite: { type: 'scrolling_chat', parts: { message: 'part' } },
        },
      }),
      node('part', 'W'),
    ],
  });
}

const parentOf = (id: string) => parentIdOf(nodes().get(id));

describe('several scene nodes', () => {
  it('moves the topmost of them, skipping parts and cycles, in one undo', () => {
    seed();
    expect(commitNodesMove(['B', 'C', 'part', 'A', 'a1'], 'A', null)).toEqual([
      'B',
      'C',
    ]);
    expect(parentOf('B')).toBe('A');
    expect(parentOf('C')).toBe('A');
    expect(parentOf('part')).toBe('W');
    expect(testPeer().undo()).toBe(true);
    expect(parentOf('B')).toBe('s1');
    expect(parentOf('C')).toBe('s1');
    expect(testPeer().undoStatus().canUndo).toBe(false);
  });

  it('plans and deletes several, with or without their children', async () => {
    seed();
    expect(elementsDeletePlan('scene_node', ['A', 'B', 'part'])).toEqual({
      ids: ['A', 'B'],
      skippedParts: 1,
      withChildren: 1,
    });
    await commitElementsDelete('scene_node', ['A', 'B'], true);
    expect(nodes().get('A')).toBeUndefined();
    expect(nodes().get('B')).toBeUndefined();
    expect(parentOf('a1')).toBe('s1');
    expect(testPeer().undo()).toBe(true);
    expect(parentOf('a1')).toBe('A');
    expect(nodes().get('B')).toBeDefined();

    await commitElementsDelete('scene_node', ['A', 'C'], false);
    expect(nodes().get('a1')).toBeUndefined();
    expect(testPeer().undo()).toBe(true);
    expect(nodes().get('a1')).toBeDefined();
    expect(nodes().get('C')).toBeDefined();
  });
});
