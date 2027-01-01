/**
 * Theme assets (plan: dev-notes/plans/theme-assets.md): which theme owns a
 * file, the sections the libraries list, moving a file between themes, the
 * files a theme file carries, and what a theme's deletion finds in use.
 */
import { describe, it, expect } from 'vitest';
import type { Theme } from '@vspark/shared/looks';
import {
  assetOwners,
  assetUses,
  moveAsset,
  pickerGroups,
  placePreset,
  sectionsOf,
  themeContents,
} from '../src/mesh/themeAssets';
import { planThemeImport, themeFileOf } from '../src/mesh/themeFiles';
import { seedEditor, testPeer } from './helpers/mesh';
import type { AssetFile } from '../src/api/client';
import { typedCollection } from '@vspark/shared/models';

const theme = (
  id: string,
  order: string,
  over: Partial<Theme> = {}
): Theme => ({
  id,
  projectId: 'p',
  name: id.toUpperCase(),
  sourceId: '',
  version: '',
  order,
  own: false,
  vars: {},
  defaults: {},
  ...over,
});

const file = (id: string): AssetFile =>
  ({ id, name: `${id}.svg`, url: `/uploads/p/images/${id}.svg` }) as AssetFile;

const themeDoc = (id: string) =>
  typedCollection<Theme>(testPeer(), 'theme').get(id)!;

describe('theme assets', () => {
  it('owners: a file belongs to the first theme that lists it', () => {
    const owners = assetOwners([
      theme('a', 'a0', { assets: { x: true, y: null } }),
      theme('b', 'a1', { assets: { x: true, z: true } }),
    ]);
    expect([...owners]).toEqual([
      ['x', 'a'],
      ['z', 'b'],
    ]);
  });

  it('pickers: the project own files first, then each theme with files, in theme order', () => {
    const themes = [
      theme('a', 'a0', { assets: { y: true } }),
      theme('b', 'a1'),
      theme('c', 'a2', { assets: { x: true } }),
    ];
    const out = pickerGroups([file('x'), file('y'), file('w')], themes);
    expect(
      out.map((s) => [s.theme?.id ?? null, s.items.map((f) => f.id)])
    ).toEqual([
      [null, ['w']],
      ['a', ['y']],
      ['c', ['x']],
    ]);
  });

  it('sections: themes with items in theme order, the edited theme, then the project', () => {
    const themes = [theme('a', 'a0'), theme('b', 'a1'), theme('c', 'a2')];
    const owner: Record<string, string> = { x: 'b', y: 'b', z: 'gone' };
    const out = sectionsOf(['x', 'y', 'z', 'w'], (i) => owner[i], themes, 'c');
    expect(out.map((s) => [s.theme?.id ?? null, s.items])).toEqual([
      ['b', ['x', 'y']],
      ['c', []],
      // A file of a theme that is gone counts as the project's.
      [null, ['z', 'w']],
    ]);
  });

  it('moving a file: to a theme, between themes, back to the project', () => {
    seedEditor({
      projectId: 'p',
      themes: [theme('a', 'a0'), theme('b', 'a1')],
    });
    moveAsset('x', 'a');
    expect(themeDoc('a').assets).toEqual({ x: true });
    moveAsset('x', 'b');
    expect(themeDoc('a').assets?.x).toBeNull();
    expect(themeDoc('b').assets?.x).toBe(true);
    moveAsset('x', null);
    expect(themeDoc('b').assets?.x).toBeNull();
  });

  it('moving a preset between themes; copying keeps the original', async () => {
    const p = {
      name: 'Badge',
      rootKind: 'compose_layer' as const,
      payload: { x: 1 },
    };
    seedEditor({
      projectId: 'p',
      themes: [theme('a', 'a0', { presets: { k: p } }), theme('b', 'a1')],
    });
    await placePreset({ kind: 'theme', themeId: 'a', key: 'k' }, 'b', true);
    expect(themeDoc('a').presets?.k).toEqual(p);
    expect(Object.values(themeDoc('b').presets ?? {})).toEqual([p]);
    await placePreset({ kind: 'theme', themeId: 'a', key: 'k' }, 'b', false);
    expect(themeDoc('a').presets?.k).toBeNull();
    expect(Object.values(themeDoc('b').presets ?? {}).filter(Boolean)).toEqual([
      p,
      p,
    ]);
  });

  it('a theme file carries the files the theme owns, and reading it owns them again', () => {
    const t = theme('a', 'a0', { assets: { x: true, y: null } });
    const { body, assetIds } = themeFileOf(t, []);
    expect(body.assets).toEqual(['x']);
    expect(assetIds).toContain('x');
    const plan = planThemeImport(body, { x: 'x2' }, [], []);
    expect(plan.theme.assets).toEqual({ x2: true });
    // Updating the theme in place: a file the new version no longer owns
    // goes back to the project.
    const here = theme('here', 'a0', { sourceId: 'a', assets: { old: true } });
    const upd = planThemeImport(body, { x: 'x2' }, [here], []);
    expect(upd.theme.assets).toEqual({ x2: true, old: null });
  });

  it('deleting a theme: what it owns, and where its files are still used', () => {
    const t = theme('a', 'a0', {
      assets: { x: true },
      presets: {
        k: {
          name: 'P',
          rootKind: 'compose_layer',
          payload: { path: '/uploads/p/images/y.svg' },
        },
      },
    });
    seedEditor({
      projectId: 'p',
      themes: [t],
      composeLayers: [
        {
          id: 'L',
          kind: 'image',
          name: 'Heart',
          parentId: null,
          rootComposeSceneId: 'S',
          assetId: 'x',
          config: {},
        },
      ],
    });
    const c = themeContents(t, [file('x'), file('y')]);
    expect(c.assets.map((a) => a.id)).toEqual(['x']);
    expect(c.presets.map(([k]) => k)).toEqual(['k']);
    expect(assetUses(file('x'), 'a').map((u) => u.name)).toEqual(['Heart']);
    // The theme's own list of files does not count; the theme being deleted
    // (its presets) does not either.
    expect(assetUses(file('y'), 'a')).toEqual([]);
    expect(assetUses(file('y')).map((u) => u.rtype)).toEqual(['theme']);
  });
});
