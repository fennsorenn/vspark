import { parentOf, withParent } from '@fennsorenn/mesh';
import { describe, it, expect } from 'vitest';
import {
  isSpawnId,
  overlay,
  retargetToSpawn,
  spawnEnded,
  spawnEndsAt,
  spawnLoops,
  spawnPlayback,
  spawnedCopy,
  withSpawnedCopies,
  type SpawnDoc,
} from '../src/spawn.js';
import { playheadAt } from '../src/clipPlayback.js';

const spawn = (over: Partial<SpawnDoc> = {}): SpawnDoc => ({
  id: '__spawn:a',
  kind: 'scene_node',
  source: 'n1',
  clip: 'c1',
  sceneId: 's1',
  overrides: {
    hidden: false,
    components: { transform: { x: 5 } },
  },
  startedAt: 1000,
  endsAt: 3000,
  ...over,
});

const node = {
  id: 'n1',
  hidden: true,
  name: 'Card',
  components: { transform: { x: 1, y: 2, opacity: 0.5 }, tags: ['a'] },
};

describe('spawn helpers', () => {
  it('tells spawn ids apart', () => {
    expect(isSpawnId('__spawn:x')).toBe(true);
    expect(isSpawnId('n1')).toBe(false);
    expect(isSpawnId(undefined)).toBe(false);
  });

  it('overlay merges plain objects and replaces the rest', () => {
    expect(
      overlay({ a: { b: 1, c: 2 }, d: [1] }, { a: { b: 3 }, d: [2] })
    ).toEqual({
      a: { b: 3, c: 2 },
      d: [2],
    });
    expect(overlay(null, { a: 1 })).toEqual({ a: 1 });
  });

  it('a copy is its source with the overrides, under the spawn id', () => {
    expect(spawnedCopy(node, spawn())).toEqual({
      id: '__spawn:a',
      hidden: false,
      name: 'Card',
      components: { transform: { x: 5, y: 2, opacity: 0.5 }, tags: ['a'] },
    });
  });

  it('a copied node stands at the top of the scene, a layer with its source', () => {
    const src = withParent(node, { rtype: 'scene_node', id: 'g1' });
    expect(parentOf(spawnedCopy(src, spawn()))).toEqual({
      rtype: 'scene_node',
      id: 's1',
    });
    const at = { rtype: 'compose_layer', id: 'l0' };
    expect(
      parentOf(
        spawnedCopy(withParent(node, at), spawn({ kind: 'compose_layer' }))
      )
    ).toEqual(at);
  });

  it('the spawn is its clip’s transport', () => {
    const pb = spawnPlayback(spawn());
    expect(pb).toMatchObject({ state: 'playing', loop: false });
    expect(playheadAt(pb, 1500)).toBe(0.5);
    expect(spawnPlayback(spawn({ endsAt: null })).loop).toBe(true);
  });

  it('a looping clip with a timeout loops on the copy and still ends', () => {
    const sp = spawn({ endsAt: 5000, loop: true });
    expect(spawnLoops(sp)).toBe(true);
    expect(spawnPlayback(sp).loop).toBe(true);
    expect(spawnEnded(sp, 5000)).toBe(true);
    expect(spawnLoops(spawn({ endsAt: null, loop: false }))).toBe(false);
  });

  it('ends at the earlier of the clip’s end and the timeout', () => {
    const once = { duration: 2, loop: false };
    const looping = { duration: 2, loop: true };
    expect(spawnEndsAt(1000, once)).toBe(3000);
    expect(spawnEndsAt(1000, once, 1)).toBe(2000);
    expect(spawnEndsAt(1000, once, 5)).toBe(3000);
    expect(spawnEndsAt(1000, looping)).toBeNull();
    expect(spawnEndsAt(1000, looping, 4)).toBe(5000);
    // Empty, zero or nonsense timeouts mean none.
    expect(spawnEndsAt(1000, looping, 0)).toBeNull();
    expect(spawnEndsAt(1000, looping, -3)).toBeNull();
    expect(spawnEndsAt(1000, looping, null)).toBeNull();
    expect(spawnEndsAt(1000, looping, NaN)).toBeNull();
  });

  it('ends at endsAt; a looping one never does', () => {
    expect(spawnEnded(spawn(), 2999)).toBe(false);
    expect(spawnEnded(spawn(), 3000)).toBe(true);
    expect(spawnEnded(spawn({ endsAt: null }), 1e15)).toBe(false);
  });

  it('retargets entries aimed at the source only', () => {
    const lane = { targetKind: 'scene_node', targetId: 'n1', paramPath: 'x' };
    expect(retargetToSpawn(lane, spawn())).toEqual({
      ...lane,
      targetId: '__spawn:a',
    });
    const other = { ...lane, targetId: 'n2' };
    expect(retargetToSpawn(other, spawn())).toBe(other);
  });

  it('adds copies of live spawns whose source is listed', () => {
    const docs = [node, { id: 'n2' }];
    const out = withSpawnedCopies(
      docs,
      [
        spawn(),
        spawn({ id: '__spawn:ended', endsAt: 1500 }),
        spawn({ id: '__spawn:other', source: 'elsewhere' }),
        spawn({ id: '__spawn:layer', kind: 'compose_layer' }),
      ],
      'scene_node',
      2000
    );
    expect(out.map((d) => d.id)).toEqual(['n1', 'n2', '__spawn:a']);
    // Nothing to add: the same list back.
    expect(withSpawnedCopies(docs, [], 'scene_node')).toBe(docs);
  });
});
