/**
 * What this server shares is its grant documents (mesh 0.4, decision 13): kept
 * over a restart, brought up to date by it, and the only record of a collab
 * link. And what its own tabs may do, which is one table (decision 12).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { MODELS, SCENE_TREE_TYPES } from '@vspark/shared/models';
import { modelOf } from '@fennsorenn/mesh';
import { makeTestApp } from './helpers/testApp.js';
import { getDb } from '../src/db/index.js';
import {
  getMeshPeer,
  initBackendMesh,
  resetBackendMesh,
} from '../src/mesh/index.js';
import {
  collabLinks,
  collabSceneForNode,
  setCollabSounds,
  shareCollabScene,
  soundSharedScenes,
} from '../src/mesh/collab.js';
import { shareGrants } from '../src/mesh/grants.js';
import { TAB_RIGHTS } from '../src/mesh/tabRights.js';
import {
  addShare,
  listObjectGrantees,
  removeShare,
} from '../src/multiplayer/shares.js';

let app: Express;
let projectId: string;
let sceneId: string;
let nodeId: string;

const restart = () => {
  resetBackendMesh();
  initBackendMesh();
};
const rows = () =>
  (
    getDb()
      .prepare(
        `SELECT id FROM mesh_docs WHERE rtype = 'grant' AND removed_at IS NULL ORDER BY id`
      )
      .all() as {
      id: string;
    }[]
  ).map((r) => r.id);
const made = async (path: string, body: object) =>
  (await request(app).post(path).send(body)).body.data.id as string;

beforeEach(async () => {
  ({ app } = await makeTestApp({ mesh: true }));
  projectId = await made('/api/projects', { name: 'P' });
  sceneId = await made(`/api/projects/${projectId}/scenes`, {
    name: 'Stage',
    populate: false,
  });
  nodeId = await made(`/api/scenes/${sceneId}/nodes`, {
    name: 'Lamp',
    kind: 'light',
  });
});

describe('share grants', () => {
  it('are offered by name and kind', () => {
    addShare('object', nodeId, 'B');
    addShare('scene', sceneId, 'B');
    expect(shareGrants().map((g) => g.offer)).toEqual([
      { name: 'Lamp', kind: 'object' },
      { name: 'Stage', kind: 'scene' },
    ]);
  });

  it('last over a restart; the others are issued anew, and none of an older version stays', () => {
    const peer = getMeshPeer()!;
    shareCollabScene(peer, 'B', sceneId);
    setCollabSounds(peer, 'B', sceneId, true);
    addShare('object', nodeId, 'C', true);
    const kept = [
      `collab-sounds:B:${sceneId}`,
      `collab:B:${sceneId}`,
      `share:C:${nodeId}`,
    ];
    expect(rows()).toEqual(expect.arrayContaining(kept));
    const before = peer.grants.list().map((g) => g.id);
    expect(before).toContain('plugin-names:B');
    expect(before).toContain('tabs:r');

    peer.grants.grant({
      ...peer.grants.list().find((g) => g.id === 'tabs:r')!,
      id: 'tabs:old',
    });

    restart();
    const again = getMeshPeer()!;
    expect(
      again.grants
        .list()
        .map((g) => g.id)
        .sort()
    ).toEqual(before.sort());
    expect(rows()).toEqual(before.sort());
    expect(collabLinks()).toEqual([
      { sceneId, peerId: 'B', role: 'author', projectId, shareSounds: true },
    ]);
    expect(soundSharedScenes(projectId)).toEqual([sceneId]);
    expect(soundSharedScenes('other')).toEqual([]);
  });

  it('name the types and the name of today after a restart', async () => {
    addShare('object', nodeId, 'B');
    // As an older version left it.
    getDb()
      .prepare(
        `UPDATE mesh_docs SET data = json_set(data, '$.types', json(?))
         WHERE id LIKE 'share:%'`
      )
      .run(JSON.stringify(['scene_node', 'gone_type']));
    await request(app)
      .put(`/api/scene-nodes/${nodeId}`)
      .send({ name: 'Lantern' })
      .expect(200);
    restart();
    expect(shareGrants()[0]).toMatchObject({
      types: SCENE_TREE_TYPES,
      offer: { name: 'Lantern', kind: 'object' },
      rights: { read: true, update: false },
    });
  });

  it('a revoked one stays revoked, and can be issued again', () => {
    addShare('object', nodeId, 'B');
    removeShare(nodeId, 'B');
    restart();
    expect(shareGrants()).toEqual([]);
    addShare('object', nodeId, 'B');
    restart();
    expect(listObjectGrantees(nodeId)).toEqual(['B']);
  });

  it('a collab link says which nodes stream, and ends with its sounds', () => {
    const peer = getMeshPeer()!;
    expect(collabSceneForNode(nodeId)).toBeUndefined();
    expect(setCollabSounds(peer, 'B', sceneId, true)).toBe(false);
    shareCollabScene(peer, 'B', sceneId);
    setCollabSounds(peer, 'B', sceneId, true);
    addShare('scene', sceneId, 'B');
    expect(collabSceneForNode(nodeId)).toBe(sceneId);
    expect(listObjectGrantees(sceneId)).toEqual(['B']);

    removeShare(sceneId, 'B');
    expect(collabSceneForNode(nodeId)).toBeUndefined();
    expect(shareGrants()).toEqual([]);
    expect(peer.grants.list().some((g) => g.grantee === 'B')).toBe(false);
  });
});

describe('what a tab may do', () => {
  it('is stated for every type, and issued as stated', () => {
    const types = [...MODELS.map((m) => modelOf(m).rtype), 'share'];
    expect(Object.keys(TAB_RIGHTS).sort()).toEqual(types.sort());
    const peer = getMeshPeer()!;
    const tabs = peer.grants.list().filter((g) => g.grantee === peer.id);
    for (const [rtype, rights] of Object.entries(TAB_RIGHTS)) {
      const covering = tabs.filter((g) => g.types.includes(rtype));
      expect(covering.map((g) => g.rights)).toEqual(rights ? [rights] : []);
    }
  });

  it('keeps what only the server writes, or reads, out of its hands', () => {
    expect(TAB_RIGHTS.node_stream).toBeNull();
    expect(TAB_RIGHTS.obs_command).toEqual({ create: true });
    for (const t of ['share', 'plugin', 'sound_cue', 'spawn'] as const)
      expect(TAB_RIGHTS[t]).toEqual({ read: true });
    for (const t of ['animation_clip', 'media_playback'] as const)
      expect(TAB_RIGHTS[t]).toEqual({ read: true, delete: true });
    expect(TAB_RIGHTS.plugin_account).not.toHaveProperty('create');
  });
});
