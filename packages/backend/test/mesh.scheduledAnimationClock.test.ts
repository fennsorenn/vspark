/**
 * The scheduled_animation declaration's clock fields, as vspark declares them
 * (packages/shared/src/models.ts): a repeating queue's cycleStart is a wall
 * time like startEpoch, so a skewed writer's entry arrives with both moved by
 * the same offset — the entry's place in the pass (startEpoch - cycleStart) is
 * kept — while cycleMs, a length, arrives unchanged.
 */
import { describe, expect, it } from 'vitest';
import {
  ProjectModel,
  SceneModel,
  SceneNodeModel,
  ScheduledAnimationModel,
  typedCollection,
} from '@vspark/shared/models';
import { createMeshPeer, modelOf } from '@fennsorenn/mesh';
import { createLoopbackPair } from '@fennsorenn/mesh/integration';
import { putDoc, seedNodes } from './helpers/mesh.js';

interface Entry {
  id: string;
  avatarNodeId: string;
  clipId: string;
  startEpoch: number;
  speed: number;
  loop: boolean;
  cycleStart: number | null;
  cycleMs: number | null;
}

const MODELS = [
  ProjectModel,
  SceneModel,
  SceneNodeModel,
  ScheduledAnimationModel,
];

const RUCD = { read: true, update: true, create: true, delete: true };

async function pair(skewB: number) {
  const lb = createLoopbackPair('A', 'B');
  const a = createMeshPeer({
    identity: { peerId: 'A' },
    transports: [lb.a],
    models: MODELS,
  });
  const b = createMeshPeer({
    identity: { peerId: 'B' },
    transports: [lb.b],
    models: MODELS,
    now: () => Date.now() + skewB,
  });
  const ca = typedCollection<Entry>(a, 'scheduled_animation');
  const cb = typedCollection<Entry>(b, 'scheduled_animation');
  a.grants.grant({
    grantee: 'B',
    root: { rtype: 'home', id: 'A' },
    types: ['project', 'scene', 'scene_node', 'scheduled_animation'],
    rights: RUCD,
  });
  await lb.flush();
  seedNodes(a, 'av');
  await b.subscribe({
    types: ['project', 'scene', 'scene_node', 'scheduled_animation'],
  });
  return {
    ca,
    cb,
    flush: lb.flush,
    close: () => [a, b].forEach((p) => p.close()),
  };
}

describe('scheduled_animation clock fields', () => {
  it('declares startEpoch and cycleStart, not cycleMs', () => {
    expect(modelOf(ScheduledAnimationModel).decl.clockFields).toEqual([
      'startEpoch',
      'cycleStart',
    ]);
  });

  it("moves a skewed writer's cycleStart with its startEpoch and keeps cycleMs", async () => {
    const SKEW = 7000; // B's clock runs 7s ahead of A's
    const t = await pair(SKEW);
    try {
      const cycleStartOnB = Date.now() + SKEW;
      putDoc(t.cb, {
        id: 'e2',
        avatarNodeId: 'av',
        clipId: 'c2',
        startEpoch: cycleStartOnB + 2000,
        speed: 1,
        loop: false,
        cycleStart: cycleStartOnB,
        cycleMs: 3750,
      });
      await t.flush();
      const got = t.ca.get('e2')!;
      expect(Math.abs(got.cycleStart! - (cycleStartOnB - SKEW))).toBeLessThan(
        50
      );
      expect(
        Math.abs(got.startEpoch - got.cycleStart! - 2000)
      ).toBeLessThanOrEqual(1);
      expect(got.cycleMs).toBe(3750);
    } finally {
      t.close();
    }
  });

  it('leaves a null cycleStart null', async () => {
    const t = await pair(7000);
    try {
      putDoc(t.cb, {
        id: 'e1',
        avatarNodeId: 'av',
        clipId: 'c1',
        startEpoch: Date.now() + 7000,
        speed: 1,
        loop: true,
        cycleStart: null,
        cycleMs: null,
      });
      await t.flush();
      expect(t.ca.get('e1')!.cycleStart).toBeNull();
      expect(t.ca.get('e1')!.cycleMs).toBeNull();
    } finally {
      t.close();
    }
  });
});
