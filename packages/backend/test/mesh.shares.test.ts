/**
 * mesh/shares — the owner's share-grant mirrors.
 *
 * Without initBackendMesh() getMeshPeer() returns null, and
 * mirrorShareGrant / dropShareGrant are no-ops (safe to call). With a peer,
 * a mirror carries the offer the receiving server lists (name + kind).
 * The receiving side (share documents, mounts) is covered by
 * mesh.mounts.test.ts.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { resetDb } from './helpers/testDb.js';
import { makeTestApp } from './helpers/testApp.js';
import { getMeshPeer } from '../src/mesh/index.js';

describe('mirrorShareGrant / dropShareGrant (null peer → no-op)', () => {
  beforeEach(async () => {
    // No initBackendMesh() → getMeshPeer() returns null.
    await resetDb();
  });

  it('mirrorShareGrant does not throw when the mesh peer is null', async () => {
    const { mirrorShareGrant } = await import('../src/mesh/shares.js');
    expect(() =>
      mirrorShareGrant('peer-A', 'node-1', {
        read: true,
        update: false,
        create: false,
        delete: false,
      })
    ).not.toThrow();
  });

  it('dropShareGrant does not throw when the mesh peer is null', async () => {
    const { dropShareGrant } = await import('../src/mesh/shares.js');
    expect(() => dropShareGrant('peer-A', 'node-1')).not.toThrow();
  });
});

describe('mirrorShareGrant with a mesh peer', () => {
  it('offers the object by name and kind', async () => {
    const { app } = await makeTestApp({ mesh: true });
    const projectId = (
      await request(app).post('/api/projects').send({ name: 'P' })
    ).body.data.id as string;
    const scene = await request(app)
      .post(`/api/projects/${projectId}/scenes`)
      .send({ name: 'Stage' });
    const sceneId = scene.body.data.id as string;
    const node = await request(app)
      .post(`/api/scenes/${sceneId}/nodes`)
      .send({ name: 'Lamp', kind: 'light' });
    const { mirrorShareGrant } = await import('../src/mesh/shares.js');
    const peer = getMeshPeer()!;
    const rights = { read: true, update: false, create: false, delete: false };
    mirrorShareGrant('peer-B', node.body.data.id, rights, peer, 'row-1');
    mirrorShareGrant('peer-B', sceneId, rights, peer, 'row-2');
    const offers = Object.fromEntries(
      peer.grants
        .list()
        .filter((g) => g.id.startsWith('share:'))
        .map((g) => [g.id, g.offer])
    );
    expect(offers['share:row-1']).toEqual({ name: 'Lamp', kind: 'object' });
    expect(offers['share:row-2']).toEqual({ name: 'Stage', kind: 'scene' });
  });
});
