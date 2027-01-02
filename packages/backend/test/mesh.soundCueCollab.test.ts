/**
 * Sound cues for collaborators: the author puts a copy into the shared scene's
 * mailbox. Only a peer whose link has sounds on may read that (a grant of its
 * own, mesh/collab.ts); its server passes each cue on to the mailboxes of the
 * projects that mount the scene (relayCollaboratorCues), whose tabs play it and
 * fetch the audio through their server (pull-through). A peer that mounts the
 * same scene with sounds off gets nothing.
 */
import { describe, expect, it } from 'vitest';
import { createMeshPeer, type MeshPeer } from '@fennsorenn/mesh';
import { createLoopbackPair } from '@fennsorenn/mesh/integration';
import { MODELS, typedCollection } from '@vspark/shared/models';
import { soundCueId } from '@vspark/shared';
import { collabSceneGrant } from '../src/mesh/collab.js';
import { createSceneMount } from '../src/mesh/mounts.js';
import { relayCollaboratorCues } from '../src/mesh/runtime.js';
import { putDoc } from './helpers/mesh.js';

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

/** How long a mailbox keeps a cue for a late listener. */
const CUE_MS = 300;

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
    }
    // The projects the cues hang off, in each server's own tree.
    for (const [s, id] of [
      [a, 'PA'],
      [b, 'PB'],
      [c, 'PC'],
    ] as const)
      putDoc(typedCollection<Doc>(s, 'project'), { id, home: s.id });
    putDoc(typedCollection<Doc>(a, 'scene_node'), {
      id: 'S',
      kind: 'scene',
      projectId: 'PA',
    });
    // Both B and C mount the scene: the author grants each the subtree.
    for (const g of ['B', 'C'])
      a.grants.grant(collabSceneGrant(g, 'S', 'Shared'));
    // The sounds only to B.
    const hear = {
      grantee: 'B',
      root: { rtype: 'scene_node', id: 'S' },
      types: ['sound_cue'],
      rights: { read: true },
    };
    const soundGrant = a.grants.grant(hear);
    const box = (s: MeshPeer, root: { rtype: string; id: string }) =>
      s.mailboxes.create('sound_cue', {
        id: soundCueId(root.id),
        parent: root,
        timeoutMs: CUE_MS,
      });
    const atAuthor = box(a, { rtype: 'scene_node', id: 'S' });
    await flush();
    for (const s of [b, c]) {
      s.grants.grant({
        grantee: s.id,
        root: { rtype: 'home', id: s.id },
        types: ['project', 'sound_cue'],
        rights: { read: true },
      });
      const project = { rtype: 'project', id: `P${s.id}` };
      const own = box(s, project);
      relayCollaboratorCues(s, () => own);
      await settle(createSceneMount(s, 'A', 'S', project.id), flush);
    }
    await flush();

    const seenB: Doc[] = [];
    const seenC: unknown[] = [];
    bt.mailboxes
      .open('sound_cue', soundCueId('PB'), { home: 'B' })
      .subscribe((m) => void seenB.push(m.data as Doc));
    for (const [p, root, home] of [
      [ct, 'PC', 'C'],
      // C asks for the scene's sounds all the same.
      [c, 'S', 'A'],
    ] as const)
      p.mailboxes
        .open('sound_cue', soundCueId(root), { home })
        .subscribe((m) => void seenC.push(m.data));
    await flush();

    const bytes = new Uint8Array(50_000).map((_, i) => (i * 11) & 0xff);
    const audio = await a.blobs.put(bytes, 'audio/wav');
    atAuthor.send({ projectId: 'PA', audio, cueId: 'c1' });
    for (let i = 0; i < 4; i++) await flush();

    // B's tab gets an ordinary cue of the project B mounted the scene into.
    expect(seenB).toHaveLength(1);
    expect(seenB[0]).toMatchObject({ projectId: 'PB', cueId: 'c1', audio });
    expect(seenC).toEqual([]);
    const got = await settle(bt.blobs.fetch(audio), flush);
    expect(got.bytes).toEqual(bytes);
    // C was never sent a reference: its tab can't fetch the audio either.
    await expect(settle(ct.blobs.fetch(audio), flush)).rejects.toBeTruthy();

    // Switched off: the next one reaches nobody. And on again, B hears.
    a.grants.revoke(soundGrant);
    await flush();
    atAuthor.send({ projectId: 'PA', cueId: 'c2' });
    for (let i = 0; i < 4; i++) await flush();
    expect(seenB).toHaveLength(1);
    await new Promise((r) => setTimeout(r, CUE_MS + 50));
    a.grants.grant(hear);
    await flush();
    atAuthor.send({ projectId: 'PA', cueId: 'c3' });
    for (let i = 0; i < 4; i++) await flush();
    expect(seenB.map((d) => d.cueId)).toEqual(['c1', 'c3']);
    expect(seenC).toEqual([]);
    for (const p of all) p.close();
  });
});
