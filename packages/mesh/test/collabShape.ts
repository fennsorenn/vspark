/**
 * The collab shape for tests: author A holds `space` (with `inner` and
 * `leaf` under it) and grants server S one grant on it with every right,
 * which by the root rule leaves out deleting the space itself. S subscribes
 * to the space; its tab T reads everything S holds.
 */
import { createLoopbackPair, type LoopbackPair } from '../src/loopback.js';
import { createMeshPeer, type MeshSubscription } from '../src/peer.js';
import type { TxOp, TxVerdict, WriteOutcome } from '../src/collection.js';
import type { MeshTransport } from '../src/transport.js';
import type { MeshMessage } from '../src/wire.js';
import { home } from './grantShapes.js';

export interface Doc {
  id: string;
  p?: string;
  name?: string;
  [k: string]: unknown;
}

const ALL = { read: true, update: true, create: true, delete: true };
/** Top-level documents hang off the home named in `home` (A's by default). */
const parent = (d: Doc) =>
  d.p ? { rtype: 'doc', id: d.p } : home(String(d.home ?? 'A'));
export const space = { types: ['doc'], root: { rtype: 'doc', id: 'space' } };

export function recording(t: MeshTransport, log: MeshMessage[]): MeshTransport {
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

export const writes = (log: MeshMessage[]) =>
  log.filter((m) => m.t === 'op' || m.t === 'tx');

export async function settle(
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
export async function linked(
  opts: {
    hook?: (
      ops: readonly TxOp[],
      tx: TxVerdict,
      x: { sub: Promise<MeshSubscription> }
    ) => void;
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
  const hookCtx: { sub: Promise<MeshSubscription> } = {
    sub: new Promise(() => {}),
  };
  const hook = opts.hook;
  const sDocs = s.collection<Doc>('doc', {
    parent,
    beforeTx: hook ? (ops, tx) => hook(ops, tx, hookCtx) : undefined,
  });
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
  // delete out, and S swallows such a delete and ends its subscription
  // (`hook`).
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
  hookCtx.sub = sub;
  await flush();
  void t.subscribe({ types: ['doc'] });
  await flush();
  atA.length = 0;
  return { a, s, t, aDocs, sDocs, tDocs, atA, flush, sub, as, st };
}
