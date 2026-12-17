/**
 * Theme files (themes plan phase 6, theme assets plan): a zip of
 * `theme.json`, the files its image values use and the files it owns;
 * reading one writes its files into the project's assets (an identical file
 * already there is reused — for an owned file, only one no other theme owns).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { makeTestApp } from './helpers/testApp.js';
import { getDb } from '../src/db/index.js';
import {
  hashBuffer,
  matchAssetByHash,
  materializeAsset,
  resolveAbsPath,
} from '../src/presets/assets.js';
import { packTheme, unpackTheme } from '../src/mesh/themeFileCommands.js';
import { live2dModel, ownTheme } from './helpers/themeAssets.js';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489' +
    '0000000a49444154789c6260000000020001e221bc330000000049454e44ae426082',
  'hex'
);

describe('theme files', () => {
  let app: Express;
  let a: string;
  let b: string;
  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    a = (await request(app).post('/api/projects').send({ name: 'A' })).body.data
      .id as string;
    b = (await request(app).post('/api/projects').send({ name: 'B' })).body.data
      .id as string;
  });

  it('packs theme.json with its files and reads them into another project', async () => {
    const { assetFileId } = materializeAsset(
      a,
      'wood.png',
      'image/png',
      PNG.toString('base64')
    );
    const zip = await packTheme(a, { name: 'Cozy', sourceId: 's', looks: [] }, [
      assetFileId,
      'not-an-asset',
    ]);
    const entries = unzipSync(zip);
    const json = JSON.parse(Buffer.from(entries['theme.json']).toString());
    expect(json).toMatchObject({
      format: 'vspark.theme.v1',
      name: 'Cozy',
      files: [{ id: assetFileId, name: 'wood.png', mime: 'image/png' }],
    });

    const out = await unpackTheme(b, zip);
    const newId = out.assets[assetFileId];
    expect(newId).toBeTruthy();
    expect(newId).not.toBe(assetFileId);
    const row = getDb()
      .prepare('SELECT project_id FROM asset_files WHERE id = ?')
      .get(newId) as { project_id: string };
    expect(row.project_id).toBe(b);
    // Read again: the same file is reused.
    expect((await unpackTheme(b, zip)).assets[assetFileId]).toBe(newId);
  });

  it('carries the files of its presets, found again by hash', async () => {
    const { storedPath } = materializeAsset(
      a,
      'logo.png',
      'image/png',
      PNG.toString('base64')
    );
    const sha256 = hashBuffer(PNG);
    const zip = await packTheme(
      a,
      {
        name: 'Cozy',
        presets: {
          p1: {
            name: 'Badge',
            rootKind: 'compose_layer',
            payload: {
              assets: [
                {
                  sha256,
                  name: 'logo.png',
                  mime: 'image/png',
                  originalPath: resolveAbsPath(storedPath),
                },
              ],
            },
          },
        },
      },
      []
    );
    expect(matchAssetByHash(b, sha256)).toBeNull();
    const out = await unpackTheme(b, zip);
    expect(matchAssetByHash(b, sha256)).not.toBeNull();
    expect(out.theme.presetFiles).toBeUndefined();
  });

  it('refuses what is not a theme file', async () => {
    await expect(unpackTheme(b, strToU8('nope'))).rejects.toThrow(
      'not_a_theme'
    );
    await expect(
      unpackTheme(b, zipSync({ 'theme.json': strToU8('{"format":"x"}') }))
    ).rejects.toThrow('not_a_theme');
  });

  it('carries the files the theme owns, a Live2D model as its folder', async () => {
    const png = materializeAsset(
      a,
      'icon.png',
      'image/png',
      PNG.toString('base64')
    ).assetFileId;
    const model = live2dModel(a, 'kira');
    const zip = await packTheme(
      a,
      { name: 'Kit', sourceId: 'kit', assets: [png, model, 'gone'] },
      [png, model]
    );
    const entries = unzipSync(zip);
    const json = JSON.parse(Buffer.from(entries['theme.json']).toString());
    expect(json.assets).toEqual([png, model]);
    const l2d = json.files.find((f: { id: string }) => f.id === model);
    expect(l2d).toMatchObject({
      manifest: 'kira.model3.json',
      mime: 'application/x-live2d-model',
    });
    expect(
      Object.keys(entries)
        .filter((k) => k.startsWith(l2d.path))
        .sort()
    ).toEqual([`${l2d.path}kira.model3.json`, `${l2d.path}tex/skin.png`]);

    const out = await unpackTheme(b, zip);
    expect(out.theme.assets).toEqual([png, model]);
    const row = getDb()
      .prepare(
        'SELECT stored_path, mime_type, project_id FROM asset_files WHERE id = ?'
      )
      .get(out.assets[model]) as {
      stored_path: string;
      mime_type: string;
      project_id: string;
    };
    expect(row.project_id).toBe(b);
    expect(row.mime_type).toBe('application/x-live2d-model');
    expect(row.stored_path).toMatch(
      new RegExp(`^/uploads/${b}/live2d/[^/]+/kira\\.model3\\.json$`)
    );
    expect(
      existsSync(
        join(dirname(resolveAbsPath(row.stored_path)), 'tex', 'skin.png')
      )
    ).toBe(true);
  });

  it('does not take a file away from another theme on import', async () => {
    const png = materializeAsset(
      a,
      'icon.png',
      'image/png',
      PNG.toString('base64')
    ).assetFileId;
    const zip = await packTheme(
      a,
      { name: 'Kit', sourceId: 'kit', assets: [png] },
      [png]
    );
    // b already has the same file, owned by another theme.
    const mine = materializeAsset(
      b,
      'mine.png',
      'image/png',
      PNG.toString('base64')
    ).assetFileId;
    ownTheme(b, 'other', 'other-src', [mine]);
    const first = (await unpackTheme(b, zip)).assets[png];
    expect(first).not.toBe(mine); // a separate copy
    // The theme updated in place (same source) reuses its own file.
    ownTheme(b, 'kit-here', 'kit', [first]);
    expect((await unpackTheme(b, zip)).assets[png]).toBe(first);
    // A file in no theme is reused.
    const zip2 = await packTheme(
      a,
      { name: 'Kit2', sourceId: 'kit2', assets: [png] },
      [png]
    );
    getDb().prepare('DELETE FROM themes WHERE project_id = ?').run(b);
    expect([mine, first]).toContain((await unpackTheme(b, zip2)).assets[png]);
  });
});
