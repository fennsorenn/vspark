/**
 * Whole-object writes through a multi-edit scope (mesh/multiEdit.ts): edge
 * cases of the representative-vs-peers diff.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

const writes: unknown[][] = [];
const docs: Record<string, Record<string, unknown>> = {};
vi.mock('../src/mesh/peer', () => ({
  meshBatch: (fn: () => unknown) => fn(),
}));
vi.mock('../src/mesh/docs', () => ({
  collectionOf: () => ({ get: (id: string) => docs[id] }),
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
  commitLayerPatch,
  commitNodePatch,
  commitNodePath,
  commitTyped,
  setMultiEditScope,
} from '../src/mesh/multiEdit';

const peerWrites = (id: string) => writes.filter((w) => w[1] === id);

beforeEach(() => {
  writes.length = 0;
  for (const k of Object.keys(docs)) delete docs[k];
});

describe('multi-edit — a mixed field set to the representative’s value', () => {
  test('the peers get the value the user typed', () => {
    docs.a = { components: { light: { intensity: 2 } } };
    docs.b = { components: { light: { intensity: 7 } } };
    setMultiEditScope({
      rtype: 'scene_node',
      ids: ['a', 'b'],
      representativeId: 'a',
    });
    // The mixed NumInput starts empty; the user types 2 (a's value) to make
    // every item 2. NumInput marks that commit as typed.
    commitTyped('components.light.intensity', () =>
      commitNodePath('a', 'components.light.intensity', 2)
    );

    expect(peerWrites('b')).toEqual([
      ['path', 'b', 'components.light.intensity', 2],
    ]);
  });

  test('a typed value inside a whole-object write copies only that field', () => {
    docs.a = { config: { fontSize: 20, color: 'red' } };
    docs.b = { config: { fontSize: 30, color: 'blue' } };
    setMultiEditScope({
      rtype: 'compose_layer',
      ids: ['a', 'b'],
      representativeId: 'a',
    });
    commitTyped('config.fontSize', () =>
      commitLayerPatch('a', { config: { fontSize: 20, color: 'red' } } as never)
    );

    expect(peerWrites('b')).toEqual([['lpath', 'b', 'config.fontSize', 20]]);
  });

  test('without the typed mark an unchanged value is not copied', () => {
    docs.a = { components: { light: { intensity: 2 } } };
    docs.b = { components: { light: { intensity: 7 } } };
    setMultiEditScope({
      rtype: 'scene_node',
      ids: ['a', 'b'],
      representativeId: 'a',
    });
    commitNodePath('a', 'components.light.intensity', 2);

    expect(peerWrites('b')).toEqual([]);
  });
});

describe('multi-edit — the representative lacks the object a write lands in', () => {
  test('a godray edit copies only the edited field to a peer (patch)', () => {
    // A godray caster gets no `components.godray` when created
    // (createKinds.ts); the peer has one, edited before.
    docs.a = { kind: 'godray_caster', components: {} };
    docs.b = {
      kind: 'godray_caster',
      components: { godray: { density: 0.5, decay: 0.8 } },
    };
    setMultiEditScope({
      rtype: 'scene_node',
      ids: ['a', 'b'],
      representativeId: 'a',
    });
    commitNodePatch('a', { components: { godray: { scale: 0.7 } } } as never);

    expect(peerWrites('b')).toEqual([
      ['path', 'b', 'components.godray.scale', 0.7],
    ]);
  });

  test('a material slot first edited on the representative copies only the field (path)', () => {
    // MaterialRow seeds a missing slot entry as one object write.
    docs.a = { properties: {} };
    docs.b = {
      properties: {
        materialOverrides: { body: { shader: 'pbr', roughness: 0.2 } },
      },
    };
    setMultiEditScope({
      rtype: 'scene_node',
      ids: ['a', 'b'],
      representativeId: 'a',
    });
    commitNodePath('a', 'properties.materialOverrides.body', {
      shader: 'pbr',
      metalness: 1,
    });

    // b keeps its roughness: only what the edit set is copied.
    expect(peerWrites('b')).toEqual([
      ['path', 'b', 'properties.materialOverrides.body.shader', 'pbr'],
      ['path', 'b', 'properties.materialOverrides.body.metalness', 1],
    ]);
  });

  test('a visibility slider on a layer without visibility copies only that slider', () => {
    // VisibilitySection writes only the field its control edits.
    docs.a = { config: {} };
    docs.b = { config: { visibility: { idle: 0.1, hold: 30 } } };
    setMultiEditScope({
      rtype: 'compose_layer',
      ids: ['a', 'b'],
      representativeId: 'a',
    });
    commitLayerPatch('a', { config: { visibility: { normal: 0.5 } } } as never);

    expect(peerWrites('b')).toEqual([
      ['lpath', 'b', 'config.visibility.normal', 0.5],
    ]);
  });
});
