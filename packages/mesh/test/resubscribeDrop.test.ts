/**
 * A resubscribe drops runtime documents the source no longer holds
 * (MeshPeer.dropAbsentRuntime). Runtime state lives only while its author
 * runs and leaves no tombstones when the author restarts, so after a restart
 * the snapshot is the only statement that it is gone. Documents (a channel
 * with authority acks) keep today's behaviour: a document missing from a
 * snapshot is kept, only a tombstone removes it.
 *
 * Topology: B subscribes to the servers A and C. "Restarting" A closes it and
 * starts a fresh peer with the same id over a second link to B, holding only
 * what a durable peer hydrates (committed documents), not runtime state.
 */
import { describe, expect, it } from 'vitest';
import { createLoopbackPair, type LoopbackPair } from '../src/loopback.js';
import { createMeshPeer, type MeshPeer } from '../src/peer.js';
import type { ModelDecl } from '../src/collection.js';
import type { AppliedChange } from '../src/replica.js';
import type { MeshTransport } from '../src/transport.js';
import type { MeshMessage } from '../src/wire.js';

interface Doc {
  id: string;
  x?: number;
  parent?: string;
}

/** Every top-level document, whoever holds it, hangs off one home (A's):
 *  a grant rooted there covers every document of its types. */
const TOP = { rtype: 'home', id: 'A' };
const MODELS: Record<string, ModelDecl<any>> = {
  live: {
    channels: ['runtime'],
    parent: (d: Doc) => (d.parent ? { rtype: 'note', id: d.parent } : TOP),
  },
  note: { parent: () => TOP },
  seen: { presence: true, channels: ['runtime'], parent: () => TOP },
};

const RUCD = { read: true, update: true, create: true, delete: true };
const READ = { read: true };
/** A grant on `rtype` everywhere (`id` '*') or on the one document `id`. */
const grant = (
  grantee: string,
  rtype: string,
  rights: Record<string, boolean>,
  id = '*'
) => ({
  grantee,
  root: id === '*' ? TOP : { rtype, id },
  types: [rtype],
  rights,
});
/** A subscription to `rtype` (`id` '*') or to the one document `id`. */
const sub = (rtype: string, id = '*') =>
  id === '*' ? { types: [rtype] } : { types: [rtype], root: { rtype, id } };

/** Calls `onSub` right after B sends a `sub` message over the link. */
function tapSubs(t: MeshTransport, onSub: () => void): MeshTransport {
  return {
    start: (h) =>
      t.start({
        ...h,
        peerConnected: (peer, link) =>
          h.peerConnected(peer, {
            ...link,
            send: (msg: MeshMessage) => {
              link.send(msg);
              if (msg.t === 'sub') onSub();
            },
          }),
      }),
    stop: () => t.stop(),
  };
}

interface Opts {
  /** A's grant to B on `live` (default: read, update, create, delete). */
  aLive?: Record<string, boolean>;
  aLiveId?: string;
  /** The one `live` doc C lets B read (default: all). */
  cLiveId?: string;
  /** Is C linked at all. */
  withC?: boolean;
}

async function topology(opts: Opts = {}) {
  const pairs: LoopbackPair[] = [];
  const pair = (x: string, y: string) => {
    const lb = createLoopbackPair(x, y);
    pairs.push(lb);
    return lb;
  };
  const ab1 = pair('A', 'B');
  const ab2 = pair('A', 'B'); // the restarted A's link; idle until then
  const cb = pair('C', 'B');
  const flush = async (ms = 30) => {
    for (let i = 0; i < 3; i++) {
      for (const p of pairs) await p.flush();
      await new Promise((r) => setTimeout(r, ms));
    }
  };
  let onSub: (() => void) | undefined;
  const cfg = { models: MODELS, clockHandshakeTimeoutMs: 50 };
  const startA = (transport: MeshTransport, now?: () => number) => {
    const a = createMeshPeer({
      identity: { peerId: 'A' },
      transports: [transport],
      ...cfg,
      ...(now ? { now } : {}),
    });
    for (const rtype of ['live', 'note', 'seen']) a.collection(rtype);
    a.grants.grant(grant('B', 'live', opts.aLive ?? RUCD, opts.aLiveId ?? '*'));
    a.grants.grant(grant('B', 'note', RUCD));
    a.grants.grant(grant('B', 'seen', RUCD));
    return a;
  };
  let a = startA(ab1.a);
  const c = createMeshPeer({
    identity: { peerId: 'C' },
    transports: opts.withC ? [cb.a] : [],
    ...cfg,
  });
  c.collection('live');
  c.grants.grant(grant('B', 'live', READ, opts.cLiveId ?? '*'));
  const b = createMeshPeer({
    identity: { peerId: 'B' },
    transports: [
      tapSubs(ab1.b, () => onSub?.()),
      tapSubs(ab2.b, () => onSub?.()),
      cb.b,
    ],
    ...cfg,
  });
  for (const rtype of ['live', 'note', 'seen']) b.collection(rtype);
  await flush();
  for (const rtype of ['live', 'note', 'seen']) void b.subscribe(sub(rtype));
  await flush();

  const removes: AppliedChange<Doc>[] = [];
  b.collection<Doc>('live').observe('**', (ch) => {
    if (ch.op === 'remove') removes.push(ch);
  });

  return {
    get a() {
      return a;
    },
    b,
    c,
    flush,
    removes,
    /** C's link drops. */
    dropC: () => cb.disconnect(),
    set onSub(fn: (() => void) | undefined) {
      onSub = fn;
    },
    /** A restarts: committed docs come back from its store with their
     *  stamps, runtime state doesn't. `hydrate` runs on the new peer before
     *  it links. */
    async restartA(
      hydrate: (a: MeshPeer) => void = () => {},
      now?: () => number
    ) {
      ab1.disconnect();
      a.close();
      a = startA(ab2.a, now);
      hydrate(a);
      await flush();
    },
    close() {
      for (const p of [a, b, c]) p.close();
    },
  };
}

describe('resubscribe drops runtime documents', () => {
  it('a runtime doc the restarted source no longer holds is dropped, and listeners see a removal', async () => {
    const t = await topology();
    try {
      t.a.collection<Doc>('live').create({ id: 'r1', x: 1 });
      await t.flush();
      expect(t.b.collection<Doc>('live').get('r1')).toMatchObject({ x: 1 });

      await t.restartA();
      expect(t.b.collection<Doc>('live').get('r1')).toBeUndefined();
      expect(t.removes).toHaveLength(1);
      expect(t.removes[0]).toMatchObject({
        op: 'remove',
        id: 'r1',
        origin: 'A',
        dropped: true,
      });
      // No tombstone: the author publishing it again brings it back, even
      // with a clock far behind the stamps it had before.
      expect(t.b.collection<Doc>('live').replica.isTombstoned('r1')).toBe(
        false
      );
    } finally {
      t.close();
    }
  });

  it('the restarted author can publish it again with an older clock', async () => {
    const t = await topology();
    try {
      t.a.collection<Doc>('live').create({ id: 'r1', x: 1 });
      await t.flush();
      await t.restartA(undefined, () => Date.now() - 60_000);
      expect(t.b.collection<Doc>('live').get('r1')).toBeUndefined();
      t.a.collection<Doc>('live').create({ id: 'r1', x: 2 });
      await t.flush();
      expect(t.b.collection<Doc>('live').get('r1')).toMatchObject({ x: 2 });
    } finally {
      t.close();
    }
  });

  it('a runtime doc still in the snapshot stays, with its newer value', async () => {
    const t = await topology();
    try {
      t.a.collection<Doc>('live').create({ id: 'r1', x: 1 });
      await t.flush();
      await t.restartA((a) =>
        a.collection<Doc>('live').create({ id: 'r1', x: 5 })
      );
      expect(t.b.collection<Doc>('live').get('r1')).toMatchObject({ x: 5 });
      expect(t.removes).toHaveLength(0);
    } finally {
      t.close();
    }
  });

  it('a runtime doc the restarted author republished with a clock behind takes the snapshot’s value', async () => {
    const t = await topology();
    try {
      t.a.collection<Doc>('live').create({ id: 'r1', x: 1 });
      await t.flush();
      const changes: AppliedChange<Doc>[] = [];
      t.b.collection<Doc>('live').observe('**', (ch) => changes.push(ch));
      await t.restartA(
        (a) => a.collection<Doc>('live').create({ id: 'r1', x: 5 }),
        () => Date.now() - 60_000
      );
      expect(t.b.collection<Doc>('live').get('r1')).toMatchObject({ x: 5 });
      expect(t.a.collection<Doc>('live').get('r1')).toMatchObject({ x: 5 });
      // Replaced in place: listeners see an update, not a removal.
      expect(t.removes).toHaveLength(0);
      expect(changes.map((c) => c.op)).toEqual(['upsert']);
      // Later writes from the author apply again.
      t.a.collection<Doc>('live').set('r1', 'x', 6);
      await t.flush();
      expect(t.b.collection<Doc>('live').get('r1')).toMatchObject({ x: 6 });
    } finally {
      t.close();
    }
  });

  it('a persisted doc with a newer held stamp keeps LWW against the snapshot', async () => {
    const t = await topology();
    try {
      t.a.collection<Doc>('note').create({ id: 'n1', x: 1 });
      await t.flush();
      await t.restartA((a) =>
        a
          .collection<Doc>('note')
          .put({ id: 'n1', x: 9 }, { v: { t: 1, c: 0, n: 'A' } })
      );
      expect(t.b.collection<Doc>('note').get('n1')).toMatchObject({ x: 1 });
    } finally {
      t.close();
    }
  });

  it('a persisted doc missing from the snapshot keeps today’s behaviour (kept)', async () => {
    const t = await topology();
    try {
      t.a.collection<Doc>('note').create({ id: 'n1', x: 1 });
      await t.flush();
      expect(t.b.collection<Doc>('note').get('n1')).toBeDefined();
      await t.restartA(); // the store lost it, no tombstone either
      expect(t.b.collection<Doc>('note').get('n1')).toMatchObject({ x: 1 });
    } finally {
      t.close();
    }
  });

  it('a doc this peer decides is kept', async () => {
    // A lets B read `live` only, so B decides its own `live` docs (the
    // collab shape, where A decides them, is the next test).
    const t = await topology({ aLive: READ });
    try {
      t.b.collection<Doc>('live').create({ id: 'mine', x: 1 });
      t.a.collection<Doc>('live').create({ id: 'theirs', x: 1 });
      await t.flush();
      await t.restartA();
      expect(t.b.collection<Doc>('live').get('mine')).toMatchObject({ x: 1 });
      expect(t.b.collection<Doc>('live').get('theirs')).toBeUndefined();
    } finally {
      t.close();
    }
  });

  it('a doc this server wrote under a write grant from the restarted peer is kept', async () => {
    // The collab shape: A grants B create/update/delete on `live`, so A
    // decides B's writes there — but B wrote them and B still runs.
    const t = await topology();
    try {
      const live = t.b.collection<Doc>('live');
      live.create({ id: 'mine', x: 1 });
      t.a.collection<Doc>('live').create({ id: 'theirs', x: 1 });
      await t.flush();
      expect(t.a.collection<Doc>('live').get('mine')).toMatchObject({ x: 1 });
      await t.restartA();
      expect(live.get('mine')).toMatchObject({ x: 1 });
      expect(live.get('theirs')).toBeUndefined();
      expect(t.removes.map((r) => r.id)).toEqual(['theirs']);
    } finally {
      t.close();
    }
  });

  it('a doc one of this server’s participants wrote is kept', async () => {
    const t = await topology();
    try {
      const live = t.b.collection<Doc>('live');
      // As a tab of B's write would land on B: root stamp from `B#tab`.
      live.put({ id: 'tabs', x: 1 }, { v: { t: 1, c: 0, n: 'B#tab' } });
      await t.flush();
      await t.restartA();
      expect(live.get('tabs')).toMatchObject({ x: 1 });
      expect(t.removes).toHaveLength(0);
    } finally {
      t.close();
    }
  });

  it('a doc another active source serves is kept', async () => {
    // A only lets B read `live`: were it to decide every `live` write, it
    // would refuse C's documents as B passed them on.
    const t = await topology({ withC: true, aLive: READ, cLiveId: 'fromC' });
    try {
      t.c.collection<Doc>('live').create({ id: 'fromC', x: 1 });
      t.a.collection<Doc>('live').create({ id: 'fromA', x: 1 });
      await t.flush();
      expect(t.b.collection<Doc>('live').get('fromC')).toBeDefined();
      await t.restartA();
      // A's grant covers every `live` doc, so A is a source for fromC too;
      // C still serves it.
      expect(t.b.collection<Doc>('live').get('fromC')).toMatchObject({ x: 1 });
      expect(t.b.collection<Doc>('live').get('fromA')).toBeUndefined();
    } finally {
      t.close();
    }
  });

  it('a doc two active sources may both hold is kept', async () => {
    // A and C both let B read every `live` doc: B cannot tell which of them
    // holds fromA, so C's active subscription keeps it (until C's own
    // snapshot or a removal says otherwise).
    const t = await topology({ withC: true, aLive: READ });
    try {
      t.a.collection<Doc>('live').create({ id: 'fromA', x: 1 });
      await t.flush();
      await t.restartA();
      expect(t.b.collection<Doc>('live').get('fromA')).toMatchObject({ x: 1 });
    } finally {
      t.close();
    }
  });

  it('a doc the restarted source was never a source for is kept', async () => {
    // A grants B one `live` doc only; another doc came from C, which is
    // gone by the time A restarts.
    const t = await topology({ withC: true, aLive: READ, aLiveId: 'fromA' });
    try {
      t.c.collection<Doc>('live').create({ id: 'fromC', x: 1 });
      t.a.collection<Doc>('live').create({ id: 'fromA', x: 1 });
      await t.flush();
      t.dropC();
      await t.flush();
      await t.restartA();
      expect(t.b.collection<Doc>('live').get('fromC')).toMatchObject({ x: 1 });
      expect(t.b.collection<Doc>('live').get('fromA')).toBeUndefined();
    } finally {
      t.close();
    }
  });

  it('only docs in the subscription’s scope are dropped by its snapshot', async () => {
    // Two subscriptions on `live` (each doc by id); after the restart the
    // author has published `z1` again but not `a1`. `a1`'s snapshot must not
    // drop `z1`, which it doesn't cover.
    const t = await topology();
    try {
      const live = t.b.collection<Doc>('live');
      await t.b.subscribe(sub('live', 'a1'));
      await t.b.subscribe(sub('live', 'z1'));
      t.a.collection<Doc>('live').create({ id: 'a1', x: 1 });
      t.a.collection<Doc>('live').create({ id: 'z1', x: 1 });
      await t.flush();
      // (The broad `live` '*' subscription from topology() covers both too;
      // its snapshot carries z1.)
      await t.restartA((a) =>
        a.collection<Doc>('live').create({ id: 'z1', x: 2 })
      );
      expect(live.get('a1')).toBeUndefined();
      expect(live.get('z1')).toMatchObject({ x: 2 });
      expect(t.removes.map((r) => r.id)).toEqual(['a1']);
    } finally {
      t.close();
    }
  });

  it('a write made after the subscription went out is kept', async () => {
    const t = await topology();
    try {
      let wrote = false;
      await t.restartA(() => {
        t.onSub = () => {
          if (wrote) return;
          wrote = true;
          t.b.collection<Doc>('live').create({ id: 'p1', x: 1 });
        };
      });
      t.onSub = undefined;
      expect(wrote).toBe(true);
      expect(t.b.collection<Doc>('live').get('p1')).toMatchObject({ x: 1 });
      expect(t.a.collection<Doc>('live').get('p1')).toMatchObject({ x: 1 });
    } finally {
      t.close();
    }
  });

  it('a write to a present doc made after the subscription went out wins over the snapshot', async () => {
    const t = await topology();
    try {
      t.a.collection<Doc>('live').create({ id: 'r1', x: 1 });
      await t.flush();
      let wrote = false;
      await t.restartA((a) => {
        a.collection<Doc>('live').create({ id: 'r1', x: 5 });
        t.onSub = () => {
          if (wrote) return;
          wrote = true;
          t.b.collection<Doc>('live').set('r1', 'x', 7);
        };
      });
      t.onSub = undefined;
      expect(wrote).toBe(true);
      expect(t.b.collection<Doc>('live').get('r1')).toMatchObject({ x: 7 });
      expect(t.a.collection<Doc>('live').get('r1')).toMatchObject({ x: 7 });
    } finally {
      t.close();
    }
  });

  it('a held doc whose child hangs off it is dropped with the child', async () => {
    const t = await topology();
    try {
      t.a.collection<Doc>('note').create({ id: 'n1' });
      t.a.collection<Doc>('live').create({ id: 'k1', parent: 'n1' });
      await t.flush();
      await t.restartA((a) =>
        a
          .collection<Doc>('note')
          .put({ id: 'n1' }, { v: { t: 1, c: 0, n: 'A' } })
      );
      expect(t.b.collection<Doc>('note').get('n1')).toBeDefined();
      expect(t.b.collection<Doc>('live').get('k1')).toBeUndefined();
      expect(t.b.subtreeIds('n1')).toEqual(['n1']);
    } finally {
      t.close();
    }
  });

  it('our own presence is kept and published again', async () => {
    const t = await topology();
    try {
      t.b.collection<Doc>('seen').create({ id: 'me', x: 1 });
      t.a.collection<Doc>('seen').create({ id: 'other', x: 1 });
      await t.flush();
      await t.restartA();
      expect(t.b.collection<Doc>('seen').get('me')).toMatchObject({ x: 1 });
      expect(t.b.collection<Doc>('seen').get('other')).toBeUndefined();
    } finally {
      t.close();
    }
  });
});
