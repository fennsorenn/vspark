/**
 * Several copied items of one kind (multi-select step 9): `clipboardOf`
 * wraps them in a `many` entry, `clipboardItems` reads one or several, and
 * the JSON form survives a round trip.
 */
import { describe, expect, it } from 'vitest';
import {
  clipboardItems,
  clipboardOf,
  parseClipboardJson,
  type ClipboardPayload,
} from '../src/clipboard';

const graph = (name: string): ClipboardPayload => ({
  kind: 'graph',
  name,
  descriptor: { id: name, label: name, readonly: false, nodes: [], edges: [] },
  sourceOwnerKind: 'project',
});

describe('clipboard with several items', () => {
  it('one item stays as it is; several become a many entry', () => {
    expect(clipboardOf([graph('A')])).toEqual(graph('A'));
    expect(clipboardOf([graph('A'), graph('B')])).toEqual({
      kind: 'many',
      items: [graph('A'), graph('B')],
    });
  });

  it('reads the items of a kind from either form', () => {
    expect(clipboardItems(graph('A'), 'graph').map((g) => g.name)).toEqual([
      'A',
    ]);
    const many = clipboardOf([graph('A'), graph('B')]);
    expect(clipboardItems(many, 'graph').map((g) => g.name)).toEqual([
      'A',
      'B',
    ]);
    expect(clipboardItems(many, 'camera-effect')).toEqual([]);
    expect(clipboardItems(null, 'graph')).toEqual([]);
  });

  it('a many entry survives the OS clipboard JSON', () => {
    const many = clipboardOf([graph('A'), graph('B')]);
    const json = JSON.stringify({
      vspark: 'vspark.clipboard.v1',
      payload: many,
    });
    expect(parseClipboardJson(json)).toEqual(many);
  });
});
