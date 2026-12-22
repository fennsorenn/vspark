/**
 * The scheduled_animation declaration's clock fields, as vspark declares them
 * (packages/shared/src/models.ts): a repeating queue's cycleStart is a wall
 * time like startEpoch, so a skewed writer's entry arrives with both moved by
 * the same offset — the entry's place in the pass (startEpoch - cycleStart) is
 * kept — while cycleMs, a length, arrives unchanged.
 */
import { describe, expect, it } from 'vitest';
import { MODELS as VSPARK_MODELS } from '@vspark/shared/models';
import { createLoopbackPair } from '../src/loopback.js';
import { createMeshPeer } from '../src/peer.js';
import type { ModelDecl } from '../src/collection.js';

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

const MODELS: Record<string, ModelDecl<any>> = {
  scheduled_animation: VSPARK_MODELS.scheduled_animation as ModelDecl<any>,
};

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
  const ca = a.collection<Entry>('scheduled_animation', { authority: 'self' });
  const cb = b.collection<Entry>('scheduled_animation', { authority: 'A' });
  a.grants.grant({
    grantee: 'B',
    entityRtype: 'scheduled_animation',
    entityId: '*',
    includeDescendants: false,
    pathPrefix: '',
    rights: RUCD,
  });
  await lb.flush();
  await b.subscribe({
    entityRtype: 'scheduled_animation',
    entityId: '*',
    includeDescendants: false,
    pathPrefix: '',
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
    expect(VSPARK_MODELS.scheduled_animation.clockFields).toEqual([
      'startEpoch',
      'cycleStart',
    ]);
  });

  it("moves a skewed writer's cycleStart with its startEpoch and keeps cycleMs", async () => {
    const SKEW = 7000; // B's clock runs 7s ahead of A's
    const t = await pair(SKEW);
    try {
      const cycleStartOnB = Date.now() + SKEW;
      t.cb.create({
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
      t.cb.create({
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
