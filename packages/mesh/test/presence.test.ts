/**
 * Presence documents (ModelDecl.presence): a participant's documents last
 * while it is connected. The peer that decides them removes them when the
 * writer's link drops; the writer publishes them again when it is back.
 */
import { describe, expect, it } from 'vitest';
import { createLoopbackPair } from '../src/loopback.js';
import { createMeshPeer, type MeshPeer } from '../src/peer.js';
import type { ModelDecl } from '../src/collection.js';
import { home, homeParent } from './grantShapes.js';

interface Here {
  id: string;
  scene: string;
}

const MODELS: Record<string, ModelDecl<any>> = {
  here: { presence: true },
  note: {},
  // Presence on the runtime channel (retained, no ack): no undo, no ack.
  live: { presence: true, channels: ['runtime'] },
};

const RUCD = { read: true, update: true, create: true, delete: true };
const ALL = (rtype: string) => ({ types: [rtype] });

const settle = async (flush: () => Promise<void>, ms = 50) => {
  await flush();
  await new Promise((r) => setTimeout(r, ms));
  await flush();
};

/** Server A decides; its tab B writes (its clock `skewB` ms off A's).
 *  Presence hangs off the writer's own home, a tab home, which its server
 *  decides (the interim rule until phase 4 moves presence onto homes);
 *  ordinary notes hang off A's home. */
const B = 'A#b';
async function pair(skewB = 0) {
  const lb = createLoopbackPair('A', B);
  const a = createMeshPeer({
    identity: { peerId: 'A' },
    transports: [lb.a],
    models: MODELS,
    clockHandshakeTimeoutMs: 200,
  });
  const b = createMeshPeer({
    identity: { peerId: B },
    transports: [lb.b],
    models: MODELS,
    clockHandshakeTimeoutMs: 200,
    ...(skewB ? { now: () => Date.now() + skewB } : {}),
  });
  const ha = a.collection<Here>('here', { parent: homeParent(B) });
  const na = a.collection<Here>('note', { parent: homeParent('A') });
  const hb = b.collection<Here>('here', { parent: homeParent(B) });
  const nb = b.collection<Here>('note', { parent: homeParent('A') });
  const la = a.collection<Here>('live', { parent: homeParent(B) });
  const lb2 = b.collection<Here>('live', { parent: homeParent(B) });
  // A tab's home sits under its server's home, so one grant covers both.
  for (const rtype of ['here', 'note', 'live'])
    a.grants.grant({
      grantee: B,
      root: home('A'),
      ...ALL(rtype),
      rights: RUCD,
    });
  await settle(lb.flush, 300);
  const close = () => [a, b].forEach((p: MeshPeer) => p.close());
  return { lb, a, b, ha, na, hb, nb, la, lb2, close };
}

describe('presence documents', () => {
  it('the deciding server removes a writer’s presence when its link drops', async () => {
    const t = await pair();
    try {
      await t.hb.create({ id: 'h1', scene: 'S' }).ack;
      expect(t.ha.get('h1')).toMatchObject({ scene: 'S' });
      // Presence is not a document edit: nothing to undo.
      expect(t.b.undoStatus().canUndo).toBe(false);
      await t.nb.create({ id: 'n1', scene: 'S' }).ack;
      t.lb.disconnect();
      expect(t.ha.get('h1')).toBeUndefined();
      // Ordinary documents stay.
      expect(t.na.get('n1')).toBeDefined();
    } finally {
      t.close();
    }
  });

  it('the writer publishes it again when it is back, also with a clock behind', async () => {
    const t = await pair(-30_000);
    try {
      await t.hb.create({ id: 'h1', scene: 'S' }).ack;
      t.hb.set('h1', 'scene', 'T');
      await settle(t.lb.flush);
      t.lb.disconnect();
      expect(t.ha.get('h1')).toBeUndefined();
      t.lb.connect();
      await settle(t.lb.flush, 300);
      expect(t.ha.get('h1')).toMatchObject({ scene: 'T' });
    } finally {
      t.close();
    }
  });

  it('presence written while offline goes out on connect; a removed one stays gone', async () => {
    const t = await pair();
    try {
      await t.hb.create({ id: 'gone', scene: 'S' }).ack;
      t.lb.disconnect();
      expect((await t.hb.create({ id: 'h2', scene: 'S' }).ack).status).toBe(
        'rejected'
      );
      t.hb.remove('gone');
      t.lb.connect();
      await settle(t.lb.flush, 300);
      expect(t.ha.get('h2')).toMatchObject({ scene: 'S' });
      expect(t.ha.get('gone')).toBeUndefined();
    } finally {
      t.close();
    }
  });

  it('works on an unacked retained channel (runtime)', async () => {
    const t = await pair();
    try {
      t.lb2.create({ id: 'v1', scene: 'S' }, { channel: 'runtime' });
      await settle(t.lb.flush);
      expect(t.la.get('v1')).toMatchObject({ scene: 'S' });
      t.lb.disconnect();
      expect(t.la.get('v1')).toBeUndefined();
      t.lb.connect();
      await settle(t.lb.flush, 300);
      expect(t.la.get('v1')).toMatchObject({ scene: 'S' });
    } finally {
      t.close();
    }
  });
});
