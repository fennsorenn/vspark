/**
 * Multi-document writes as one message (`tx`, see wire.ts TxMsg). What one
 * `batch` issues — a subtree delete, a paste, a multi-select edit — travels
 * as ONE tx per recipient. The receiver checks every op before it applies
 * any, shows the whole set to the `beforeTx` hooks, then applies it in order
 * and notifies observers once it is all in. One refused op refuses the set.
 * A peer that never announced the capability gets the single ops.
 */
import { describe, expect, it } from 'vitest';
import { createLoopbackPair, type LoopbackPair } from '../src/loopback.js';
import { createMeshPeer, type MeshPeer } from '../src/peer.js';
import type { TxOp, WriteOutcome } from '../src/collection.js';
import type { MeshTransport } from '../src/transport.js';
import type { MeshMessage, OpEnvelope } from '../src/wire.js';

interface Doc {
  id: string;
  p?: string;
  name?: string;
  n?: number;
  [k: string]: unknown;
}

const ALL = { read: true, update: true, create: true, delete: true };
const everything = (grantee: string) => ({
  grantee,
  entityRtype: 'doc',
  entityId: '*',
  includeDescendants: false,
  pathPrefix: '',
  rights: ALL,
});
const subAll = {
  entityRtype: 'doc',
  entityId: '*',
  includeDescendants: false,
  pathPrefix: '',
};
const parent = (d: Doc) => (d.p ? { rtype: 'doc', id: d.p } : null);

/** The deciding peer's rule: 'bad' is refused, names are trimmed. */
const rule = (doc: unknown): Doc => {
  const d = doc as Doc;
  if (d.name === 'bad') throw new Error('bad name');
  return typeof d.name === 'string' ? { ...d, name: d.name.trim() } : d;
};

/** Records what arrives at the wrapped side; `drop` hides a message. */
function recording(
  t: MeshTransport,
  log: MeshMessage[],
  drop?: (m: MeshMessage) => boolean
): MeshTransport {
  return {
    start: (h) =>
      t.start({
        ...h,
        message: (peer, msg) => {
          log.push(msg);
          if (!drop?.(msg)) h.message(peer, msg);
        },
      }),
    stop: () => t.stop(),
  };
}

const kinds = (log: MeshMessage[]) =>
  log.filter((m) => m.t === 'op' || m.t === 'tx').map((m) => m.t);

/** Server S with two tabs. S decides; every peer reads everything. */
async function star(opts: { aWithoutTx?: boolean; hook?: boolean } = {}) {
  const pairs: LoopbackPair[] = [];
  const link = (x: string, y: string) => {
    const lb = createLoopbackPair(x, y);
    pairs.push(lb);
    return lb;
  };
  const sa = link('S', 'S#a');
  const sb = link('S', 'S#b');
  const atS: MeshMessage[] = [];
  const atA: MeshMessage[] = [];
  const atB: MeshMessage[] = [];
  // An older tab neither announces tx nor hears that its server takes it.
  const noCaps = opts.aWithoutTx
    ? (m: MeshMessage) => m.t === 'caps'
    : undefined;
  const hookSaw: { ops: TxOp[]; held: boolean[] }[] = [];
  const s: MeshPeer = createMeshPeer({
    identity: { peerId: 'S' },
    transports: [recording(sa.a, atS, noCaps), recording(sb.a, atS)],
    ackTimeoutMs: 500,
  });
  const a = createMeshPeer({
    identity: { peerId: 'S#a' },
    transports: [recording(sa.b, atA, noCaps)],
    ackTimeoutMs: 500,
  });
  const b = createMeshPeer({
    identity: { peerId: 'S#b' },
    transports: [recording(sb.b, atB)],
    ackTimeoutMs: 500,
  });
  const sDocs = s.collection<Doc>('doc', {
    parent,
    validate: rule,
    beforeTx: opts.hook
      ? (ops) =>
          hookSaw.push({
            ops: [...ops],
            held: ops.map((o) => sDocs.get(o.id) !== undefined),
          })
      : undefined,
  });
  const aDocs = a.collection<Doc>('doc', { parent });
  const bDocs = b.collection<Doc>('doc', { parent });
  s.grants.grant(everything('S'));
  const flush = async () => {
    for (let i = 0; i < 8; i++) for (const p of pairs) await p.flush();
  };
  await flush();
  void a.subscribe(subAll);
  void b.subscribe(subAll);
  await flush();
  atS.length = 0;
  atB.length = 0;
  return { s, a, b, sDocs, aDocs, bDocs, atS, atA, atB, hookSaw, flush, pairs };
}

async function settle(
  handles: { ack: Promise<WriteOutcome> }[],
  flush: () => Promise<void>
): Promise<WriteOutcome[]> {
  const all = Promise.all(handles.map((h) => h.ack));
  await flush();
  return all;
}

describe('tx: a batch travels as one message', () => {
  it('reaches the server as ONE tx and is relayed to the other tab as one', async () => {
    const t = await star();
    const out = await settle(
      t.a.batch(() => [
        t.aDocs.create({ id: 'r', name: 'root' }),
        t.aDocs.create({ id: 'c1', p: 'r', name: 'one' }),
        t.aDocs.create({ id: 'c2', p: 'r', name: 'two' }),
      ]),
      t.flush
    );
    expect(out.map((o) => o.status)).toEqual(['acked', 'acked', 'acked']);
    expect(kinds(t.atS)).toEqual(['tx']);
    expect(kinds(t.atB)).toEqual(['tx']);
    expect(t.bDocs.children('r').map((d) => d.id)).toEqual(['c1', 'c2']);
  });

  it('a write outside a batch still travels alone', async () => {
    const t = await star();
    await settle([t.aDocs.create({ id: 'x', name: 'x' })], t.flush);
    expect(kinds(t.atS)).toEqual(['op']);
  });

  it('observers on a receiver see the whole set at once, never half of it', async () => {
    const t = await star();
    const seen: number[] = [];
    t.bDocs.observe('**', () => seen.push(t.bDocs.all().length));
    await settle(
      t.a.batch(() => [
        t.aDocs.create({ id: 'r', name: 'root' }),
        t.aDocs.create({ id: 'c1', p: 'r', name: 'one' }),
        t.aDocs.create({ id: 'c2', p: 'r', name: 'two' }),
      ]),
      t.flush
    );
    expect(seen).toEqual([3, 3, 3]);
  });

  it('one refused op refuses the whole set, everywhere', async () => {
    const t = await star();
    await settle([t.aDocs.create({ id: 'keep', name: 'kept' })], t.flush);
    t.atB.length = 0;
    const sSaw: string[] = [];
    t.sDocs.observe('**', (c) => sSaw.push(`${c.op}:${c.id}`));
    const out = await settle(
      t.a.batch(() => [
        t.aDocs.create({ id: 'n1', name: 'fine' }),
        t.aDocs.update('keep', { name: 'changed' }),
        t.aDocs.create({ id: 'n2', name: 'bad' }),
      ]),
      t.flush
    );
    expect(out.map((o) => o.status)).toEqual([
      'rejected',
      'rejected',
      'rejected',
    ]);
    expect(
      out.every((o) => o.status === 'rejected' && o.reason === 'bad name')
    ).toBe(true);
    expect(sSaw).toEqual([]);
    for (const docs of [t.sDocs, t.aDocs, t.bDocs]) {
      expect(docs.get('n1')).toBeUndefined();
      expect(docs.get('n2')).toBeUndefined();
      expect(docs.get('keep')?.name).toBe('kept');
    }
    // Nothing reached the other tab, and the writer's action never landed.
    expect(kinds(t.atB)).toEqual([]);
    expect(t.a.canUndo()).toBe(true); // only the earlier create
    t.a.undo();
    await t.flush();
    expect(t.sDocs.get('keep')).toBeUndefined();
  });

  it('checks each op against what the ops before it leave behind', async () => {
    const t = await star();
    const out = await settle(
      t.a.batch(() => [
        t.aDocs.create({ id: 'd', name: 'first' }),
        // A field edit of the doc the set just created: checked on the
        // composed document, so the rule still sees — and refuses — it.
        t.aDocs.set('d', 'name', 'bad'),
      ]),
      t.flush
    );
    expect(out.map((o) => o.status)).toEqual(['rejected', 'rejected']);
    expect(t.sDocs.get('d')).toBeUndefined();

    const ok = await settle(
      t.a.batch(() => [
        t.aDocs.create({ id: 'e', name: 'first' }),
        t.aDocs.update('e', { n: 2 }),
        t.aDocs.set('e', 'name', '  second  '),
      ]),
      t.flush
    );
    // (A correction is the deciding peer's own, newer write; one in the
    // middle of a set would win over the ops after it on the same document,
    // as it does when the ops come one by one.)
    expect(ok.map((o) => o.status)).toEqual(['acked', 'acked', 'corrected']);
    for (const docs of [t.sDocs, t.aDocs, t.bDocs])
      expect(docs.get('e')).toEqual({ id: 'e', name: 'second', n: 2 });
  });

  it('applies in order: a subtree delete removes children before the root', async () => {
    const t = await star();
    await settle(
      t.a.batch(() => [
        t.aDocs.create({ id: 'r', name: 'root' }),
        t.aDocs.create({ id: 'c', p: 'r', name: 'child' }),
        t.aDocs.create({ id: 'g', p: 'c', name: 'grandchild' }),
      ]),
      t.flush
    );
    const order: string[] = [];
    t.sDocs.onCommitted((c) => order.push(`${c.op}:${c.id}`));
    t.atS.length = 0;
    const out = await settle(t.a.removeTree('r'), t.flush);
    expect(out.every((o) => o.status === 'acked')).toBe(true);
    expect(kinds(t.atS)).toEqual(['tx']);
    expect(order).toEqual(['remove:g', 'remove:c', 'remove:r']);
    expect(t.bDocs.all()).toEqual([]);
  });

  it('undo of a batch is one action and travels back as one tx', async () => {
    const t = await star();
    await settle(
      t.a.batch(() => [
        t.aDocs.create({ id: 'r', name: 'root' }),
        t.aDocs.create({ id: 'c', p: 'r', name: 'child' }),
      ]),
      t.flush
    );
    await settle(t.a.removeTree('r'), t.flush);
    t.atS.length = 0;
    t.atB.length = 0;
    expect(t.a.undo()).toBe(true);
    await t.flush();
    expect(kinds(t.atS)).toEqual(['tx']);
    expect(kinds(t.atB)).toEqual(['tx']);
    for (const docs of [t.sDocs, t.bDocs])
      expect(docs.children('r').map((d) => d.id)).toEqual(['c']);
    // The next undo takes the whole create back too.
    expect(t.a.undo()).toBe(true);
    await t.flush();
    expect(t.sDocs.all()).toEqual([]);
  });

  it('a peer that never announced tx gets single ops', async () => {
    const t = await star({ aWithoutTx: true });
    // S hears from `a` only in single ops; `b` (which has tx) still gets the
    // relay as one tx.
    const out = await settle(
      t.a.batch(() => [
        t.aDocs.create({ id: 'r', name: 'root' }),
        t.aDocs.create({ id: 'c', p: 'r', name: 'child' }),
      ]),
      t.flush
    );
    expect(out.map((o) => o.status)).toEqual(['acked', 'acked']);
    expect(kinds(t.atS)).toEqual(['op', 'op']);
    expect(t.bDocs.children('r').map((d) => d.id)).toEqual(['c']);
    // And S sends `a` single ops, `b` one tx.
    t.atA.length = 0;
    t.atB.length = 0;
    t.s.batch(() => {
      t.sDocs.create({ id: 'x', name: 'x' });
      t.sDocs.create({ id: 'y', name: 'y' });
    });
    await t.flush();
    expect(kinds(t.atA)).toEqual(['op', 'op']);
    expect(kinds(t.atB)).toEqual(['tx']);
    expect(t.aDocs.get('y')).toBeTruthy();
  });

  it('a late subscriber gets everything an accepted tx wrote', async () => {
    const t = await star();
    await settle(
      t.a.batch(() => [
        t.aDocs.create({ id: 'r', name: 'root' }),
        t.aDocs.create({ id: 'c', p: 'r', name: 'child' }),
      ]),
      t.flush
    );
    const lb = createLoopbackPair('S', 'S#late');
    t.pairs.push(lb);
    t.s.addTransport(lb.a);
    const late = createMeshPeer({
      identity: { peerId: 'S#late' },
      transports: [lb.b],
    });
    const lateDocs = late.collection<Doc>('doc', { parent });
    await t.flush();
    void late.subscribe(subAll);
    await t.flush();
    expect(lateDocs.children('r').map((d) => d.id)).toEqual(['c']);
  });
});

describe('tx: checks see the earlier ops of the set (ValidateContext.tx)', () => {
  /** S refuses a child whose parent it doesn't hold, the way a server check
   *  looks up another document; within a tx it asks the set first. */
  async function guarded() {
    const lb = createLoopbackPair('S', 'S#a');
    const s = createMeshPeer({
      identity: { peerId: 'S' },
      transports: [lb.a],
      ackTimeoutMs: 500,
    });
    const a = createMeshPeer({
      identity: { peerId: 'S#a' },
      transports: [lb.b],
      ackTimeoutMs: 500,
    });
    const seen: ({ doc: unknown } | undefined)[] = [];
    const sDocs: { get(id: string): Doc | undefined } = s.collection<Doc>(
      'doc',
      {
        parent,
        validate: (doc, ctx) => {
          const d = doc as Doc;
          if (!d.p) return d;
          const staged = ctx.tx?.get('doc', d.p);
          seen.push(staged);
          const parentThere = staged
            ? staged.doc !== undefined
            : !!sDocs.get(d.p);
          if (!parentThere) throw new Error(`parent ${d.p} not found`);
          return d;
        },
      }
    );
    const aDocs = a.collection<Doc>('doc', { parent });
    s.grants.grant(everything('S'));
    const flush = async () => {
      for (let i = 0; i < 8; i++) await lb.flush();
    };
    await flush();
    void a.subscribe(subAll);
    await flush();
    return { s, a, sDocs, aDocs, seen, flush };
  }

  it('a child whose parent an earlier op creates is accepted', async () => {
    const t = await guarded();
    const out = await settle(
      t.a.batch(() => [
        t.aDocs.create({ id: 'r', name: 'root' }),
        t.aDocs.create({ id: 'c', p: 'r', name: 'child' }),
      ]),
      t.flush
    );
    expect(out.map((o) => o.status)).toEqual(['acked', 'acked']);
    expect(t.seen[0]).toEqual({ doc: { id: 'r', name: 'root' } });
    expect(t.sDocs.get('c')).toBeDefined();
  });

  it('a child whose parent an earlier op removes is refused, with the set', async () => {
    const t = await guarded();
    await settle([t.aDocs.create({ id: 'r', name: 'root' })], t.flush);
    const out = await settle(
      t.a.batch(() => [
        t.aDocs.remove('r'),
        t.aDocs.create({ id: 'c', p: 'r', name: 'child' }),
      ]),
      t.flush
    );
    expect(out.every((o) => o.status === 'rejected')).toBe(true);
    expect(t.seen[0]).toEqual({ doc: undefined });
    expect(t.sDocs.get('r')).toBeDefined();
  });

  it('outside a tx, or for a document the set leaves alone, there is no view', async () => {
    const t = await guarded();
    await settle([t.aDocs.create({ id: 'r', name: 'root' })], t.flush);
    await settle([t.aDocs.create({ id: 'c', p: 'r', name: 'child' })], t.flush);
    await settle(
      t.a.batch(() => [
        t.aDocs.create({ id: 'x', name: 'other' }),
        t.aDocs.create({ id: 'd', p: 'r', name: 'second' }),
      ]),
      t.flush
    );
    expect(t.seen).toEqual([undefined, undefined]);
  });
});

describe('tx: beforeTx hooks see the whole set first', () => {
  it('on an incoming tx, before any op is applied', async () => {
    const t = await star({ hook: true });
    await settle(
      t.a.batch(() => [
        t.aDocs.create({ id: 'r', name: 'root' }),
        t.aDocs.create({ id: 'c', p: 'r', name: 'child' }),
      ]),
      t.flush
    );
    expect(t.hookSaw).toHaveLength(1);
    expect(t.hookSaw[0].ops.map((o) => `${o.op}:${o.id}:${o.origin}`)).toEqual([
      'upsert:r:S#a',
      'upsert:c:S#a',
    ]);
    expect(t.hookSaw[0].held).toEqual([false, false]);
  });

  it('a hook that throws refuses the whole set', async () => {
    const s2 = createMeshPeer({ identity: { peerId: 'solo' } });
    const docs = s2.collection<Doc>('doc', {
      parent,
      beforeTx: (ops) => {
        if (ops.some((o) => o.op === 'remove' && o.id === 'r'))
          throw new Error('not that one');
      },
    });
    docs.create({ id: 'r', name: 'root' });
    docs.create({ id: 'c', p: 'r', name: 'child' });
    const out = await Promise.all(s2.removeTree('r').map((h) => h.ack));
    expect(out).toEqual([
      { status: 'rejected', reason: 'not that one' },
      { status: 'rejected', reason: 'not that one' },
    ]);
    expect(docs.get('c')).toBeTruthy();
    expect(docs.get('r')).toBeTruthy();
  });

  it('a local removeTree shows its whole set once, before removing anything', async () => {
    const saw: { ops: string[]; held: boolean[] }[] = [];
    const p = createMeshPeer({ identity: { peerId: 'solo' } });
    const docs = p.collection<Doc>('doc', {
      parent,
      beforeTx: (ops) =>
        saw.push({
          ops: ops.map((o) => `${o.op}:${o.id}`),
          held: ops.map((o) => docs.get(o.id) !== undefined),
        }),
    });
    docs.create({ id: 'r', name: 'root' });
    docs.create({ id: 'c', p: 'r', name: 'child' });
    saw.length = 0;
    p.removeTree('r');
    expect(saw).toEqual([
      { ops: ['remove:c', 'remove:r'], held: [true, true] },
    ]);
  });

  it('a hook that throws on an incoming tx nacks every op', async () => {
    const pairs: LoopbackPair[] = [];
    const lb = createLoopbackPair('S', 'S#a');
    pairs.push(lb);
    const s = createMeshPeer({ identity: { peerId: 'S' }, transports: [lb.a] });
    const a = createMeshPeer({
      identity: { peerId: 'S#a' },
      transports: [lb.b],
      ackTimeoutMs: 500,
    });
    const sDocs = s.collection<Doc>('doc', {
      parent,
      beforeTx: (ops) => {
        if (ops.length > 1) throw new Error('one at a time');
      },
    });
    const aDocs = a.collection<Doc>('doc', { parent });
    s.grants.grant(everything('S'));
    const flush = async () => {
      for (let i = 0; i < 8; i++) for (const p of pairs) await p.flush();
    };
    await flush();
    const out = await settle(
      a.batch(() => [
        aDocs.create({ id: 'x', name: 'x' }),
        aDocs.create({ id: 'y', name: 'y' }),
      ]),
      flush
    );
    expect(out.map((o) => o.status)).toEqual(['rejected', 'rejected']);
    expect(sDocs.all()).toEqual([]);
    expect(aDocs.all()).toEqual([]);
  });
});

describe('tx: three hops (a space shared one way)', () => {
  /** S1 holds the documents and grants S2 everything under `space`; S2's tab
   *  writes through S2, which passes the set on to S1. */
  async function shared() {
    const pairs: LoopbackPair[] = [];
    const link = (x: string, y: string) => {
      const lb = createLoopbackPair(x, y);
      pairs.push(lb);
      return lb;
    };
    const s1s2 = link('S1', 'S2');
    const s2t = link('S2', 'S2#t');
    const atS1: MeshMessage[] = [];
    const s1 = createMeshPeer({
      identity: { peerId: 'S1' },
      transports: [recording(s1s2.a, atS1)],
      ackTimeoutMs: 500,
    });
    const s2 = createMeshPeer({
      identity: { peerId: 'S2' },
      transports: [s1s2.b, s2t.a],
      ackTimeoutMs: 500,
    });
    const t = createMeshPeer({
      identity: { peerId: 'S2#t' },
      transports: [s2t.b],
      ackTimeoutMs: 500,
    });
    const s1Docs = s1.collection<Doc>('doc', { parent, validate: rule });
    const s2Docs = s2.collection<Doc>('doc', { parent });
    const tDocs = t.collection<Doc>('doc', { parent });
    s1Docs.create({ id: 'space', name: 'space' });
    s1Docs.create({ id: 'old', p: 'space', name: 'old' });
    s1.grants.grant({
      grantee: 'S2',
      entityRtype: '*',
      entityId: 'space',
      includeDescendants: true,
      pathPrefix: '',
      rights: ALL,
    });
    s2.grants.grant(everything('S2'));
    const flush = async () => {
      for (let i = 0; i < 10; i++) for (const p of pairs) await p.flush();
    };
    await flush();
    void s2.subscribe({
      entityRtype: '*',
      entityId: 'space',
      includeDescendants: true,
      pathPrefix: '',
    });
    await flush();
    void t.subscribe(subAll);
    await flush();
    atS1.length = 0;
    return { s1, s2, t, s1Docs, s2Docs, tDocs, atS1, flush };
  }

  it('the forwarder passes the set on as one tx; every op is acked', async () => {
    const x = await shared();
    const out = await settle(
      x.t.batch(() => [
        x.tDocs.create({ id: 'n1', p: 'space', name: 'one' }),
        x.tDocs.create({ id: 'n2', p: 'n1', name: 'two' }),
        x.tDocs.remove('old'),
      ]),
      x.flush
    );
    expect(out.map((o) => o.status)).toEqual(['acked', 'acked', 'acked']);
    expect(kinds(x.atS1)).toEqual(['tx']);
    expect(x.s1Docs.get('n2')?.p).toBe('n1');
    expect(x.s1Docs.get('old')).toBeUndefined();
  });

  it('the deciding peer refuses the whole set; forwarder and tab converge', async () => {
    const x = await shared();
    const out = await settle(
      x.t.batch(() => [
        x.tDocs.create({ id: 'n1', p: 'space', name: 'one' }),
        x.tDocs.remove('old'),
        x.tDocs.create({ id: 'n2', p: 'space', name: 'bad' }),
      ]),
      x.flush
    );
    expect(out.map((o) => o.status)).toEqual([
      'rejected',
      'rejected',
      'rejected',
    ]);
    for (const docs of [x.s1Docs, x.s2Docs, x.tDocs]) {
      expect(docs.get('n1')).toBeUndefined();
      expect(docs.get('n2')).toBeUndefined();
      expect(docs.get('old')?.name).toBe('old');
    }
  });

  it('a refused op before a create: that create is taken back too', async () => {
    const x = await shared();
    const out = await settle(
      x.t.batch(() => [
        x.tDocs.create({ id: 'n2', p: 'space', name: 'bad' }),
        x.tDocs.create({ id: 'n1', p: 'space', name: 'one' }),
      ]),
      x.flush
    );
    expect(out.map((o) => o.status)).toEqual(['rejected', 'rejected']);
    for (const docs of [x.s1Docs, x.s2Docs, x.tDocs]) {
      expect(docs.get('n1')).toBeUndefined();
      expect(docs.get('n2')).toBeUndefined();
    }
  });
});
