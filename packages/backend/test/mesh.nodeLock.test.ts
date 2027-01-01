import { MODELS, typedCollection } from '@vspark/shared/models';
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { createMeshPeer, makeClientParticipantId } from '@fennsorenn/mesh';
import { createLoopbackPair } from '@fennsorenn/mesh/integration';
import { makeTestApp } from './helpers/testApp.js';
import { getMeshPeer } from '../src/mesh/index.js';

/**
 * A scene node's lock (`properties.locked`, frontend nodeLock.ts) is written
 * by a tab straight onto the mesh. The server decides the write, persists it
 * to `scene_nodes.properties`, and REST reads it back (as the row's JSON
 * string).
 */
describe('scene node lock', () => {
  let app: Express;
  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
  });

  it('a tab’s properties.locked write survives into the REST read-back', async () => {
    const projectId = (
      await request(app).post('/api/projects').send({ name: 'P' })
    ).body.data.id as string;
    await request(app)
      .post(`/api/projects/${projectId}/scenes`)
      .send({ name: 'S', populate: false });
    const sceneId = (
      await request(app).get(`/api/projects/${projectId}/scenes`)
    ).body.data.scenes[0].id as string;
    const nodeId = (
      await request(app)
        .post(`/api/scenes/${sceneId}/nodes`)
        .send({ name: 'Lamp', kind: 'group' })
    ).body.data.id as string;

    const server = getMeshPeer()!;
    const tabId = makeClientParticipantId(server.id, 'tab1');
    const lb = createLoopbackPair(server.id, tabId);
    server.addTransport(lb.a);
    const tab = createMeshPeer({
      models: MODELS,
      identity: { peerId: tabId },
      transports: [lb.b],
      ackTimeoutMs: 500,
    });
    const flush = async () => {
      for (let i = 0; i < 12; i++) {
        await lb.flush();
        await new Promise((r) => setTimeout(r, 0));
      }
    };
    // Projects too: the tab's grants are rooted at the server's home, which
    // a scene reaches through its project.
    tab.collection('project');
    const nodes = typedCollection<Record<string, unknown> & { id: string }>(
      tab,
      'scene_node'
    );
    void tab.subscribe({ types: ['project'] });
    void tab.subscribe({ types: ['scene_node'] });
    await flush();
    expect(nodes.get(nodeId)).toBeDefined();

    const h = nodes.set(nodeId, 'properties.locked', true);
    await flush();
    expect((await h.ack).status).not.toBe('rejected');

    const lockedOf = async () => {
      const rows = (await request(app).get(`/api/scenes/${sceneId}/nodes`)).body
        .data as { id: string; properties: unknown }[];
      const props = rows.find((n) => n.id === nodeId)!.properties;
      return (
        (typeof props === 'string' ? JSON.parse(props) : props) as {
          locked?: boolean;
        }
      ).locked;
    };
    expect(await lockedOf()).toBe(true);

    nodes.set(nodeId, 'properties.locked', false);
    await flush();
    expect(await lockedOf()).toBe(false);
    tab.close();
  });
});
