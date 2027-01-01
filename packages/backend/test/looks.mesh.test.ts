/**
 * Themes and looks (migration 059, @vspark/shared/looks): persisted mesh
 * documents of a project, a look hanging off its theme; and frame layers from
 * before looks converted to a look reference (migration 060), widgets too
 * (migration 061).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';
import { getMeshCollection, getMeshPeer } from '../src/mesh/index.js';
import { getDb } from '../src/db/index.js';
import migrate060 from '../src/db/migrations/060_frame_looks.js';
import migrate061 from '../src/db/migrations/061_widget_looks.js';
import { GOAL_LOOKS, writeCssVar } from '@vspark/shared/composites';
import { putDoc, removeTree } from './helpers/mesh.js';

describe('theme / look documents', () => {
  let app: Express;
  let projectId: string;
  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    projectId = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data.id as string;
  });
  const row = (table: string, id: string) =>
    getDb().prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;

  it('persists a theme and its looks, JSON fields included', () => {
    putDoc(getMeshCollection('theme')!, {
      id: 't1',
      projectId,
      name: 'Cozy',
      sourceId: 'cozy',
      version: '1.0.0',
      order: 'a0',
      own: false,
      vars: { accent: { type: 'color', default: '#ff8800' } },
      defaults: { frame: 'l1', video: null },
      assets: { a1: true },
    });
    putDoc(getMeshCollection('look')!, {
      id: 'l1',
      projectId,
      themeId: 't1',
      kind: 'frame',
      name: 'Wood',
      template: '',
      css: ':scope { border: 4px solid var(--color); }',
      vars: { color: { type: 'color', ref: 'accent' } },
      order: 'a0',
    });
    expect(row('themes', 't1')).toMatchObject({
      name: 'Cozy',
      source_id: 'cozy',
      sort_key: 'a0',
      own: 0,
    });
    expect(JSON.parse(row('themes', 't1')!.defaults as string)).toEqual({
      frame: 'l1',
      video: null,
    });
    expect(row('looks', 'l1')).toMatchObject({
      theme_id: 't1',
      kind: 'frame',
      name: 'Wood',
    });
    expect(JSON.parse(row('looks', 'l1')!.vars as string)).toEqual({
      color: { type: 'color', ref: 'accent' },
    });

    // The files the theme owns (theme assets plan).
    expect(JSON.parse(row('themes', 't1')!.assets as string)).toEqual({
      a1: true,
    });
    getMeshCollection('theme')!.set('t1', 'assets.a2', true);
    getMeshCollection('theme')!.set('t1', 'assets.a1', null);
    expect(JSON.parse(row('themes', 't1')!.assets as string)).toEqual({
      a1: null,
      a2: true,
    });

    getMeshCollection('look')!.set('l1', 'vars.color.value', '#000000');
    expect(JSON.parse(row('looks', 'l1')!.vars as string).color.value).toBe(
      '#000000'
    );

    // The frame a look names (migration 064): none stored is no preference.
    expect(row('looks', 'l1')!.frame).toBeNull();
    getMeshCollection('look')!.set('l1', 'frame', {
      look: 'f1',
      vars: { title: 'Now playing' },
    });
    expect(JSON.parse(row('looks', 'l1')!.frame as string)).toEqual({
      look: 'f1',
      vars: { title: 'Now playing' },
    });
    getMeshCollection('look')!.set('l1', 'frame.vars.title', null);
    expect(JSON.parse(row('looks', 'l1')!.frame as string)).toEqual({
      look: 'f1',
      vars: { title: null },
    });
    getMeshCollection('look')!.set('l1', 'frame', null);
    expect(row('looks', 'l1')!.frame).toBeNull();
  });

  it('removing a theme removes its looks', () => {
    putDoc(getMeshCollection('theme')!, {
      id: 't2',
      projectId,
      name: 'X',
      sourceId: '',
      version: '',
      order: 'a0',
      own: true,
      vars: {},
      defaults: {},
    });
    putDoc(getMeshCollection('look')!, {
      id: 'l2',
      projectId,
      themeId: 't2',
      kind: 'frame',
      name: 'A',
      template: '',
      css: '',
      vars: {},
      order: 'a0',
    });
    removeTree(getMeshPeer()!, 't2');
    expect(getMeshCollection('look')!.get('l2')).toBeUndefined();
    expect(row('themes', 't2')).toBeUndefined();
    expect(row('looks', 'l2')).toBeUndefined();
  });
});

describe('migration 060: frames refer to a look', () => {
  let app: Express;
  let sceneId: string;
  let projectId: string;
  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    projectId = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data.id as string;
    sceneId = (
      await request(app)
        .post(`/api/projects/${projectId}/compose-scenes`)
        .send({ name: 'S' })
    ).body.data.id as string;
  });
  const frame = async (config: object, assetId?: string) => {
    const id = (
      await request(app)
        .post(`/api/compose-scenes/${sceneId}/layers`)
        .send({ name: 'F', kind: 'frame', config })
    ).body.data.id as string;
    if (assetId)
      getDb()
        .prepare('UPDATE compose_layers SET asset_id = ? WHERE id = ?')
        .run(assetId, id);
    return id;
  };
  const read = (id: string) => {
    const r = getDb()
      .prepare('SELECT config, asset_id FROM compose_layers WHERE id = ?')
      .get(id) as { config: string; asset_id: string | null };
    return {
      config: JSON.parse(r.config) as Record<string, unknown>,
      assetId: r.asset_id,
    };
  };

  it('converts styles, custom CSS and image frames; leaves new ones', async () => {
    const asset = (
      await request(app)
        .post(`/api/projects/${projectId}/assets`)
        .send({ name: 'b.png', mimeType: 'image/png', data: 'AA==' })
    ).body.data.id as string;
    const a = await frame({
      mode: 'css',
      style: 'glow',
      color: '#00ff00',
      thickness: 5,
    });
    const b = await frame({ style: 'custom', css: 'border: 2px solid red' });
    const c = await frame({ mode: 'image', width: 20, fill: true }, asset);
    const d = await frame({ look: { id: 'builtin:frame.solid', vars: {} } });
    migrate060(getDb());
    expect(read(a).config).toEqual({
      look: {
        id: 'builtin:frame.glow',
        vars: { color: '#00ff00', thickness: '5px' },
      },
    });
    expect(read(b).config.look).toEqual({ id: null, vars: {} });
    expect(read(b).config.css).toContain('border: 2px solid red');
    expect(read(c)).toEqual({
      config: {
        look: {
          id: 'builtin:frame.image',
          vars: { image: asset, width: '20px', fill: true },
        },
      },
      assetId: null,
    });
    expect(read(d).config).toEqual({
      look: { id: 'builtin:frame.solid', vars: {} },
    });
  });
});

describe('migration 061: widgets refer to a look', () => {
  let app: Express;
  let sceneId: string;
  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    const projectId = (
      await request(app).post('/api/projects').send({ name: 'P' })
    ).body.data.id as string;
    sceneId = (
      await request(app)
        .post(`/api/projects/${projectId}/compose-scenes`)
        .send({ name: 'S' })
    ).body.data.id as string;
  });
  /** A goal widget whose panel is the root itself, with `css` as its code. */
  const widget = async (template: string, css: string) => {
    const id = (
      await request(app)
        .post(`/api/compose-scenes/${sceneId}/layers`)
        .send({ name: 'Goal', kind: 'feed', config: {} })
    ).body.data.id as string;
    getDb()
      .prepare('UPDATE compose_layers SET config = ? WHERE id = ?')
      .run(
        JSON.stringify({
          template,
          css,
          composite: { type: 'goal', parts: { panel: id } },
        }),
        id
      );
    return id;
  };
  const config = (id: string) =>
    JSON.parse(
      (
        getDb()
          .prepare('SELECT config FROM compose_layers WHERE id = ?')
          .get(id) as { config: string }
      ).config
    ) as Record<string, unknown>;

  it('a built-in look: its id, the changed values, the code cleared', async () => {
    const p = GOAL_LOOKS[1];
    const id = await widget(
      p.template,
      writeCssVar(p.css, '--w-accent', '#abcdef')
    );
    migrate061(getDb());
    expect(config(id)).toMatchObject({
      look: { id: `builtin:goal.${p.id}`, vars: { 'w-accent': '#abcdef' } },
      template: '',
      css: '',
    });
  });

  it('custom code stays, its values become its own; runs once', async () => {
    const id = await widget(
      '<b>${current}</b>',
      'b { --w-color: #ff0000; color: var(--w-color); }'
    );
    migrate061(getDb());
    const c = config(id);
    expect(c.look).toMatchObject({ id: null, vars: { 'w-color': '#ff0000' } });
    expect(c.css).toBe('b { color: var(--w-color); }');
    migrate061(getDb());
    expect(config(id)).toEqual(c);
  });
});
