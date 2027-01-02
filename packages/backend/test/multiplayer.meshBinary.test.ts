/**
 * Binary frames (mesh blob bytes) over the real server-to-server WebRTC link
 * (werift on loopback), next to the JSON envelopes on the same `doc` channel,
 * and a mesh blob fetched across it.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createMeshPeer, field, model, type MeshPeer } from '@fennsorenn/mesh';
import { ServerMesh, type MeshSignaling } from '../src/multiplayer/mesh.js';
import { ServerMeshTransport } from '../src/mesh/serverMeshTransport.js';
import { typedCollection } from '@vspark/shared/models';

function pair(): { a: ServerMesh; b: ServerMesh } {
  const handlers = new Map<string, (from: string, data: never) => void>();
  const sig = (self: string, other: string): MeshSignaling => ({
    send: (_to, data) =>
      setTimeout(() => handlers.get(other)?.(self, data as never), 0),
    onSignal: (cb) => handlers.set(self, cb),
  });
  const a = new ServerMesh(sig('A', 'B'));
  const b = new ServerMesh(sig('B', 'A'));
  b.on('incomingOffer', (from: string) => void b.acceptOffer(from));
  return { a, b };
}

async function waitFor(cond: () => boolean, ms = 15_000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
}

@model('doc', { parents: ['home'] })
class DocModel {
  @field('string') id!: string;
}

const open: ServerMesh[] = [];
const peers: MeshPeer[] = [];
afterEach(() => {
  for (const p of peers.splice(0)) p.close();
  for (const m of open.splice(0)) m.close();
});

describe('ServerMesh binary frames', () => {
  it('carries binary frames beside JSON envelopes, in order', async () => {
    const { a, b } = pair();
    open.push(a, b);
    const frames: Uint8Array[] = [];
    const envs: unknown[] = [];
    b.on('binaryFrame', ({ frame }: { frame: Uint8Array }) =>
      frames.push(frame)
    );
    b.on('envelope', ({ env }: { env: unknown }) => envs.push(env));
    await a.connect('B');
    await waitFor(() => a.isConnected('B') && b.isConnected('A'));

    const big = new Uint8Array(40_000).map((_, i) => (i + 1) & 0xff);
    big[0] = 0; // a frame's first byte is its header length's high byte
    for (let i = 0; i < 40; i++) {
      const f = big.slice();
      f[1] = i;
      expect(a.sendBinary('B', f)).toBe(true);
    }
    a.sendEnvelope('B', { rtype: 'x', op: 'event', key: '', data: 1 });
    await waitFor(() => frames.length === 40 && envs.length === 1);
    expect(frames.map((f) => f[1])).toEqual([...Array(40).keys()]);
    expect(frames[5].length).toBe(40_000);
  }, 30_000);

  it('moves a mesh blob between two servers', async () => {
    const { a, b } = pair();
    open.push(a, b);
    const pa = createMeshPeer({
      identity: { peerId: 'A' },
      models: [DocModel],
      transports: [new ServerMeshTransport(a)],
    });
    const pb = createMeshPeer({
      identity: { peerId: 'B' },
      models: [DocModel],
      transports: [new ServerMeshTransport(b)],
    });
    peers.push(pa, pb);
    // A grants B read on every doc, in its home.
    const aDocs = typedCollection<{ id: string; [k: string]: unknown }>(
      pa,
      'doc'
    );
    const bDocs = typedCollection<{ id: string; [k: string]: unknown }>(
      pb,
      'doc'
    );
    pa.grants.grant({
      grantee: 'B',
      root: { rtype: 'home', id: 'A' },
      types: ['doc'],
      rights: { read: true },
    });
    await a.connect('B');
    await waitFor(() => a.isConnected('B') && b.isConnected('A'));
    await pb.subscribe({ types: ['doc'] });
    const bytes = new Uint8Array(300_000).map((_, i) => (i * 13) & 0xff);
    const ref = await pa.blobs.put(bytes, 'audio/wav');
    aDocs.create({ id: 'd1', audio: ref });
    await waitFor(() => bDocs.get('d1') !== undefined);
    const got = await pb.blobs.fetch(ref);
    expect(got.bytes).toEqual(bytes);
  }, 30_000);
});
