/**
 * Duplicate (multi-select step 6): which elements a duplicate covers, how
 * they are grouped by where the copies go, and the preset round trip.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

const docs: Record<string, unknown>[] = [];
vi.mock('../src/mesh/docs', () => ({
  collectionOf: () => ({ all: () => docs }),
}));
vi.mock('../src/mesh/composites', () => ({
  owningCompositeId: (_r: string, id: string) =>
    id === 'part' ? 'comp' : null,
}));
vi.mock('../src/api/client', () => ({
  api: {
    serializePreset: vi.fn((_k: string, ids: unknown) =>
      Promise.resolve({ ids })
    ),
    instantiatePreset: vi.fn((p: { ids: string | string[] }) => {
      const ids = typeof p.ids === 'string' ? [p.ids] : p.ids;
      return Promise.resolve({
        rootId: `${ids[0]}'`,
        rootIds: ids.map((i) => `${i}'`),
      });
    }),
  },
}));

import { api } from '../src/api/client';
import {
  duplicateElements,
  duplicateGroups,
} from '../src/mesh/duplicateElements';
import { useProjectStore } from '../src/store/projectStore';
import { useSelectionStore } from '../src/store/selectionStore';
import { asDoc } from '../../shared/test/helpers/docs';

const NODES = [
  { id: 's1', kind: 'scene', parentId: null },
  { id: 'a', kind: 'group', parentId: null, rootSceneNodeId: 's1' },
  { id: 'b', kind: 'group', parentId: null, rootSceneNodeId: 's1' },
  { id: 'a1', kind: 'group', parentId: 'a', rootSceneNodeId: 's1' },
  {
    id: 'h',
    kind: 'group',
    parentId: 'a',
    boneAttachment: 'head',
    rootSceneNodeId: 's1',
  },
  { id: 'part', kind: 'group', parentId: 'a', rootSceneNodeId: 's1' },
].map((n) => asDoc('scene_node', n));

describe('duplicateGroups', () => {
  const isPart = (id: string) => id === 'part';

  test('groups roots by parent and bone, drops nested ids and scenes', () => {
    const { groups, skippedParts } = duplicateGroups(
      'scene_node',
      ['b', 'a', 'a1', 'h', 's1', 'gone'],
      NODES,
      isPart
    );
    expect(skippedParts).toBe(0);
    expect(groups).toEqual([
      { ids: ['b', 'a'], parentId: null, bone: null, sceneId: 's1' },
    ]);
  });

  test('a bone is its own place; parts are counted and left out', () => {
    const { groups, skippedParts } = duplicateGroups(
      'scene_node',
      ['a1', 'h', 'part'],
      NODES,
      isPart
    );
    expect(skippedParts).toBe(1);
    expect(groups).toEqual([
      { ids: ['a1'], parentId: 'a', bone: null, sceneId: 's1' },
      { ids: ['h'], parentId: 'a', bone: 'head', sceneId: 's1' },
    ]);
  });

  test('compose layers group by compose scene and parent', () => {
    const layers = [
      { id: 'cs', kind: 'compose_scene', parentId: null },
      { id: 'x', kind: 'text', parentId: null, rootComposeSceneId: 'cs' },
      { id: 'y', kind: 'text', parentId: null, rootComposeSceneId: 'cs2' },
    ].map((l) => asDoc('compose_layer', l));
    const { groups } = duplicateGroups(
      'compose_layer',
      ['cs', 'x', 'y'],
      layers,
      () => false
    );
    expect(groups.map((g) => [g.sceneId, g.ids])).toEqual([
      ['cs', ['x']],
      ['cs2', ['y']],
    ]);
  });
});

describe('duplicateElements', () => {
  beforeEach(() => {
    docs.length = 0;
    docs.push(...NODES);
    vi.mocked(api.instantiatePreset).mockClear();
    useProjectStore.setState({ projectId: 'p', activeSceneId: 's1' });
  });

  test('one instantiate per place, copies selected', async () => {
    const out = await duplicateElements('scene_node', ['b', 'h']);
    expect(out).toEqual(["b'", "h'"]);
    const calls = vi.mocked(api.instantiatePreset).mock.calls;
    expect(calls.map((c) => c.slice(1))).toEqual([
      ['p', 's1', null, null, null],
      ['p', 's1', null, 'a', 'head'],
    ]);
    const s = useSelectionStore.getState();
    expect(s.selections.scene_node?.ids).toEqual(["b'", "h'"]);
    expect(s.selectedNodeId).toBe("h'");
  });
});
