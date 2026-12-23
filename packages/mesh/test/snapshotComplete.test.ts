/**
 * A snapshot from a tab's own server is complete (MeshPeer.dropAbsent).
 *
 * **Decided for now** (user, 2026-12-23), flagged for the mesh design review:
 * what a tab holds in a subscription's scope that its server's snapshot
 * carries neither as a document nor as a tombstone is gone for the tab, and
 * is dropped locally (no tombstone, nothing sent upstream). That covers an
 * eviction the tab missed while it was disconnected, and runtime documents
 * its server dropped when their author restarted (the server passes those on
 * to its tabs as `evict`).
 */
import { describe, expect, it } from 'vitest';
import { createLoopbackPair, type LoopbackPair } from '../src/loopback.js';
import { createMeshPeer, type MeshPeer } from '../src/peer.js';
import type { ModelDecl } from '../src/collection.js';
import type { AppliedChange } from '../src/replica.js';

interface Doc {
  id: string;
  x?: number;
}

const MODELS: Record<string, ModelDecl<any>> = {
  note: {},
  live: { channels: ['runtime'] },
};
const RUCD = { read: true, update: true, create: true, delete: true };
const all = (grantee: string, rtype: string) => ({
  grantee,
  entityRtype: rtype,
  entityId: '*',
  includeDescendants: false,
  pathPrefix: '',
  rights: RUCD,
});
const sub = (rtype: string) => ({
  entityRtype: rtype,
  entityId: '*',
  includeDescendants: false,
  pathPrefix: '',
});

async function serverAndTab() {
  const pairs: LoopbackPair[] = [];
  const pair = (x: string, y: string) => {
    const lb = createLoopbackPair(x, y);
    pairs.push(lb);
    return lb;
  };
  const st = pair('S', 'S#t');
  const flush = async (ms = 20) => {
    for (let i = 0; i < 4; i++) {
      for (const p of pairs) await p.flush();
      await new Promise((r) => setTimeout(r, ms));
    }
  };
  const cfg = {
    models: MODELS,
    clockHandshakeTimeoutMs: 50,
    ackTimeoutMs: 2000,
  };
  const s = createMeshPeer({
    identity: { peerId: 'S' },
    transports: [st.a],
    ...cfg,
  });
  const t = createMeshPeer({
    identity: { peerId: 'S#t' },
    transports: [st.b],
    ...cfg,
  });
  for (const p of [s, t]) for (const r of ['note', 'live']) p.collection(r);
  s.grants.grant(all('S', 'note'));
  s.grants.grant(all('S', 'live'));
  await flush();
  for (const r of ['note', 'live']) void t.subscribe(sub(r));
  await flush();
  const removes: AppliedChange<Doc>[] = [];
  t.collection<Doc>('note').observe('**', (ch) => {
    if (ch.op === 'remove') removes.push(ch);
  });
  return { s, t, st, flush, removes };
}

describe('a snapshot from your own server is complete', () => {
  it('an eviction the tab missed while away is dropped on reconnect', async () => {
    const x = await serverAndTab();
    x.s.collection<Doc>('note').create({ id: 'n1', x: 1 });
    x.s.collection<Doc>('note').create({ id: 'n2', x: 2 });
    await x.flush();
    expect(x.t.collection<Doc>('note').get('n1')).toBeDefined();

    x.st.disconnect();
    await x.flush();
    x.s.evict('n1'); // the tab is away and never hears it
    x.st.connect();
    await x.flush();

    expect(x.t.collection<Doc>('note').get('n1')).toBeUndefined();
    expect(x.t.collection<Doc>('note').get('n2')).toBeDefined();
    expect(x.removes.map((c) => [c.id, c.evicted])).toEqual([['n1', true]]);
    // A local drop, not a removal: nothing reached the server, and a later
    // write of the document brings it back to the tab.
    x.s.collection<Doc>('note').create({ id: 'n1', x: 3 });
    await x.flush();
    expect(x.t.collection<Doc>('note').get('n1')?.x).toBe(3);
    x.s.close();
    x.t.close();
  });

  it('a write the tab makes as a new subscription goes out is kept', async () => {
    const x = await serverAndTab();
    const h = x.t.collection<Doc>('note').create({ id: 'mine', x: 1 });
    void x.t.subscribe(sub('note')); // a second leg's snapshot, same tick
    await x.flush();
    expect((await h.ack).status).toBe('acked');
    expect(x.t.collection<Doc>('note').get('mine')).toBeDefined();
    expect(x.removes).toEqual([]);
    x.s.close();
    x.t.close();
  });

  it('a removal the tab missed still comes as a tombstone', async () => {
    const x = await serverAndTab();
    x.s.collection<Doc>('note').create({ id: 'n1', x: 1 });
    await x.flush();
    x.st.disconnect();
    await x.flush();
    x.s.collection<Doc>('note').remove('n1');
    x.st.connect();
    await x.flush();
    expect(x.t.collection<Doc>('note').get('n1')).toBeUndefined();
    expect(x.removes.map((c) => [c.id, !!c.evicted])).toEqual([['n1', false]]);
    x.s.close();
    x.t.close();
  });
});

describe('a server passes what it drops on to its tabs', () => {
  it('runtime documents dropped after the author restarts leave the tab too', async () => {
    const pairs: LoopbackPair[] = [];
    const pair = (x: string, y: string) => {
      const lb = createLoopbackPair(x, y);
      pairs.push(lb);
      return lb;
    };
    const as1 = pair('A', 'S');
    const as2 = pair('A', 'S');
    const st = pair('S', 'S#t');
    const flush = async () => {
      for (let i = 0; i < 4; i++) {
        for (const p of pairs) await p.flush();
        await new Promise((r) => setTimeout(r, 20));
      }
    };
    const cfg = { models: MODELS, clockHandshakeTimeoutMs: 50 };
    const startA = (tr: typeof as1.a): MeshPeer => {
      const a = createMeshPeer({
        identity: { peerId: 'A' },
        transports: [tr],
        ...cfg,
      });
      a.collection('live');
      a.grants.grant(all('S', 'live'));
      return a;
    };
    let a = startA(as1.a);
    const s = createMeshPeer({
      identity: { peerId: 'S' },
      transports: [as1.b, as2.b, st.a],
      ...cfg,
    });
    const t = createMeshPeer({
      identity: { peerId: 'S#t' },
      transports: [st.b],
      ...cfg,
    });
    for (const p of [s, t]) p.collection('live');
    s.grants.grant(all('S', 'live'));
    await flush();
    void s.subscribe(sub('live'));
    void t.subscribe(sub('live'));
    await flush();
    a.collection<Doc>('live').set(
      'r1',
      '',
      { id: 'r1', x: 1 },
      { channel: 'runtime' }
    );
    await flush();
    expect(t.collection<Doc>('live').get('r1')).toBeDefined();

    as1.disconnect();
    a.close();
    a = startA(as2.a); // restarted: its runtime state is gone
    await flush();

    expect(s.collection<Doc>('live').get('r1')).toBeUndefined();
    expect(t.collection<Doc>('live').get('r1')).toBeUndefined();
    for (const p of [a, s, t]) p.close();
  });
});
