/**
 * Same-kind edits (multi-select step 7): an edit of the primary goes to the
 * other selected items of its kind — only the fields it changes, in one batch.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

let batches = 0;
const kinds: Record<string, string> = { a: 'text', b: 'text', c: 'image' };
vi.mock('../src/mesh/peer', () => ({
  meshBatch: (fn: () => unknown) => {
    batches++;
    return fn();
  },
}));
vi.mock('../src/mesh/docs', () => ({
  collectionOf: () => ({
    get: (id: string) => (kinds[id] ? { kind: kinds[id] } : undefined),
  }),
}));

import {
  changedLeaves,
  commitWithPeers,
  sameKindPeers,
} from '../src/mesh/sameKindEdits';
import { useEditorStore } from '../src/store/editorStore';

describe('changedLeaves', () => {
  test('only what the patch changes, as dotted paths', () => {
    const before = {
      x: 1,
      config: { opacity: 1, url: 'u', nested: { a: 1, b: 2 } },
    };
    const patch = {
      x: 1,
      config: { opacity: 0.5, url: 'u', nested: { a: 1, b: 3 }, list: [1] },
    };
    expect(changedLeaves(before, patch)).toEqual([
      ['config.opacity', 0.5],
      ['config.nested.b', 3],
      ['config.list', [1]],
    ]);
  });
});

describe('sameKindPeers', () => {
  const kindOf = (id: string) => kinds[id];
  test('all of one kind: the others', () => {
    expect(sameKindPeers(['a', 'b'], 'a', kindOf)).toEqual(['b']);
  });
  test('mixed kinds or a single item: none', () => {
    expect(sameKindPeers(['a', 'b', 'c'], 'a', kindOf)).toEqual([]);
    expect(sameKindPeers(['a'], 'a', kindOf)).toEqual([]);
    expect(sameKindPeers(['a', 'b'], 'c', kindOf)).toEqual([]);
  });
});

describe('commitWithPeers', () => {
  beforeEach(() => {
    batches = 0;
  });

  test('copies the changed leaves to the peers in one batch', () => {
    useEditorStore.getState().setSelection('compose_layer', ['b', 'a']);
    const primary = vi.fn();
    const paths: unknown[] = [];
    commitWithPeers(
      'compose_layer',
      'a',
      { config: { opacity: 1, color: 'red' } },
      { config: { opacity: 0.2, color: 'red' } },
      primary,
      (...args) => paths.push(args)
    );
    expect(primary).toHaveBeenCalledOnce();
    expect(batches).toBe(1);
    expect(paths).toEqual([['b', 'config.opacity', 0.2]]);
  });

  test('without same-kind peers it writes only the primary', () => {
    useEditorStore.getState().setSelection('compose_layer', ['a', 'c']);
    const primary = vi.fn();
    const path = vi.fn();
    commitWithPeers('compose_layer', 'a', {}, { x: 2 }, primary, path);
    expect(primary).toHaveBeenCalledOnce();
    expect(path).not.toHaveBeenCalled();
    expect(batches).toBe(0);
  });
});
