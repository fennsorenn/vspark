import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTestApp } from './helpers/testApp.js';
import { getMeshCollection } from '../src/mesh/index.js';
import { getDb } from '../src/db/index.js';
import { UPLOADS_DIR, discoverAssets } from '../src/routes/shared.js';
import { putAsset, removeAsset, updateAsset } from '../src/assets/store.js';

/**
 * asset_file — a project's files as mesh documents (assets/store.ts). Pages
 * read the file list from the mesh, so every writer of `asset_files` has to
 * reach the collection: a file added after a page opened (an alert sound
 * uploaded while the OBS audio source ran) must show up there.
 */
describe('asset_file collection', () => {
  let app: Express;
  let projectId: string;
  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    projectId = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data.id as string;
  });
  afterEach(() => {
    rmSync(join(UPLOADS_DIR, projectId), { recursive: true, force: true });
  });

  const col = () => getMeshCollection('asset_file')!;
  const row = (id: string) =>
    getDb().prepare('SELECT * FROM asset_files WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;

  it('is bound and reachable after init', () => {
    expect(col()).toBeDefined();
  });

  it('an upload becomes a document and a row', async () => {
    const res = await request(app)
      .post(`/api/projects/${projectId}/assets`)
      .send({
        name: 'beep.ogg',
        mimeType: 'audio/ogg',
        data: Buffer.from('ogg').toString('base64'),
      });
    const id = res.body.data.id as string;
    expect(col().get(id)).toMatchObject({
      id,
      projectId,
      originalName: 'beep.ogg',
      mimeType: 'audio/ogg',
      size: 3,
      storedPath: `/uploads/${projectId}/audio/beep.ogg`,
      metadata: null,
    });
    expect(row(id)).toMatchObject({ project_id: projectId, size: 3 });
    expect(row(id)?.file_mtime).toBeTruthy();
  });

  it('a delete removes the document and the row', async () => {
    const id = (
      await request(app)
        .post(`/api/projects/${projectId}/assets`)
        .send({ name: 'a.png', mimeType: 'image/png', data: 'AA==' })
    ).body.data.id as string;
    await request(app).delete(`/api/assets/${id}`).expect(200);
    expect(col().get(id)).toBeUndefined();
    expect(row(id)).toBeUndefined();
  });

  it('a file dropped into the uploads folder is found by the scan', () => {
    const dir = join(UPLOADS_DIR, projectId, 'images');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'dropped.png'), 'png');
    discoverAssets(projectId);
    const doc = col()
      .all()
      .find((d) => d.storedPath === `/uploads/${projectId}/images/dropped.png`);
    expect(doc).toMatchObject({ projectId, originalName: 'dropped.png' });
    expect(row(String(doc?.id))).toBeDefined();
  });

  it('updates replace whole fields, metadata included', () => {
    putAsset({
      id: 'a1',
      projectId,
      originalName: 'm.vrm',
      storedPath: '/uploads/x/m.vrm',
      mimeType: 'model/gltf-binary',
      size: 1,
      hash: 'h',
      metadata: { bones: ['hips'], morphTargets: ['a'] } as never,
    });
    updateAsset('a1', { metadata: { bones: ['head'] } as never, size: 2 });
    expect(col().get('a1')).toMatchObject({
      size: 2,
      metadata: { bones: ['head'] },
    });
    expect(
      (col().get('a1') as { metadata: object }).metadata
    ).not.toHaveProperty('morphTargets');
    expect(JSON.parse(String(row('a1')?.metadata))).toEqual({
      bones: ['head'],
    });
    removeAsset('a1');
    expect(row('a1')).toBeUndefined();
  });

  it('hangs off its project: removing the project removes its files', async () => {
    putAsset({
      id: 'a2',
      projectId,
      originalName: 'x.png',
      storedPath: '/uploads/x/x.png',
      mimeType: 'image/png',
      size: 1,
      hash: 'h',
    });
    await getMeshCollection('project')!.remove(projectId).ack;
    expect(col().get('a2')).toBeUndefined();
    expect(row('a2')).toBeUndefined();
  });
});
