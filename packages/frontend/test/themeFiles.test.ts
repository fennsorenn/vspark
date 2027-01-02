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
import { asDoc } from '../../shared/test/helpers/docs';

const theme = (over: Partial<Theme> = {}): Theme =>
  asDoc('theme', {
    id: 't1',
    projectId: 'p',
    name: 'Cozy',
    sourceId: '',
    version: '',
    own: false,
    vars: {
      font: { type: 'font', default: 'serif' },
      wood: { type: 'image', default: 'asset-1' },
      gone: null,
    },
    defaults: { frame: 'l1', image_frame: null, chat: '' },
    presets: { p1: { name: 'Badge', rootKind: 'compose_layer', payload: {} } },
    ...over,
  });

const look = (over: Partial<Look> = {}): Look =>
  asDoc('look', {
    id: 'l1',
    themeId: 't1',
    kind: 'frame',
    name: 'Wood',
    template: '',
    css: ':scope { border: 2px solid var(--accent); }',
    vars: { accent: { type: 'color', ref: 'accent' } },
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
        vars: { bg: { type: 'image', value: 'asset-2' } },
      }),
      look({ id: 'other', themeId: 't2' }),
    ]);
    expect(body.sourceId).toBe('t1');
    expect(body.version).toBe('1');
    expect(Object.keys(body.vars)).toEqual(['font', 'wood']);
    expect(body.looks.map((l) => l.sourceId)).toEqual(['l1', 'l2']);
    expect(body.defaults).toEqual({ frame: 'l1', image_frame: null, chat: '' });
    expect(Object.keys(body.presets)).toEqual(['p1']);
    expect(assetIds.sort()).toEqual(['asset-1', 'asset-2']);
  });

  it('keeps the looks in order; a file from before 0.4 sorts by its keys', () => {
    const looks = ['z', 'a', 'm'].map((id) => look({ id, name: id }));
    const { body } = themeFileOf(theme(), looks);
    expect(body.looks.map((l) => l.sourceId)).toEqual(['z', 'a', 'm']);
    const names = (b: ThemeFileBody) =>
      planThemeImport(b, {}, [], [], ids).looks.map((l) => l.look.name);
    expect(names(body)).toEqual(['z', 'a', 'm']);
    // Byte by byte: 'V' comes before 'k'.
    const keys = ['k', 'V', 'z'];
    const old = {
      ...body,
      looks: body.looks.map((l, i) => ({ ...l, order: keys[i] })),
    };
    expect(names(old)).toEqual(['a', 'z', 'm']);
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
      vars: { font: { type: 'font', default: 'serif' } },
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
    expect(plan.theme.vars.font).toMatchObject({ default: 'serif' });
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

  it("a look's frame goes by source id in the file and comes back by id", () => {
    const panel = look({ id: 'l1', sourceId: 'kf-panel' });
    const np = look({
      id: 'l2',
      kind: 'spotify_now_playing',
      sourceId: 'kf-np',
      frame: { look: 'l1', vars: { title: 'Now playing', gone: null } },
    });
    const bare = look({
      id: 'l3',
      kind: 'spotify_cover',
      frame: { look: null },
    });
    const { body } = themeFileOf(theme(), [panel, np, bare]);
    expect(body.looks[1]!.frame).toEqual({
      look: 'kf-panel',
      vars: { title: 'Now playing' },
    });
    expect(body.looks[2]!.frame).toEqual({ look: null });
    expect(body.looks[0]!.frame).toBeUndefined();

    const plan = planThemeImport(body, {}, [], [], ids);
    const panelId = plan.looks[0]!.id;
    expect(plan.looks[1]!.look.frame).toEqual({
      look: panelId,
      vars: { title: 'Now playing' },
    });
    expect(plan.looks[2]!.look.frame).toEqual({ look: null, vars: {} });
    expect(plan.looks[0]!.look.frame).toBeNull();

    // An update drops a value the file no longer has.
    const have: Look[] = plan.looks.map((l) =>
      asDoc('look', { ...l.look, id: l.id, themeId: plan.themeId })
    );
    const next = structuredClone(body);
    next.looks[1]!.frame = { look: 'kf-panel' };
    const upd = planThemeImport(
      next,
      {},
      [theme({ id: plan.themeId, sourceId: body.sourceId })],
      have,
      ids
    );
    expect(upd.looks[1]!.look.frame).toEqual({
      look: panelId,
      vars: { title: null },
    });
  });

  it('a file from before colour sets: its colours become the default set', () => {
    const { body } = themeFileOf(
      theme({ vars: { accent: { type: 'color', default: '#f80' } } }),
      [look()]
    );
    const plan = planThemeImport(body, {}, [], [], ids);
    const set = plan.looks.find((l) => l.look.kind === 'colours')!;
    expect(set.look.vars.accent).toMatchObject({ default: '#f80' });
    expect(plan.theme.vars.accent).toBeUndefined();
    expect(plan.theme.defaults.colours).toBe(set.id);
    expect(plan.theme.defaults.colours_fallback).toBe(set.id);
  });

  it('a look’s colour set goes by source id in the file and comes back by id', () => {
    const set = look({ id: 'cs', kind: 'colours', vars: {} });
    const { body } = themeFileOf(theme({ defaults: { colours: 'cs' } }), [
      set,
      look({ colours: 'cs' }),
    ]);
    expect(body.looks.find((l) => l.sourceId === 'l1')!.colours).toBe('cs');
    const plan = planThemeImport(body, {}, [], [], ids);
    const setId = plan.looks.find((l) => l.look.sourceId === 'cs')!.id;
    expect(plan.looks.find((l) => l.look.sourceId === 'l1')!.look.colours).toBe(
      setId
    );
  });
});
