/**
 * `library_command` (theme assets plan): copy a project file as a separate
 * asset (a Live2D model's whole folder too), and a project preset from a
 * payload.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { makeTestApp } from './helpers/testApp.js';
import { getDb } from '../src/db/index.js';
import { materializeAsset, resolveAbsPath } from '../src/presets/assets.js';
import { runLibraryCommand } from '../src/mesh/libraryCommands.js';
import { live2dModel } from './helpers/themeAssets.js';

const row = (id: string) =>
  getDb().prepare('SELECT * FROM asset_files WHERE id = ?').get(id) as Record<
    string,
    string
  >;

describe('library commands', () => {
  let app: Express;
  let p: string;
  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    p = (await request(app).post('/api/projects').send({ name: 'P' })).body.data
      .id as string;
  });

  it('copies a file as a separate asset', () => {
    const { assetFileId } = materializeAsset(
      p,
      'icon.svg',
      'image/svg+xml',
      Buffer.from('<svg/>').toString('base64')
    );
    const out = runLibraryCommand({
      action: 'copy_asset',
      projectId: p,
      assetId: assetFileId,
    });
    expect(out.ok).toBe(true);
    const a = row(assetFileId);
    const c = row(out.newId!);
    expect(c.stored_path).not.toBe(a.stored_path);
    expect(c.original_name).toBe('icon.svg');
    expect(c.hash).toBe(a.hash);
    expect(readFileSync(resolveAbsPath(c.stored_path), 'utf8')).toBe('<svg/>');
  });

  it('copies a Live2D model with its folder', () => {
    const id = live2dModel(p, 'kira');
    const out = runLibraryCommand({
      action: 'copy_asset',
      projectId: p,
      assetId: id,
    });
    const c = row(out.newId!);
    expect(c.stored_path).toMatch(
      new RegExp(`^/uploads/${p}/live2d/kira_2/kira\\.model3\\.json$`)
    );
    expect(
      existsSync(
        join(dirname(resolveAbsPath(c.stored_path)), 'tex', 'skin.png')
      )
    ).toBe(true);
  });

  it('copies several files under chosen ids, and deletes them again', () => {
    const svg = (n: string) =>
      materializeAsset(
        p,
        `${n}.svg`,
        'image/svg+xml',
        Buffer.from(`<svg id="${n}"/>`).toString('base64')
      ).assetFileId;
    const a = svg('a');
    const kira = live2dModel(p, 'kira');
    const out = runLibraryCommand({
      action: 'copy_assets',
      projectId: p,
      copies: [
        { from: a, id: 'copy-a' },
        { from: kira, id: 'copy-k' },
      ],
    });
    expect(out).toMatchObject({ ok: true, newIds: ['copy-a', 'copy-k'] });
    const fileA = resolveAbsPath(row('copy-a').stored_path);
    const dirK = dirname(resolveAbsPath(row('copy-k').stored_path));
    expect(existsSync(fileA)).toBe(true);
    expect(existsSync(join(dirK, 'tex', 'skin.png'))).toBe(true);

    expect(
      runLibraryCommand({
        action: 'delete_assets',
        projectId: p,
        assetIds: ['copy-a', 'copy-k'],
      }).ok
    ).toBe(true);
    expect(row('copy-a')).toBeUndefined();
    expect(row('copy-k')).toBeUndefined();
    expect(existsSync(fileA)).toBe(false);
    expect(existsSync(dirK)).toBe(false);
    // The originals stay.
    expect(existsSync(resolveAbsPath(row(a).stored_path))).toBe(true);
    expect(existsSync(resolveAbsPath(row(kira).stored_path))).toBe(true);
  });

  it('copies all or nothing, and never over an existing id', () => {
    const a = materializeAsset(
      p,
      'a.svg',
      'image/svg+xml',
      Buffer.from('<svg/>').toString('base64')
    ).assetFileId;
    const out = runLibraryCommand({
      action: 'copy_assets',
      projectId: p,
      copies: [
        { from: a, id: 'c1' },
        { from: 'nope', id: 'c2' },
      ],
    });
    expect(out).toMatchObject({ ok: false, error: 'not_found' });
    expect(row('c1')).toBeUndefined();
    expect(
      runLibraryCommand({
        action: 'copy_assets',
        projectId: p,
        copies: [{ from: a, id: a }],
      })
    ).toMatchObject({ ok: false, error: 'id_taken' });
  });

  it('refuses unknown files and projects', () => {
    expect(
      runLibraryCommand({ action: 'copy_asset', projectId: p, assetId: 'nope' })
    ).toMatchObject({ ok: false, error: 'not_found' });
    expect(
      runLibraryCommand({
        action: 'copy_asset',
        projectId: 'nope',
        assetId: 'x',
      })
    ).toMatchObject({ ok: false, error: 'not_found' });
  });

  it('creates a project preset from a payload', async () => {
    const payload = {
      format: 'vspark.preset.v2',
      rootKind: 'compose_layer',
      layers: [],
    };
    const out = runLibraryCommand({
      action: 'create_preset',
      projectId: p,
      name: 'Badge',
      description: 'd',
      rootKind: 'compose_layer',
      payload,
    });
    expect(out.ok).toBe(true);
    const got = (await request(app).get(`/api/presets/${out.newId}`)).body.data;
    expect(got).toMatchObject({
      name: 'Badge',
      description: 'd',
      rootKind: 'compose_layer',
      payload,
    });
    expect(
      runLibraryCommand({
        action: 'create_preset',
        projectId: p,
        name: 'x',
        rootKind: 'bad',
        payload,
      })
    ).toMatchObject({ ok: false });
  });
});
