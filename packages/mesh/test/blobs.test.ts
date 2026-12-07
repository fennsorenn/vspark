/**
 * Blobs (W5 core): content-addressed bytes on the mesh links, access derived
 * at egress, pull-through across servers, verified by hash.
 */
import { describe, expect, it } from 'vitest';
import {
  BLOB_CHUNK_BYTES,
  MemoryBlobStore,
  UNRETAINED_ACCESS_MS,
  collectBlobRefs,
  decodeFrame,
  encodeFrame,
  isBlobRef,
  sha256Hex,
  type BlobRef,
  type BlobStore,
} from '../src/blobs.js';
import { createLoopbackPair } from '../src/loopback.js';
import { createMeshPeer, type MeshPeer } from '../src/peer.js';
import type { Collection } from '../src/collection.js';

interface Doc {
  id: string;
  audio?: BlobRef;
  [k: string]: unknown;
}

const bytesOf = (n: number, seed = 1): Uint8Array => {
  const b = new Uint8Array(n);
  for (let i = 0; i < n; i++) b[i] = (i * 31 + seed) & 0xff;
  return b;
};

/** Await `p` while pumping the loopback links (delivery is macrotask-based and
 *  hashing is async). */
async function settle<T>(
  p: Promise<T>,
  flush: () => Promise<void>
): Promise<T> {
  let done = false;
  const out = p.finally(() => (done = true));
  out.catch(() => {});
  for (let i = 0; i < 200 && !done; i++) {
    await flush();
    await new Promise((r) => setTimeout(r, 1));
  }
  return out;
}

const ALL = { entityId: '*', includeDescendants: false, pathPrefix: '' };

/** Server S with tabs S#t1, S#t2; `cue` on control, `doc` committed. */
function star(opts: { now?: () => number; store?: BlobStore } = {}) {
  const s = createMeshPeer({
    identity: { peerId: 'S' },
    transports: [],
    now: opts.now,
    blobStore: opts.store,
  });
  const sCue = s.collection<Doc>('cue', { channels: ['control'] });
  const sDoc = s.collection<Doc>('doc');
  const gids: Record<string, string> = {};
  for (const rtype of ['cue', 'doc'])
    gids[rtype] = s.grants.grant({
      grantee: 'S',
      entityRtype: rtype,
      ...ALL,
      rights: { read: true },
    });
  const flushes: (() => Promise<void>)[] = [];
  const tabs: Record<string, MeshPeer> = {};
  const cols: Record<string, { cue: Collection<Doc>; doc: Collection<Doc> }> =
    {};
  for (const name of ['t1', 't2']) {
    const id = `S#${name}`;
    const lb = createLoopbackPair('S', id);
    s.addTransport(lb.a);
    const peer = createMeshPeer({
      identity: { peerId: id },
      transports: [lb.b],
    });
    cols[name] = {
      cue: peer.collection<Doc>('cue', {
        channels: ['control'],
        authority: 'S',
      }),
      doc: peer.collection<Doc>('doc', { authority: 'S' }),
    };
    tabs[name] = peer;
    flushes.push(lb.flush);
  }
  const flush = async () => {
    for (let i = 0; i < 3; i++) for (const f of flushes) await f();
  };
  const subscribe = async (name: string, rtype: string) => {
    const p = tabs[name].subscribe({ entityRtype: rtype, ...ALL });
    await settle(p, flush);
  };
  return { s, sCue, sDoc, gids, tabs, cols, flush, subscribe };
}

describe('blob refs and frames', () => {
  it('finds references anywhere in a value', () => {
    const ref = { $blob: 'a'.repeat(64), mime: 'audio/wav', size: 3 };
    expect(isBlobRef(ref)).toBe(true);
    expect(isBlobRef({ $blob: 'nothex', mime: 'x', size: 1 })).toBe(false);
    const found = collectBlobRefs({ a: [{ b: ref }], c: 1 });
    expect([...found.keys()]).toEqual(['a'.repeat(64)]);
  });

  it('round-trips a frame', () => {
    const f = encodeFrame(
      { t: 'blob_chunk', rid: 'r' },
      new Uint8Array([1, 2, 3])
    );
    const d = decodeFrame(f)!;
    expect(d.header).toEqual({ t: 'blob_chunk', rid: 'r' });
    expect([...d.payload]).toEqual([1, 2, 3]);
    expect(decodeFrame(new Uint8Array([0, 0, 0, 99]))).toBeNull();
  });
});

describe('MemoryBlobStore', () => {
  it('expires entries and evicts the least recently used past its cap', () => {
    let now = 0;
    const st = new MemoryBlobStore(10, () => now);
    st.put('a', { bytes: bytesOf(4), mime: 'x' }, 1000);
    st.put('b', { bytes: bytesOf(4), mime: 'x' }, 1000);
    st.get('a'); // a is now the most recent
    st.put('c', { bytes: bytesOf(4), mime: 'x' }, 1000);
    expect(st.get('b')).toBeUndefined();
    expect(st.get('a')).toBeDefined();
    now = 2000;
    expect(st.get('a')).toBeUndefined();
    expect(st.size()).toBe(0);
  });
});

describe('blobs over the mesh', () => {
  it('a tab fetches a multi-chunk blob it was sent a reference to', async () => {
    const { s, sCue, tabs, flush, subscribe } = star();
    await subscribe('t1', 'cue');
    const bytes = bytesOf(BLOB_CHUNK_BYTES * 3 + 17);
    const ref = await s.blobs.put(bytes, 'audio/wav');
    expect(ref).toEqual({
      $blob: await sha256Hex(bytes),
      mime: 'audio/wav',
      size: bytes.length,
    });
    sCue.set('p1', '', { id: 'p1', audio: ref }, { channel: 'control' });
    await flush();
    const got = await settle(tabs.t1.blobs.fetch(ref), flush);
    expect(got.mime).toBe('audio/wav');
    expect(got.bytes).toEqual(bytes);
    // Cached on the tab now.
    expect(tabs.t1.blobs.get(ref.$blob)?.bytes).toEqual(bytes);
  });

  it('an empty blob travels as one empty chunk', async () => {
    const { s, sCue, tabs, flush, subscribe } = star();
    await subscribe('t1', 'cue');
    const ref = await s.blobs.put(new Uint8Array(0), 'audio/wav');
    sCue.set('p1', '', { id: 'p1', audio: ref }, { channel: 'control' });
    await flush();
    const got = await settle(tabs.t1.blobs.fetch(ref), flush);
    expect(got.bytes.length).toBe(0);
  });

  it('a peer that was never sent the reference is refused', async () => {
    const { s, sCue, tabs, flush, subscribe } = star();
    await subscribe('t1', 'cue');
    const ref = await s.blobs.put(bytesOf(100), 'audio/wav');
    sCue.set('p1', '', { id: 'p1', audio: ref }, { channel: 'control' });
    await flush();
    // t2 never subscribed, so S never sent it the cue.
    await expect(settle(tabs.t2.blobs.fetch(ref), flush)).rejects.toMatchObject(
      {
        reason: 'denied',
      }
    );
  });

  it('access from an unretained message lapses', async () => {
    let now = 1_000_000;
    const { s, sCue, tabs, flush, subscribe } = star({ now: () => now });
    await subscribe('t1', 'cue');
    const ref = await s.blobs.put(bytesOf(100), 'audio/wav', {
      ttlMs: UNRETAINED_ACCESS_MS * 10,
    });
    sCue.set('p1', '', { id: 'p1', audio: ref }, { channel: 'control' });
    await flush();
    now += UNRETAINED_ACCESS_MS + 1;
    await expect(settle(tabs.t1.blobs.fetch(ref), flush)).rejects.toMatchObject(
      {
        reason: 'denied',
      }
    );
  });

  it('access from a retained document follows the read grant', async () => {
    const { s, sDoc, gids, tabs, flush, subscribe } = star();
    await subscribe('t1', 'doc');
    const ref = await s.blobs.put(bytesOf(100), 'audio/wav');
    sDoc.set('d1', '', { id: 'd1', audio: ref });
    await flush();
    s.grants.revoke(gids.doc);
    await flush();
    await expect(settle(tabs.t1.blobs.fetch(ref), flush)).rejects.toMatchObject(
      {
        reason: 'denied',
      }
    );
  });

  it('a source with bytes that fail the hash check is rejected', async () => {
    const bytes = bytesOf(100);
    const hash = await sha256Hex(bytes);
    const liar: BlobStore = {
      get: (h) =>
        h === hash ? { bytes: bytesOf(100, 7), mime: 'audio/wav' } : undefined,
      put: () => {},
    };
    const { sCue, tabs, flush, subscribe } = star({ store: liar });
    await subscribe('t1', 'cue');
    const ref: BlobRef = { $blob: hash, mime: 'audio/wav', size: 100 };
    sCue.set('p1', '', { id: 'p1', audio: ref }, { channel: 'control' });
    await flush();
    await expect(settle(tabs.t1.blobs.fetch(ref), flush)).rejects.toMatchObject(
      {
        reason: 'corrupt',
      }
    );
  });

  it('a tab of another server gets it through its own server (pull-through)', async () => {
    // A ── B ── B#t
    const a = createMeshPeer({ identity: { peerId: 'A' }, transports: [] });
    const b = createMeshPeer({ identity: { peerId: 'B' }, transports: [] });
    const ab = createLoopbackPair('A', 'B');
    a.addTransport(ab.a);
    b.addTransport(ab.b);
    const bt = createLoopbackPair('B', 'B#t');
    b.addTransport(bt.a);
    const t = createMeshPeer({
      identity: { peerId: 'B#t' },
      transports: [bt.b],
    });
    const aCue = a.collection<Doc>('cue', { channels: ['control'] });
    b.collection<Doc>('cue', { channels: ['control'] });
    const tCue = t.collection<Doc>('cue', { channels: ['control'] });
    a.grants.grant({
      grantee: 'B',
      entityRtype: 'cue',
      ...ALL,
      rights: { read: true },
    });
    b.grants.grant({
      grantee: 'B',
      entityRtype: 'cue',
      ...ALL,
      rights: { read: true },
    });
    const flush = async () => {
      for (let i = 0; i < 3; i++) {
        await ab.flush();
        await bt.flush();
      }
    };
    await settle(b.subscribe({ entityRtype: 'cue', ...ALL }), flush);
    await settle(t.subscribe({ entityRtype: 'cue', ...ALL }), flush);

    const seen: Doc[] = [];
    tCue.observe('**', (c) => c.doc && seen.push(c.doc));
    const bytes = bytesOf(BLOB_CHUNK_BYTES + 5);
    const ref = await a.blobs.put(bytes, 'audio/wav');
    aCue.set('p1', '', { id: 'p1', audio: ref }, { channel: 'control' });
    await flush();
    expect(seen.at(-1)?.audio).toEqual(ref);

    const got = await settle(t.blobs.fetch(ref), flush);
    expect(got.bytes).toEqual(bytes);
    // B cached it on the way.
    expect(b.blobs.get(ref.$blob)?.bytes).toEqual(bytes);
  });
});
