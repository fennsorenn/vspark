/**
 * Sound cues for collaborators, per collab link: the author addresses a copy
 * (`sceneId`) to each peer that has it on; that peer's server passes it on to
 * its tabs (relayCollaboratorCues), which fetch the audio through their server
 * (pull-through). A peer mounting the same scene with it off gets nothing.
 */
import { describe, expect, it } from 'vitest';
import {
  createLoopbackPair,
  createMeshPeer,
  type MeshPeer,
} from '@vspark/mesh';
import { MODELS, SCENE_TREE_TYPES } from '@vspark/shared/models';
import { relayCollaboratorCues } from '../src/mesh/runtime.js';

const RUCD = { read: true, update: true, create: true, delete: true };
type Doc = { id: string; [k: string]: unknown };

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
  it('reach the tab of the peer that has it on, and no one else', async () => {
    const mk = (id: string) =>
      createMeshPeer({
        identity: { peerId: id },
        models: MODELS,
        transports: [],
      });
    const a = mk('A');
    const pairs = [
      createLoopbackPair('A', 'B'),
      createLoopbackPair('A', 'C'),
      createLoopbackPair('B', 'B#t'),
      createLoopbackPair('C', 'C#t'),
    ];
    const b = mk('B');
    const c = mk('C');
    const bt = mk('B#t');
    const ct = mk('C#t');
    a.addTransport(pairs[0].a);
    b.addTransport(pairs[0].b);
    a.addTransport(pairs[1].a);
    c.addTransport(pairs[1].b);
    b.addTransport(pairs[2].a);
    bt.addTransport(pairs[2].b);
    c.addTransport(pairs[3].a);
    ct.addTransport(pairs[3].b);
    const flush = async () => {
      for (let i = 0; i < 3; i++) for (const p of pairs) await p.flush();
    };
    const all: MeshPeer[] = [a, b, c, bt, ct];
    for (const p of all) {
      p.collection('project');
      p.collection('scene_node');
      p.collection('sound_cue');
    }
    // The projects the cues hang off, in each server's own tree.
    for (const [s, id] of [
      [a, 'PA'],
      [b, 'PB'],
      [c, 'PC'],
    ] as const)
      s.collection<Doc>('project').create({ id, home: s.id });
    a.collection<Doc>('scene_node').create({
      id: 'S',
      kind: 'scene',
      projectId: 'PA',
    });
    // Both B and C mount the scene: the author grants each the subtree.
    for (const g of ['B', 'C'])
      a.grants.grant({
        grantee: g,
        root: { rtype: 'scene_node', id: 'S' },
        types: SCENE_TREE_TYPES,
        rights: RUCD,
      });
    // Each server lets its tabs read its projects and sound cues
    // (mesh/runtime.ts) and relays copies for scenes it mounted from A. A tab
    // places a cue under its project, so it holds the projects too.
    for (const s of [b, c]) {
      s.grants.grant({
        grantee: s.id,
        root: { rtype: 'home', id: s.id },
        types: ['project', 'sound_cue'],
        rights: { read: true },
      });
      relayCollaboratorCues(s, (sceneId, author) =>
        sceneId === 'S' && author === 'A' ? `P${s.id}` : null
      );
      await settle(
        s.subscribe({
          root: { rtype: 'scene_node', id: 'S' },
          types: SCENE_TREE_TYPES,
        }),
        flush
      );
    }
    for (const t of [bt, ct])
      await settle(
        t.subscribe({ types: ['project', 'sound_cue'] }),
        flush
      );

    const seenB: Doc[] = [];
    const seenC: string[] = [];
    bt.collection<Doc>('sound_cue').observe(
      '**',
      (ch) => ch.doc && seenB.push(ch.doc)
    );
    ct.collection<Doc>('sound_cue').observe('**', (ch) => seenC.push(ch.id));
    c.collection<Doc>('sound_cue').observe('**', (ch) =>
      seenC.push(`server:${ch.id}`)
    );

    const bytes = new Uint8Array(50_000).map((_, i) => (i * 11) & 0xff);
    const audio = await a.blobs.put(bytes, 'audio/wav');
    const aCues = a.collection<Doc>('sound_cue');
    aCues.set(
      'sc:PA',
      '',
      { id: 'sc:PA', projectId: 'PA', audio, cueId: 'c1' },
      { channel: 'control' }
    );
    // On for B only: a copy addressed to B.
    const h = aCues.set(
      'S:sound',
      '',
      { id: 'S:sound', projectId: 'PA', sceneId: 'S', audio, cueId: 'c1' },
      { channel: 'control', to: 'B' }
    );
    expect((await h.ack).status).toBe('unguarded');

    for (let i = 0; i < 4; i++) await flush();

    // B's tab gets an ordinary cue of the project B mounted the scene into.
    expect(seenB.map((d) => d.id)).toEqual(['sc:PB']);
    expect(seenB[0]).toMatchObject({ projectId: 'PB', cueId: 'c1' });
    expect(seenB[0]).not.toHaveProperty('sceneId');
    expect(seenB[0].audio).toEqual(audio);
    expect(seenC).toEqual([]);
    const got = await settle(bt.blobs.fetch(audio), flush);
    expect(got.bytes).toEqual(bytes);
    // C was never sent a reference: its tab can't fetch the audio either.
    await expect(settle(ct.blobs.fetch(audio), flush)).rejects.toBeTruthy();
  });
});
