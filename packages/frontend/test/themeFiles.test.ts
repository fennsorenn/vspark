/**
 * Theme files (themes plan phase 6): what a theme's file holds, and what
 * reading one changes — a new theme, or the same theme updated in place
 * (matched by source id), its looks matched by theirs.
 */
import { describe, it, expect } from 'vitest';
import type { Look, Theme } from '@vspark/shared/looks';
import {
  planThemeImport,
  themeFileOf,
  type ThemeFileBody,
} from '../src/mesh/themeFiles';

const theme = (over: Partial<Theme> = {}): Theme => ({
  id: 't1',
  projectId: 'p',
  name: 'Cozy',
  sourceId: '',
  version: '',
  order: 'a',
  own: false,
  vars: {
    accent: { type: 'color', default: '#f80' },
    wood: { type: 'image', default: 'asset-1' },
    gone: null,
  },
  defaults: { frame: 'l1', image_frame: null, chat: '' },
  presets: { p1: { name: 'Badge', rootKind: 'compose_layer', payload: {} } },
  ...over,
});

const look = (over: Partial<Look> = {}): Look => ({
  id: 'l1',
  themeId: 't1',
  kind: 'frame',
  name: 'Wood',
  template: '',
  css: ':scope { border: 2px solid var(--accent); }',
  vars: { accent: { type: 'color', ref: 'accent' } },
  order: 'a',
  ...over,
});

let n = 0;
const ids = () => `new-${++n}`;

describe('theme files', () => {
  it('a theme file: source ids, live values, the files it uses', () => {
    const { body, assetIds } = themeFileOf(theme(), [
      look(),
      look({
        id: 'l2',
        order: 'b',
        vars: { bg: { type: 'image', value: 'asset-2' } },
      }),
      look({ id: 'other', themeId: 't2' }),
    ]);
    expect(body.sourceId).toBe('t1');
    expect(body.version).toBe('1');
    expect(Object.keys(body.vars)).toEqual(['accent', 'wood']);
    expect(body.looks.map((l) => l.sourceId)).toEqual(['l1', 'l2']);
    expect(body.defaults).toEqual({ frame: 'l1', image_frame: null, chat: '' });
    expect(Object.keys(body.presets)).toEqual(['p1']);
    expect(assetIds.sort()).toEqual(['asset-1', 'asset-2']);
  });

  it('reading into another project: a new theme, ids and files remapped', () => {
    const { body } = themeFileOf(theme(), [look()]);
    const plan = planThemeImport(body, { 'asset-1': 'mine-1' }, [], [], ids);
    expect(plan.existing).toBeNull();
    const lookId = plan.looks[0].id;
    expect(plan.looks[0]).toMatchObject({ create: true });
    expect(plan.looks[0].look.sourceId).toBe('l1');
    expect(plan.theme.defaults.frame).toBe(lookId);
    expect(plan.theme.sourceId).toBe('t1');
    expect(plan.theme.vars.wood).toMatchObject({ default: 'mine-1' });
    expect(plan.removed).toEqual([]);
  });

  it('a newer version of a theme the project has: updated in place', () => {
    const installed = theme({ id: 'mine', sourceId: 'src', version: '1' });
    const kept = look({ id: 'k', themeId: 'mine', sourceId: 'a' });
    const dropped = look({ id: 'd', themeId: 'mine', sourceId: 'b' });
    const file: ThemeFileBody = {
      sourceId: 'src',
      version: '2',
      name: 'Cozy 2',
      vars: { accent: { type: 'color', default: '#0f0' } },
      defaults: { frame: 'c' },
      looks: [
        {
          sourceId: 'a',
          kind: 'frame',
          name: 'Kept',
          template: '',
          css: '',
          vars: {},
        },
        {
          sourceId: 'c',
          kind: 'frame',
          name: 'New',
          template: '',
          css: '',
          vars: {},
        },
      ],
      presets: {},
    };
    const plan = planThemeImport(file, {}, [installed], [kept, dropped], ids);
    expect(plan.existing?.id).toBe('mine');
    expect(plan.themeId).toBe('mine');
    expect(plan.looks.map((l) => [l.id === 'k', l.create])).toEqual([
      [true, false],
      [false, true],
    ]);
    // What the new version no longer has is written as removed.
    expect(plan.looks[0].look.vars).toEqual({ accent: null });
    expect(plan.theme.vars).toMatchObject({ wood: null, gone: null });
    expect(plan.theme.defaults).toEqual({
      frame: plan.looks[1].id,
      image_frame: null,
      chat: null,
    });
    expect(plan.theme.presets).toEqual({ p1: null });
    expect(plan.removed).toEqual(['d']);
  });

  it('an exported own theme read back into its project updates it', () => {
    const own = theme({ id: 'own', own: true });
    const { body } = themeFileOf(own, [look({ themeId: 'own' })]);
    const plan = planThemeImport(
      body,
      {},
      [own],
      [look({ themeId: 'own' })],
      ids
    );
    expect(plan.existing?.id).toBe('own');
    expect(plan.looks[0]).toMatchObject({ id: 'l1', create: false });
  });

  it('presets name the theme looks by source id in the file, new ids on import', () => {
    const payload = {
      format: 'vspark.preset.v2',
      composeLayers: [
        { presetId: 'a', config: { look: { id: 'l1', vars: { title: 'x' } } } },
        { presetId: 'b', config: { frame: { id: 'builtin:frame.solid' } } },
      ],
    };
    const mine = look({ sourceId: 'src-1' });
    const { body } = themeFileOf(
      theme({
        presets: { p1: { name: 'Scene', rootKind: 'compose_layer', payload } },
      }),
      [mine]
    );
    const filed = body.presets.p1.payload as typeof payload;
    expect(filed.composeLayers[0].config.look?.id).toBe('src-1');
    expect(filed.composeLayers[1].config.frame?.id).toBe('builtin:frame.solid');

    const plan = planThemeImport(body, {}, [], [], ids);
    const read = plan.theme.presets.p1!.payload as typeof payload;
    expect(read.composeLayers[0].config.look?.id).toBe(plan.looks[0].id);
    expect(read.composeLayers[0].config.look?.vars).toEqual({ title: 'x' });
    expect(read.composeLayers[0].presetId).toBe('a');
  });
});
