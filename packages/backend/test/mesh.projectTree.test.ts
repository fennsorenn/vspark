/**
 * A project in the mesh tree (plan: dev-notes/plans/mesh-home-tree.md, phase
 * 1). A project document hangs off this server's home: its `home` is this
 * server's peer id, derived on load and set by guardProject whatever a writer
 * sends. Everything of the project hangs off it, so deleting the project
 * removes its documents through their collections (each with a tombstone
 * whose ancestry reaches the project and the home) instead of leaving them alive in the
 * replica after the database's cascade.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';
import { getMeshCollection, getMeshPeer } from '../src/mesh/index.js';
import { getIdentity } from '../src/multiplayer/identity.js';
import { getDb } from '../src/db/index.js';
import { getResource } from '../src/sync/registry.js';
import {
  ACTION_KIND,
  actionGraphId,
  normalizeActionSettings,
} from '@vspark/shared/actions';
import { audioSettingsId } from '@vspark/shared/audioOutput';
import { persistentVariableId } from '@vspark/shared/variables';

type Doc = Record<string, unknown> & { id: string };

describe('project in the mesh tree', () => {
  let app: Express;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
  });

  const newProject = async () => {
    const r = await request(app).post('/api/projects').send({ name: 'P' });
    expect(r.status).toBe(201);
    return r.body.data.id as string;
  };

  it("names this server's home, whatever a writer sends", async () => {
    const projectId = await newProject();
    const projects = getMeshCollection('project')!;
    const own = getIdentity().peerId;
    expect(getMeshPeer()!.id).toBe(own);
    expect((projects.get(projectId) as Doc).home).toBe(own);
    expect(getMeshPeer()!.parentIdOf(projectId)).toBe(own);

    // A tab-shaped write with a wrong home: guardProject puts ours back.
    await projects.set(projectId, '', {
      id: projectId,
      name: 'Renamed',
      description: '',
      active: true,
      home: 'someone-else',
    }).ack;
    expect((projects.get(projectId) as Doc).home).toBe(own);
    expect((projects.get(projectId) as Doc).name).toBe('Renamed');
    expect(getMeshPeer()!.parentIdOf(projectId)).toBe(own);
  });

  it('derives home on load from the database', async () => {
    const projectId = await newProject();
    expect(getResource('project')!.load(projectId)).toMatchObject({
      id: projectId,
      home: getIdentity().peerId,
    });
  });

  it('removes the whole project subtree through the mesh, tombstoned', async () => {
    const projectId = await newProject();

    // A scene root and a child node.
    const scene = await request(app)
      .post(`/api/projects/${projectId}/scenes`)
      .send({ name: 'S', populate: false });
    expect(scene.status).toBe(201);
    const sceneId = scene.body.data.id as string;
    const nodes = getMeshCollection('scene_node')!;
    const childId = 'child-node';
    const put = await nodes.set(childId, '', {
      id: childId,
      projectId,
      rootSceneNodeId: sceneId,
      parentId: null,
      kind: 'group',
      name: 'G',
    }).ack;
    expect(put.status).toBe('acked');
    expect(nodes.get(childId)).toBeDefined();

    // An action and its logic graph.
    const action = await request(app)
      .post(`/api/projects/${projectId}/actions`)
      .send({
        kind: ACTION_KIND,
        settings: normalizeActionSettings({
          trigger: { type: 'hotkey' },
          steps: [{ type: 'play_clip' }],
        }),
      });
    expect(action.status).toBe(201);
    const actionId = action.body.data.id as string;
    const graphId = actionGraphId(actionId);
    expect(getMeshCollection('logic')!.get(graphId)).toBeDefined();

    // A variable and the audio settings.
    const variableId = persistentVariableId({
      projectId,
      scope: '',
      name: 'n',
    });
    expect(
      (
        await getMeshCollection('variable')!.set(variableId, '', {
          id: variableId,
          projectId,
          scope: '',
          name: 'n',
          value: 1,
        }).ack
      ).status
    ).toBe('acked');
    const settingsId = audioSettingsId(projectId);
    expect(
      (
        await getMeshCollection('audio_settings')!.set(settingsId, '', {
          id: settingsId,
          projectId,
          mode: 'auto',
          scenes: [],
          device: null,
        }).ack
      ).status
    ).toBe('acked');

    const del = await request(app).delete(`/api/projects/${projectId}`);
    expect(del.status).toBe(200);

    const removed: [string, string][] = [
      ['scene_node', sceneId],
      ['scene_node', childId],
      ['action', actionId],
      ['logic', graphId],
      ['variable', variableId],
      ['audio_settings', settingsId],
    ];
    for (const [rtype, id] of removed)
      expect(
        getMeshCollection(rtype)!.get(id),
        `${rtype} ${id}`
      ).toBeUndefined();

    const tomb = (rtype: string, id: string) =>
      getDb()
        .prepare(
          'SELECT ancestors FROM mesh_tombstones WHERE rtype = ? AND id = ?'
        )
        .get(rtype, id) as { ancestors: string | null } | undefined;
    for (const [rtype, id] of removed) {
      const row = tomb(rtype, id);
      expect(row, `tombstone of ${rtype} ${id}`).toBeDefined();
      const ancestors = JSON.parse(row!.ancestors ?? '[]') as string[];
      expect(ancestors, `${rtype} ${id}`).toContain(projectId);
      // The chain runs on past the project (removed first) to the home.
      expect(ancestors.at(-1), `${rtype} ${id}`).toBe(getIdentity().peerId);
    }
  });
});
