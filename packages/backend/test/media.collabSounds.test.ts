/**
 * Sound cues for collaborators (per collab link, off by default): the toggle
 * route, the "Shared by you" list, and the scene-scoped copies the media
 * manager addresses to each switched-on peer (asset sounds travel as blobs).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';

let app: Express;
let cues: Record<string, unknown>[];
/** Copies addressed to collaborators: not applied here, so seen at `set`. */
let sent: { doc: Record<string, unknown>; to: string }[];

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
  const { soundCueCollection } = await import('../src/mesh/runtime.js');
  cues = [];
  sent = [];
  const col = soundCueCollection()!;
  col.observe('**', (c) => {
    if (c.doc) cues.push(c.doc as Record<string, unknown>);
  });
  const set = col.set.bind(col);
  vi.spyOn(col, 'set').mockImplementation((id, path, value, opts) => {
    if (opts?.to)
      sent.push({ doc: value as Record<string, unknown>, to: opts.to });
    return set(id, path, value, opts);
  });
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

    const on = await request(app)
      .put('/api/connections/collab/s1/peers/peerB/sounds')
      .send({ on: true });
    expect(on.status).toBe(200);
    expect(listAllCollabScenes()[0].shareSounds).toBe(true);
    const { addGrant } = await import('../src/sync/grants.js');
    for (const grantee of ['peerB', 'peerC'])
      addGrant({
        grantee,
        entityRtype: 'scene_node',
        entityId: 's1',
        includeDescendants: true,
        pathPrefix: '',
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
    expect(cues.map((c) => c.id)).toEqual(['sc:p1']);
    expect(sent).toEqual([]);
  });

  it('with it on, generated audio, asset sounds and stops get a copy addressed to that peer only', async () => {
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
    // Addressed copies are not applied locally.
    expect(cues.map((c) => c.id)).toEqual(['sc:p1']);
    expect(sent.map((x) => x.to)).toEqual(['peerB']);
    expect(sent[0].doc).toMatchObject({
      id: 's1:sound',
      projectId: 'p1',
      sceneId: 's1',
      cueId,
      volume: 0.5,
    });
    expect(sent[0].doc.audio).toEqual(cues[0].audio);

    // An asset sound: the copy carries the file as a blob instead of the asset id.
    const dir = mkdtempSync(join(tmpdir(), 'vspark-snd-'));
    const file = join(dir, 'ding.wav');
    const bytes = Buffer.from('RIFF ding');
    writeFileSync(file, bytes);
    db.prepare(
      "INSERT INTO asset_files (id, project_id, original_name, stored_path, mime_type, size, hash) VALUES ('a1', 'p1', 'ding.wav', ?, 'audio/wav', ?, 'x')"
    ).run(relative(process.cwd(), file), bytes.length);
    cues.length = 0;
    sent.length = 0;
    mediaControlManager.playSound('p1', 'a1');
    expect(cues[0]).toMatchObject({ id: 'sc:p1', assetId: 'a1' });
    const hash = createHash('sha256').update(bytes).digest('hex');
    expect(sent.map((x) => x.to)).toEqual(['peerB']);
    expect(sent[0].doc).toMatchObject({
      id: 's1:sound',
      sceneId: 's1',
      audio: { $blob: hash, mime: 'audio/wav', size: bytes.length },
    });
    expect(sent[0].doc).not.toHaveProperty('assetId');
    expect(
      Buffer.from((await meshBlobs()!.fetch(hash)).bytes).equals(bytes)
    ).toBe(true);

    cues.length = 0;
    sent.length = 0;
    mediaControlManager.stopCue('p1', cueId);
    expect(cues).toEqual([
      { id: 'sc:p1', projectId: 'p1', action: 'stop', cueId },
    ]);
    expect(sent).toEqual([
      {
        to: 'peerB',
        doc: {
          id: 's1:sound',
          projectId: 'p1',
          action: 'stop',
          cueId,
          sceneId: 's1',
        },
      },
    ]);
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
    expect(cues.map((c) => c.id)).toEqual(['sc:p1']);
    expect(sent).toEqual([]);
  });
});
