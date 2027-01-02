/**
 * Sound cues for collaborators (per collab link, off by default): the toggle
 * route (a grant of its own on the scene's mailbox), the "Shared by you" list,
 * and the copies the media manager puts there (asset sounds travel as blobs).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { createMeshPeer, type GrantDoc } from '@fennsorenn/mesh';
import { createLoopbackPair } from '@fennsorenn/mesh/integration';
import { soundCueId } from '@vspark/shared';
import { MODELS } from '@vspark/shared/models';
import { makeTestApp } from './helpers/testApp.js';
import { hearCues, mailTime, mirrorRow } from './helpers/mesh.js';

let app: Express;
let cues: Record<string, unknown>[];
/** The copies in the shared scene's mailbox. */
let sent: Record<string, unknown>[];
/** Who may read that mailbox. */
let mayHear: () => string[];

async function setup() {
  ({ app } = await makeTestApp({ mesh: true }));
  const { getDb } = await import('../src/db/index.js');
  const db = getDb();
  db.prepare("INSERT INTO projects (id, name) VALUES ('p1', 'P')").run();
  db.prepare(
    "INSERT INTO scene_nodes (id, project_id, root_scene_node_id, name, kind, components) VALUES ('s1', 'p1', 's1', 'Shared', 'scene', '{}')"
  ).run();
  db.prepare(
    "INSERT INTO collab_scenes (scene_id, peer_id, role, project_id) VALUES ('s1', 'peerB', 'author', 'p1')"
  ).run();
  await mirrorRow('project', 'p1');
  await mirrorRow('scene_node', 's1');
  const { getMeshPeer } = await import('../src/mesh/index.js');
  const { soundCueBox } = await import('../src/mesh/runtime.js');
  const peer = getMeshPeer()!;
  soundCueBox({ rtype: 'project', id: 'p1' });
  soundCueBox({ rtype: 'scene_node', id: 's1' });
  cues = hearCues(peer, 'p1');
  sent = hearCues(peer, 's1');
  mayHear = () =>
    (peer.collection('grant').all() as unknown as GrantDoc[])
      .filter((g) => g.types?.includes('sound_cue') && g.root.id === 's1')
      .map((g) => g.grantee);
  return db;
}

describe('collab sound sharing', () => {
  beforeEach(async () => {
    await setup();
  });

  it('is off by default; the toggle round-trips through the shares list', async () => {
    const { listSharedByMe } = await import('../src/multiplayer/shares.js');
    const { listAllCollabScenes } =
      await import('../src/multiplayer/collabScene.js');
    expect(listAllCollabScenes()[0].shareSounds).toBe(false);
    expect(mayHear()).toEqual([]);

    const on = await request(app)
      .put('/api/connections/collab/s1/peers/peerB/sounds')
      .send({ on: true });
    expect(on.status).toBe(200);
    expect(listAllCollabScenes()[0].shareSounds).toBe(true);
    expect(mayHear()).toEqual(['peerB']);
    const { addGrant } = await import('../src/sync/grants.js');
    for (const grantee of ['peerB', 'peerC'])
      addGrant({
        grantee,
        root: { rtype: 'scene_node', id: 's1' },
        rights: { read: true, update: true, create: true, delete: true },
      });
    expect(listSharedByMe()).toEqual([
      {
        objectId: 's1',
        name: 'Shared',
        shareKind: 'scene',
        grantees: ['peerB', 'peerC'],
        soundsFor: ['peerB'],
      },
    ]);

    await request(app)
      .put('/api/connections/collab/s1/peers/peerB/sounds')
      .send({ on: false });
    expect(mayHear()).toEqual([]);

    expect(
      (
        await request(app)
          .put('/api/connections/collab/s1/peers/nobody/sounds')
          .send({ on: true })
      ).status
    ).toBe(404);
    expect(
      (
        await request(app)
          .put('/api/connections/collab/s1/peers/peerB/sounds')
          .send({ on: 'yes' })
      ).status
    ).toBe(400);
  });

  it('writes no copy while the link has it off', async () => {
    const { mediaControlManager } =
      await import('../src/media_control/manager.js');
    mediaControlManager.playAudio('p1', Buffer.from('RIFF fake'), 'audio/wav');
    await mailTime();
    expect(cues).toHaveLength(1);
    expect(sent).toEqual([]);
  });

  it('with it on, generated audio, asset sounds and stops get a copy only that peer may read', async () => {
    const db = (await import('../src/db/index.js')).getDb();
    // A second collaborator on the same scene with the switch off.
    db.prepare(
      "INSERT INTO collab_scenes (scene_id, peer_id, role, project_id) VALUES ('s1', 'peerC', 'author', 'p1')"
    ).run();
    await request(app)
      .put('/api/connections/collab/s1/peers/peerB/sounds')
      .send({ on: true });
    const { mediaControlManager } =
      await import('../src/media_control/manager.js');
    const { meshBlobs } = await import('../src/mesh/runtime.js');

    const cueId = mediaControlManager.playAudio(
      'p1',
      Buffer.from('RIFF fake'),
      'audio/wav',
      0.5
    )!;
    await mailTime();
    expect(cues).toHaveLength(1);
    expect(sent).toHaveLength(1);
    expect(mayHear()).toEqual(['peerB']);
    expect(sent[0]).toMatchObject({
      projectId: 'p1',
      cueId,
      volume: 0.5,
    });
    expect(sent[0].audio).toEqual(cues[0].audio);

    // An asset sound: the copy carries the file as a blob instead of the asset id.
    const dir = mkdtempSync(join(tmpdir(), 'vspark-snd-'));
    const file = join(dir, 'ding.wav');
    const bytes = Buffer.from('RIFF ding');
    writeFileSync(file, bytes);
    db.prepare(
      "INSERT INTO asset_files (id, project_id, original_name, stored_path, mime_type, size, hash) VALUES ('a1', 'p1', 'ding.wav', ?, 'audio/wav', ?, 'x')"
    ).run(relative(process.cwd(), file), bytes.length);
    cues.splice(0);
    sent.splice(0);
    mediaControlManager.playSound('p1', 'a1');
    await mailTime();
    expect(cues[0]).toMatchObject({ projectId: 'p1', assetId: 'a1' });
    const hash = createHash('sha256').update(bytes).digest('hex');
    expect(sent).toHaveLength(1);
    expect(mayHear()).toEqual(['peerB']);
    expect(sent[0]).toMatchObject({
      audio: { $blob: hash, mime: 'audio/wav', size: bytes.length },
    });
    expect(sent[0]).not.toHaveProperty('assetId');
    expect(
      Buffer.from((await meshBlobs()!.fetch(hash)).bytes).equals(bytes)
    ).toBe(true);

    cues.splice(0);
    sent.splice(0);
    mediaControlManager.stopCue('p1', cueId);
    await mailTime();
    expect(cues).toMatchObject([{ projectId: 'p1', action: 'stop', cueId }]);
    expect(sent).toMatchObject([{ projectId: 'p1', action: 'stop', cueId }]);
  });

  it('skips the copy when the asset file is gone', async () => {
    const db = (await import('../src/db/index.js')).getDb();
    await request(app)
      .put('/api/connections/collab/s1/peers/peerB/sounds')
      .send({ on: true });
    db.prepare(
      "INSERT INTO asset_files (id, project_id, original_name, stored_path, mime_type, size, hash) VALUES ('a2', 'p1', 'x.wav', 'uploads/does-not-exist.wav', 'audio/wav', 1, 'x')"
    ).run();
    const { mediaControlManager } =
      await import('../src/media_control/manager.js');
    mediaControlManager.playSound('p1', 'a2');
    await mailTime();
    expect(cues).toHaveLength(1);
    expect(sent).toEqual([]);
  });

  it('a peer never gets a cue from while its sounds were off; the others miss none', async () => {
    const { getDb } = await import('../src/db/index.js');
    getDb()
      .prepare(
        "INSERT INTO collab_scenes (scene_id, peer_id, role, project_id) VALUES ('s1', 'peerC', 'author', 'p1')"
      )
      .run();
    const { getMeshPeer } = await import('../src/mesh/index.js');
    const { mediaControlManager } =
      await import('../src/media_control/manager.js');
    const server = getMeshPeer()!;
    const links = ['peerB', 'peerC'].map((id) => {
      const lb = createLoopbackPair(server.id, id);
      server.addTransport(lb.a);
      const peer = createMeshPeer({
        identity: { peerId: id },
        models: MODELS,
        transports: [lb.b],
      });
      const heard: unknown[] = [];
      peer.mailboxes
        .open('sound_cue', soundCueId('s1'), { home: server.id })
        .subscribe((m) => void heard.push(m.data.cueId));
      return { lb, peer, heard };
    });
    const [b, c] = links;
    const flush = async () => {
      for (let i = 0; i < 10; i++) {
        for (const l of links) await l.lb.flush();
        await mailTime();
      }
    };
    const sounds = (id: string, on: boolean) =>
      request(app)
        .put(`/api/connections/collab/s1/peers/${id}/sounds`)
        .send({ on });
    const play = async () => {
      const id = mediaControlManager.playAudio(
        'p1',
        Buffer.from('RIFF fake'),
        'audio/wav'
      )!;
      await flush();
      return id;
    };
    await flush();
    await sounds('peerC', true);
    await flush();
    const first = await play();
    // At once, well within what the mailbox keeps.
    await sounds('peerB', true);
    await flush();
    expect(b.heard).toEqual([]);
    const second = await play();
    await sounds('peerB', false);
    await flush();
    const third = await play();
    await sounds('peerB', true);
    await flush();
    const fourth = await play();
    expect(b.heard).toEqual([second, fourth]);
    expect(c.heard).toEqual([first, second, third, fourth]);
    for (const l of links) l.peer.close();
  });
});
