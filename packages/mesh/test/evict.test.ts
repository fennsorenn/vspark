/**
 * The root rule and eviction (audit P#1, collab scene delete).
 *
 * A grant's delete right never covers its root (Decided): one collab grant
 * gives full rights inside a scene and only read + update on the scene root
 * itself, so the root's author is never asked to delete it.
 *
 * Eviction (`MeshPeer.evict`, or a `beforeTx` hook calling `tx.evict`) drops
 * a subtree from the local replica without removing it: no tombstones,
 * nothing sent to whoever decides it, and the peer's own tabs drop it too.
 * Subscribing again later brings back the author's current state.
 */
import { describe, expect, it } from 'vitest';
import { createLoopbackPair, type LoopbackPair } from '../src/loopback.js';
import { createMeshPeer } from '../src/peer.js';
import type { TxOp, WriteOutcome } from '../src/collection.js';
import type { AppliedChange } from '../src/replica.js';
import type { MeshTransport } from '../src/transport.js';
import type { MeshMessage } from '../src/wire.js';
import { home } from './grantShapes.js';

interface Doc {
  id: string;
  p?: string;
  name?: string;
  [k: string]: unknown;
}

const ALL = { read: true, update: true, create: true, delete: true };
/** Top-level documents hang off the home named in `home` (A's by default). */
const parent = (d: Doc) =>
  d.p ? { rtype: 'doc', id: d.p } : home(String(d.home ?? 'A'));
const space = { types: ['doc'], root: { rtype: 'doc', id: 'space' } };

function recording(t: MeshTransport, log: MeshMessage[]): MeshTransport {
  return {
    start: (h) =>
      t.start({
        ...h,
        message: (peer, msg) => {
          log.push(msg);
          h.message(peer, msg);
        },
      }),
    stop: () => t.stop(),
  };
}

const writes = (log: MeshMessage[]) =>
  log.filter((m) => m.t === 'op' || m.t === 'tx');

async function settle(
  handles: { ack: Promise<WriteOutcome> }[],
  flush: () => Promise<void>
): Promise<WriteOutcome[]> {
  const all = Promise.all(handles.map((h) => h.ack));
  await flush();
  return all;
}

/** Author A holds `space` (with `inner` under it) and grants server S the
 *  collab shape: one grant on the space with every right, which by the root
 *  rule leaves out deleting the space itself. S's tab T reads everything S
 *  holds. `hook` is S's beforeTx. */
async function linked(
  opts: {
    hook?: (ops: readonly TxOp[], tx: { evict(id: string): void }) => void;
  } = {}
) {
  const pairs: LoopbackPair[] = [];
  const link = (x: string, y: string) => {
    const lb = createLoopbackPair(x, y);
    pairs.push(lb);
    return lb;
  };
  const as = link('A', 'S');
  const st = link('S', 'S#t');
  const atA: MeshMessage[] = [];
  const a = createMeshPeer({
    identity: { peerId: 'A' },
    transports: [recording(as.a, atA)],
    ackTimeoutMs: 500,
  });
  const s = createMeshPeer({
    identity: { peerId: 'S' },
    transports: [as.b, st.a],
    ackTimeoutMs: 500,
  });
  const t = createMeshPeer({
    identity: { peerId: 'S#t' },
    transports: [st.b],
    ackTimeoutMs: 500,
  });
  const aDocs = a.collection<Doc>('doc', { parent });
  const sDocs = s.collection<Doc>('doc', { parent, beforeTx: opts.hook });
  const tDocs = t.collection<Doc>('doc', { parent });
  aDocs.create({ id: 'space', name: 'space' });
  aDocs.create({ id: 'inner', p: 'space', name: 'inner' });
  aDocs.create({ id: 'leaf', p: 'inner', name: 'leaf' });
  a.grants.grant({ grantee: 'S', ...space, rights: ALL });
  s.grants.grant({
    grantee: 'S',
    root: home('S'),
    types: ['doc'],
    rights: ALL,
  });
  // S lets its tabs delete what it mounted from A, the space itself included:
  // A's grant (and the via: grant S keeps under it) leaves the space's own
  // delete out, and S turns such a delete into an eviction (`hook`).
  s.grants.grant({
    grantee: 'S',
    root: home('A'),
    types: ['doc'],
    rights: { delete: true },
  });
  const flush = async () => {
    for (let i = 0; i < 10; i++) for (const p of pairs) await p.flush();
  };
  await flush();
  const sub = s.subscribe(space);
  await flush();
  void t.subscribe({ types: ['doc'] });
  await flush();
  atA.length = 0;
  return { a, s, t, aDocs, sDocs, tDocs, atA, flush, sub };
}

describe('the root rule (one collab grant)', () => {
  it('delete is refused on the root and allowed inside', async () => {
    const x = await linked();
    expect(x.sDocs.get('leaf')).toBeTruthy();

    const inner = await settle([x.sDocs.remove('leaf')], x.flush);
    expect(inner.map((o) => o.status)).toEqual(['acked']);
    expect(x.aDocs.get('leaf')).toBeUndefined();

    // A single remove of the root, as an older peer would send it: the
    // author refuses it, and the root comes back here.
    const root = await settle([x.sDocs.remove('space')], x.flush);
    expect(root[0].status).toBe('rejected');
    expect(x.aDocs.get('space')).toBeTruthy();
    expect(x.sDocs.get('space')).toBeTruthy();
  });

  it('update on the root and create inside still pass', async () => {
    const x = await linked();
    const out = await settle(
      [
        x.sDocs.update('space', { name: 'renamed' }),
        x.sDocs.create({ id: 'new', p: 'space', name: 'new' }),
      ],
      x.flush
    );
    expect(out.map((o) => o.status)).toEqual(['acked', 'acked']);
    expect(x.aDocs.get('space')?.name).toBe('renamed');
    expect(x.aDocs.get('new')?.p).toBe('space');
  });
});

describe('evict', () => {
  it('drops the subtree here and at our tabs, with no tombstone, sending nothing to the author', async () => {
    const x = await linked();
    const seen: AppliedChange<Doc>[] = [];
    const tapped: AppliedChange<Doc>[] = [];
    x.sDocs.observe('**', (c) => seen.push(c));
    x.sDocs.onCommitted((c) => tapped.push(c));

    expect(x.s.evict('space')).toEqual(['leaf', 'inner', 'space']);
    await x.flush();

    for (const docs of [x.sDocs, x.tDocs])
      for (const id of ['space', 'inner', 'leaf']) {
        expect(docs.get(id)).toBeUndefined();
        expect(docs.replica.isTombstoned(id)).toBe(false);
      }
    expect(seen.map((c) => [c.op, c.id, c.evicted])).toEqual([
      ['remove', 'leaf', true],
      ['remove', 'inner', true],
      ['remove', 'space', true],
    ]);
    expect(tapped.every((c) => c.evicted && c.v === undefined)).toBe(true);
    expect(writes(x.atA)).toEqual([]);
    expect(x.aDocs.get('space')).toBeTruthy();
    expect(x.aDocs.get('leaf')).toBeTruthy();
  });

  it("a hook evicting a tab's delete: acked, nothing reaches the author, the tab keeps no tombstone", async () => {
    const x = await linked({
      hook: (ops, tx) => {
        for (const o of ops)
          if (o.op === 'remove' && o.id === 'space') tx.evict(o.id);
      },
    });
    const out = await settle(x.t.removeTree('space'), x.flush);
    expect(out.map((o) => o.status)).toEqual(['acked', 'acked', 'acked']);
    expect(writes(x.atA)).toEqual([]);
    expect(x.aDocs.get('space')).toBeTruthy();
    expect(x.aDocs.get('leaf')).toBeTruthy();
    for (const docs of [x.sDocs, x.tDocs])
      for (const id of ['space', 'inner', 'leaf']) {
        expect(docs.get(id)).toBeUndefined();
        expect(docs.replica.isTombstoned(id)).toBe(false);
      }
  });

  it("a hook evicting a local removeTree: the removals aren't made", async () => {
    const x = await linked({
      hook: (ops, tx) => {
        if (ops.some((o) => o.op === 'remove' && o.id === 'space'))
          tx.evict('space');
      },
    });
    const out = await settle(x.s.removeTree('space'), x.flush);
    expect(out.map((o) => o.status)).toEqual(['acked', 'acked', 'acked']);
    expect(writes(x.atA)).toEqual([]);
    expect(x.sDocs.get('space')).toBeUndefined();
    expect(x.sDocs.replica.isTombstoned('space')).toBe(false);
    expect(x.aDocs.get('space')).toBeTruthy();
  });

  it('writes to what a hook evicts are held back; a set beside them is written', async () => {
    const x = await linked({
      hook: (ops, tx) => {
        if (ops.some((o) => o.op === 'remove' && o.id === 'space'))
          tx.evict('space');
      },
    });
    x.sDocs.create({ id: 'local', home: 'S', name: 'local' });
    await x.flush();
    expect(x.tDocs.get('local')).toBeTruthy();
    // 'local' is S's and 'space' A's: two homes, so two sets (one batch
    // across both is refused, see homeDecides.test.ts).
    const out = await settle(
      [
        x.t.batch(() => x.tDocs.remove('local')),
        ...x.t.batch(() => x.tDocs.removeTree('space')),
      ],
      x.flush
    );
    expect(out.every((o) => o.status === 'acked')).toBe(true);
    expect(x.sDocs.get('local')).toBeUndefined();
    expect(x.sDocs.replica.isTombstoned('local')).toBe(true);
    expect(x.aDocs.get('space')).toBeTruthy();
  });

  it('a set refused where it is decided acks none of its evicted writes and evicts nothing', async () => {
    const x = await linked({
      hook: (ops, tx) => {
        for (const o of ops)
          if (o.op === 'remove' && o.id === 'gone') tx.evict(o.id);
      },
    });
    // S's persistence: a doc named 'boom' can't be stored.
    x.sDocs.onCommitted((c) => {
      if (c.doc?.name === 'boom') throw new Error('boom');
    });
    x.sDocs.create({ id: 'gone', home: 'S', name: 'gone' });
    x.sDocs.create({ id: 'local', home: 'S', name: 'local' });
    await x.flush();
    expect(x.tDocs.get('gone')).toBeTruthy();
    // Both in S's home: one set, S decides it, and its tap refuses it.
    const out = await settle(
      x.t.batch(() => [
        x.tDocs.remove('gone'),
        x.tDocs.update('local', { name: 'boom' }),
      ]),
      x.flush
    );
    expect(out.map((o) => o.status)).toEqual(['rejected', 'rejected']);
    for (const docs of [x.sDocs, x.tDocs]) {
      expect(docs.get('gone')?.name).toBe('gone');
      expect(docs.get('local')?.name).toBe('local');
    }
  });

  it("subscribing again after an eviction brings back the author's current state", async () => {
    const x = await linked();
    (await x.sub).unsubscribe();
    await x.flush();
    x.s.evict('space');
    await x.flush();
    x.aDocs.update('leaf', { name: 'changed meanwhile' });
    await x.flush();
    expect(x.sDocs.get('leaf')).toBeUndefined();

    void x.s.subscribe(space);
    await x.flush();
    expect(x.sDocs.get('space')).toBeTruthy();
    expect(x.sDocs.get('leaf')?.name).toBe('changed meanwhile');
    expect(x.tDocs.get('leaf')?.name).toBe('changed meanwhile');
  });

  it('an evict from anyone but our own server is ignored', async () => {
    const x = await linked();
    expect(x.tDocs.get('space')).toBeTruthy();
    // Drive the handler directly: S receives an evict "from" A.
    (
      x.s as unknown as {
        onMessage(from: string, m: MeshMessage): void;
      }
    ).onMessage('A', { t: 'evict', docs: [{ rtype: 'doc', id: 'space' }] });
    await x.flush();
    expect(x.sDocs.get('space')).toBeTruthy();
  });
});
