import { describe, it, expect } from 'vitest';
import {
  isSpawnId,
  overlay,
  retargetToSpawn,
  spawnEnded,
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
    parentId: null,
    components: { transform: { x: 5 } },
  },
  startedAt: 1000,
  endsAt: 3000,
  ...over,
});

const node = {
  id: 'n1',
  parentId: 'g1',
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
      parentId: null,
      hidden: false,
      name: 'Card',
      components: { transform: { x: 5, y: 2, opacity: 0.5 }, tags: ['a'] },
    });
  });

  it('the spawn is its clip’s transport', () => {
    const pb = spawnPlayback(spawn());
    expect(pb).toMatchObject({ clipId: 'c1', state: 'playing', loop: false });
    expect(playheadAt(pb, 1500)).toBe(0.5);
    expect(spawnPlayback(spawn({ endsAt: null })).loop).toBe(true);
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
