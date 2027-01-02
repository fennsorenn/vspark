/**
 * Our documents over a restart of the server (src/mesh/storage.ts): their stamps
 * and places come back as they were, rows without an entry in `mesh_docs` get one,
 * and a delete can still be undone.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { type Collection, parentOf } from '@fennsorenn/mesh';
import { makeTestApp } from './helpers/testApp.js';
import { makeNodes } from './helpers/mesh.js';
import { getDb } from '../src/db/index.js';
import {
  getMeshCollection,
  getMeshPeer,
  initBackendMesh,
  resetBackendMesh,
} from '../src/mesh/index.js';
import { mediaPlaybackOf } from '../src/media_control/manager.js';
import { mediaControlManager } from '../src/media_control/manager.js';

let app: Express;
beforeEach(async () => {
  ({ app } = await makeTestApp({ mesh: true }));
});
const restart = () => {
  resetBackendMesh();
  return initBackendMesh();
};
const col = (rtype: string) => getMeshCollection(rtype) as Collection<any>;

describe('a restart', () => {
  it('keeps the stamps of every field, the place and the order', async () => {
    makeNodes(getMeshPeer()!, 'n1', 'n2');
    await new Promise((r) => setTimeout(r, 2));
    await col('scene_node').set('n1', 'name', 'Renamed').ack;
    await col('scene_node').move('n2', {
      parent: { rtype: 'scene_node', id: 'n1' },
    }).ack;
    for (const id of ['b1', 'b2'])
      await col('behavior').create(
        { id, kind: 'seed', enabled: false, config: {} },
        { parent: { rtype: 'scene_node', id: 'n1' } }
      ).ack;
    await col('behavior').move('b2', { at: 'start' }).ack;

    const state = () =>
      ['n1', 'n2', 'b1', 'b2'].map((id) => {
        const { replica } = col(id[0] === 'n' ? 'scene_node' : 'behavior');
        return [
          replica.rootStamp(id),
          replica.pathStampsOf(id),
          replica.placeOf(id),
        ];
      });
    const before = state();
    expect(col('scene_node').replica.pathStampsOf('n1')?.name).toBeTruthy();
    restart();
    expect(state()).toEqual(before);
    expect(
      col('behavior')
        .children('n1')
        .map((b) => b.id)
    ).toEqual(['b2', 'b1']);
  });

  it('a row without an entry in mesh_docs becomes a document', () => {
    makeNodes(getMeshPeer()!, 'n1');
    resetBackendMesh();
    const db = getDb();
    db.exec('DELETE FROM mesh_docs');
    db.exec("UPDATE scene_nodes SET updated_at = '2026-01-02 03:04:05'");
    initBackendMesh();
    const n = col('scene_node').get('n1');
    expect(parentOf(n)).toEqual({ rtype: 'scene', id: 's-n1' });
    expect(col('scene_node').replica.rootStamp('n1')?.t).toBe(
      Date.UTC(2026, 0, 2, 3, 4, 5)
    );
    expect(parentOf(col('project').get('p-n1'))).toEqual({
      rtype: 'home',
      id: getMeshPeer()!.id,
    });
  });

  it('a removed scene stays away, and the table has no row of it', async () => {
    makeNodes(getMeshPeer()!, 'n1');
    await request(app).delete('/api/scene-nodes/s-n1').expect(200);
    restart();
    expect(col('scene_node').get('n1')).toBeUndefined();
    expect(col('scene_node').replica.isTombstoned('n1')).toBe(true);
    expect(getDb().prepare('SELECT id FROM scene_nodes').all()).toEqual([]);
  });

  it('does not save what plays on a spawned copy', async () => {
    const peer = getMeshPeer()!;
    makeNodes(peer, 'n1');
    const { RUNTIME } = await import('@vspark/shared/models');
    (peer.collection('spawn') as Collection<any>).create(
      { id: '__spawn:x:n1' },
      { channel: RUNTIME, parent: { rtype: 'scene_node', id: 'n1' } }
    );
    for (const id of ['__spawn:x:n1', 'n1'])
      mediaControlManager.dispatch('scene_node', id, { kind: 'play' } as never);
    expect(mediaPlaybackOf('__spawn:x:n1')).toBeTruthy();
    expect(mediaPlaybackOf('n1')).toBeTruthy();
    expect(
      getDb()
        .prepare("SELECT 1 FROM mesh_docs WHERE rtype = 'media_playback'")
        .all()
    ).toHaveLength(1);
  });
});
