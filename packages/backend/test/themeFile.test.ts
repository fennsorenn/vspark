/**
 * Theme files (themes plan phase 6): a zip of `theme.json` and the files its
 * image values use; reading one writes its files into the project's assets
 * (an identical file already there is reused).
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

  it('packs theme.json with its files and reads them into another project', () => {
    const { assetFileId } = materializeAsset(
      a,
      'wood.png',
      'image/png',
      PNG.toString('base64')
    );
    const zip = packTheme(a, { name: 'Cozy', sourceId: 's', looks: [] }, [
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

    const out = unpackTheme(b, zip);
    const newId = out.assets[assetFileId];
    expect(newId).toBeTruthy();
    expect(newId).not.toBe(assetFileId);
    const row = getDb()
      .prepare('SELECT project_id FROM asset_files WHERE id = ?')
      .get(newId) as { project_id: string };
    expect(row.project_id).toBe(b);
    // Read again: the same file is reused.
    expect(unpackTheme(b, zip).assets[assetFileId]).toBe(newId);
  });

  it('carries the files of its presets, found again by hash', () => {
    const { storedPath } = materializeAsset(
      a,
      'logo.png',
      'image/png',
      PNG.toString('base64')
    );
    const sha256 = hashBuffer(PNG);
    const zip = packTheme(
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
    const out = unpackTheme(b, zip);
    expect(matchAssetByHash(b, sha256)).not.toBeNull();
    expect(out.theme.presetFiles).toBeUndefined();
  });

  it('refuses what is not a theme file', () => {
    expect(() => unpackTheme(b, strToU8('nope'))).toThrow('not_a_theme');
    expect(() =>
      unpackTheme(b, zipSync({ 'theme.json': strToU8('{"format":"x"}') }))
    ).toThrow('not_a_theme');
  });
});
