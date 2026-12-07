/**
 * A sound cue for collaborators: the author's scene-scoped copy (`sceneId`,
 * parented to the shared scene) reaches the mounting server through the
 * scene's collab grant, the mounting server relays it to its tab, and the tab
 * fetches the audio blob through its server (pull-through from the author).
 */
import { describe, expect, it } from 'vitest';
import { createLoopbackPair, createMeshPeer } from '@vspark/mesh';
import { MODELS } from '@vspark/shared/models';

const RUCD = { read: true, update: true, create: true, delete: true };

async function settle<T>(
  p: Promise<T>,
  flush: () => Promise<void>
): Promise<T> {
  let done = false;
  const out = p.finally(() => (done = true));
  out.catch(() => {});
  for (let i = 0; i < 300 && !done; i++) {
    await flush();
    await new Promise((r) => setTimeout(r, 1));
  }
  return out;
}

describe('sound cues for collaborators', () => {
  it('a scene-scoped cue and its audio reach the mounting server’s tab', async () => {
    const a = createMeshPeer({
      identity: { peerId: 'A' },
      models: MODELS,
      transports: [],
    });
    const b = createMeshPeer({
      identity: { peerId: 'B' },
      models: MODELS,
      transports: [],
    });
    const ab = createLoopbackPair('A', 'B');
    const bt = createLoopbackPair('B', 'B#t');
    a.addTransport(ab.a);
    b.addTransport(ab.b);
    b.addTransport(bt.a);
    const t = createMeshPeer({
      identity: { peerId: 'B#t' },
      models: MODELS,
      transports: [bt.b],
    });
    const flush = async () => {
      for (let i = 0; i < 3; i++) {
        await ab.flush();
        await bt.flush();
      }
    };
    for (const p of [a, b, t]) {
      p.collection('scene_node');
      p.collection('sound_cue');
    }
    const aNodes = a.collection<{ id: string; [k: string]: unknown }>(
      'scene_node'
    );
    const aCues = a.collection<{ id: string; [k: string]: unknown }>(
      'sound_cue'
    );
    const tCues = t.collection<{ id: string; [k: string]: unknown }>(
      'sound_cue'
    );
    aNodes.create({ id: 'S', kind: 'scene', name: 'Shared', projectId: 'PA' });
    // Collab: the author grants the mounting peer the scene subtree (all rtypes).
    a.grants.grant({
      grantee: 'B',
      entityRtype: '*',
      entityId: 'S',
      includeDescendants: true,
      pathPrefix: '',
      rights: RUCD,
    });
    // The mounting server lets its tabs read sound cues (mesh/runtime.ts).
    b.grants.grant({
      grantee: 'B',
      entityRtype: 'sound_cue',
      entityId: '*',
      includeDescendants: false,
      pathPrefix: '',
      rights: { read: true },
    });
    await settle(
      b.subscribe({
        entityRtype: '*',
        entityId: 'S',
        includeDescendants: true,
        pathPrefix: '',
      }),
      flush
    );
    await settle(
      t.subscribe({
        entityRtype: 'sound_cue',
        entityId: '*',
        includeDescendants: false,
        pathPrefix: '',
      }),
      flush
    );

    const bSeen: string[] = [];
    b.collection<{ id: string }>('sound_cue').observe('**', (c) =>
      bSeen.push(c.id)
    );
    const seen: Record<string, unknown>[] = [];
    tCues.observe(
      '**',
      (c) => c.doc && seen.push(c.doc as Record<string, unknown>)
    );
    const bytes = new Uint8Array(50_000).map((_, i) => (i * 11) & 0xff);
    const audio = await a.blobs.put(bytes, 'audio/wav');
    // The author's own cue (project-wide) stays home…
    aCues.set(
      'PA',
      '',
      { id: 'PA', projectId: 'PA', audio, cueId: 'c1' },
      { channel: 'control' }
    );
    // …its copy for collaborators hangs off the shared scene.
    aCues.set(
      'S:sound',
      '',
      { id: 'S:sound', projectId: 'PA', sceneId: 'S', audio, cueId: 'c1' },
      { channel: 'control' }
    );
    await flush();
    await flush();
    expect(bSeen).toEqual(['S:sound']);
    expect(seen.map((d) => d.id)).toEqual(['S:sound']);

    const got = await settle(t.blobs.fetch(audio), flush);
    expect(got.bytes).toEqual(bytes);
  });
});
