/**
 * Editing several items of one kind (multi-select step 8): writes aimed at
 * the representative go to every item of the scope — only what they change,
 * never the item's own fields — in one batch; "mixed" detection; kind groups.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

const writes: unknown[][] = [];
let batches = 0;
const docs: Record<string, Record<string, unknown>> = {};
vi.mock('../src/mesh/peer', () => ({
  meshBatch: (fn: () => unknown) => {
    batches++;
    return fn();
  },
}));
/** What the replica shows: the committed docs, with previews laid over. */
const previewed: Record<string, Record<string, unknown>> = {};
vi.mock('../src/mesh/docs', () => ({
  collectionOf: () => ({
    get: (id: string) => previewed[id] ?? docs[id],
  }),
  committedDoc: (_rtype: string, id: string) => docs[id],
}));
vi.mock('../src/mesh/writes', () => ({
  commitNodePath: (...a: unknown[]) => writes.push(['path', ...a]),
  commitNodePatch: (...a: unknown[]) => writes.push(['patch', ...a]),
}));
vi.mock('../src/mesh/layerWrites', () => ({
  commitLayerPath: (...a: unknown[]) => writes.push(['lpath', ...a]),
  commitLayerPatch: (...a: unknown[]) => writes.push(['lpatch', ...a]),
}));

import {
  changedLeaves,
  commitAll,
  commitLayerPatch,
  commitNodePath,
  commitWithScope,
  pathLeaves,
  setMultiEditScope,
} from '../src/mesh/multiEdit';
import { isMixed } from '../src/components/editor/mixedValues';

beforeEach(() => {
  writes.length = 0;
  batches = 0;
  setMultiEditScope(null);
  for (const k of Object.keys(previewed)) delete previewed[k];
  docs.a = {
    name: 'A',
    config: { opacity: 1, color: 'red' },
    components: { light: { intensity: 1, color: '#fff' } },
  };
  docs.b = { name: 'B', config: { opacity: 0.5, color: 'blue' } };
});

describe('leaf diffs', () => {
  test('changedLeaves and pathLeaves give only what changes', () => {
    expect(
      changedLeaves(docs.a, { config: { opacity: 0.2, color: 'red' } })
    ).toEqual([['config.opacity', 0.2]]);
    expect(
      pathLeaves(docs.a, 'components.light', { intensity: 2, color: '#fff' })
    ).toEqual([['components.light.intensity', 2]]);
    expect(pathLeaves(docs.a, 'config.color', 'red')).toEqual([]);
  });
});

describe('scoped writes', () => {
  test('outside a scope a write goes to its item only', () => {
    commitLayerPatch('a', { config: { opacity: 0.2, color: 'red' } } as never);
    expect(writes).toEqual([
      ['lpatch', 'a', { config: { opacity: 0.2, color: 'red' } }],
    ]);
    expect(batches).toBe(0);
  });

  test('a write to the representative copies the changed leaves', () => {
    setMultiEditScope({
      rtype: 'compose_layer',
      ids: ['a', 'b'],
      representativeId: 'a',
    });
    commitLayerPatch('a', {
      name: 'Renamed',
      config: { opacity: 0.2, color: 'red' },
    } as never);
    expect(batches).toBe(1);
    expect(writes).toEqual([
      [
        'lpatch',
        'a',
        { name: 'Renamed', config: { opacity: 0.2, color: 'red' } },
      ],
      // The name stays per item; b keeps its own colour.
      ['lpath', 'b', 'config.opacity', 0.2],
    ]);
  });

  test('only writes to the representative fan out, of the scope rtype', () => {
    setMultiEditScope({
      rtype: 'compose_layer',
      ids: ['a', 'b'],
      representativeId: 'a',
    });
    commitNodePath('a', 'components.light', { intensity: 3, color: '#fff' });
    expect(writes).toEqual([
      ['path', 'a', 'components.light', { intensity: 3, color: '#fff' }],
    ]);
  });

  test('a value previewed before its commit is still copied', () => {
    setMultiEditScope({
      rtype: 'scene_node',
      ids: ['a', 'b'],
      representativeId: 'a',
    });
    // The control previewed 5 while it was typed: the replica shows it.
    previewed.a = {
      ...docs.a,
      components: { light: { intensity: 5, color: '#fff' } },
    };
    commitNodePath('a', 'components.light.intensity', 5);
    expect(writes).toEqual([
      ['path', 'a', 'components.light.intensity', 5],
      ['path', 'b', 'components.light.intensity', 5],
    ]);
  });

  test('commitWithScope copies a changed text value, not an unchanged one', () => {
    setMultiEditScope({
      rtype: 'compose_layer',
      ids: ['a', 'b'],
      representativeId: 'a',
    });
    const own = vi.fn();
    commitWithScope('compose_layer', 'a', 'config.color', 'red', own);
    expect(own).toHaveBeenCalledOnce();
    expect(writes).toEqual([]);
    commitWithScope('compose_layer', 'a', 'config.color', 'green', own);
    expect(writes).toEqual([['lpath', 'b', 'config.color', 'green']]);
  });

  test('commitAll writes every item in one batch', () => {
    commitAll('scene_node', ['a', 'b'], 'components.transform.x', 2);
    expect(batches).toBe(1);
    expect(writes).toEqual([
      ['path', 'a', 'components.transform.x', 2],
      ['path', 'b', 'components.transform.x', 2],
    ]);
  });
});

describe('isMixed', () => {
  test('differing, equal and missing values', () => {
    expect(isMixed([docs.a, docs.b], 'config.opacity')).toBe(true);
    expect(isMixed([docs.a, docs.a], 'config.opacity')).toBe(false);
    expect(isMixed([docs.a, docs.b], 'components.light.intensity')).toBe(true);
    expect(isMixed([docs.a], 'config.opacity')).toBe(false);
  });
});
