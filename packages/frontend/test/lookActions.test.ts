/**
 * The Looks dock's actions (mesh/looks.ts, mesh/lookActions.ts): new themes go
 * on top, the list reorders, an element's look is saved as a new look in the
 * project's own theme, and removing looks still in use either keeps what the
 * elements show as their own code or switches them to the next default.
 */
import { describe, it, expect } from 'vitest';
import { FRAME_LOOK_IDS, type Theme } from '@vspark/shared/looks';
import {
  createTheme,
  ensureOwnTheme,
  looksNow,
  moveTheme,
  themesNow,
} from '../src/mesh/looks';
import {
  builtinLooksOf,
  elementsUsingLooks,
  removeLooksWithUses,
  saveAsLook,
} from '../src/mesh/lookActions';
import { seedEditor, testPeer } from './helpers/mesh';

const theme = (id: string, order: string, extra: Partial<Theme> = {}) => ({
  id,
  name: id,
  sourceId: '',
  version: '',
  order,
  own: false,
  vars: {},
  defaults: {},
  ...extra,
});
const frame = (id: string, look: object, config: object = {}) => ({
  id,
  kind: 'frame',
  name: `Frame ${id}`,
  parentId: null,
  rootComposeSceneId: 'S',
  config: { look, ...config },
});
const cfg = (id: string) =>
  testPeer()
    .collection<{
      id: string;
      config: Record<string, unknown>;
    }>('compose_layer')
    .get(id)!.config;

describe('theme list', () => {
  it('a new theme goes on top; moving reorders', async () => {
    seedEditor({ themes: [theme('a', 'a0'), theme('b', 'a1')] });
    const c = await createTheme('C');
    expect(themesNow().map((t) => t.id)).toEqual([c.id, 'a', 'b']);
    moveTheme(c.id, 2);
    expect(themesNow().map((t) => t.id)).toEqual(['a', 'b', c.id]);
    moveTheme('b', 0);
    expect(themesNow().map((t) => t.id)).toEqual(['b', 'a', c.id]);
  });

  it('the own theme is made once', async () => {
    seedEditor({ themes: [] });
    const a = await ensureOwnTheme('My looks');
    const b = await ensureOwnTheme('My looks');
    expect(a.id).toBe(b.id);
    expect(a.own).toBe(true);
  });
});

describe('save as look', () => {
  it('copies the look with the element’s values as the look’s own', async () => {
    seedEditor({ themes: [], looks: [] });
    const id = await saveAsLook({
      kind: 'frame',
      name: 'Guest',
      ref: { id: FRAME_LOOK_IDS.solid, vars: { color: '#ff0000' } },
      own: {},
      ownThemeName: 'My looks',
    });
    const look = looksNow().find((l) => l.id === id)!;
    expect(look.name).toBe('Guest');
    expect(look.css).toContain('var(--color)');
    expect(look.vars.color).toMatchObject({ value: '#ff0000', ref: 'border' });
    expect(themesNow().find((t) => t.id === look.themeId)?.own).toBe(true);
  });

  it('from Custom code: its code and declarations', async () => {
    seedEditor({ themes: [], looks: [] });
    const id = await saveAsLook({
      kind: 'frame',
      name: 'Mine',
      ref: { id: null, vars: { w: '3px' }, decls: { w: { type: 'length' } } },
      own: { css: ':scope { border: var(--w) solid red; }', template: '' },
      ownThemeName: 'My looks',
    });
    const look = looksNow().find((l) => l.id === id)!;
    expect(look.css).toBe(':scope { border: var(--w) solid red; }');
    expect(look.vars.w).toEqual({ type: 'length', value: '3px' });
  });
});

describe('removing looks in use', () => {
  const seed = () =>
    seedEditor({
      themes: [
        theme('cozy', 'a0', {
          vars: { accent: { type: 'color', default: '#ff8800' } },
          defaults: { frame: 'wood' },
        }),
        theme('base', 'a1', { defaults: { frame: 'plain' } }),
      ],
      looks: [
        {
          id: 'wood',
          themeId: 'cozy',
          kind: 'frame',
          name: 'Wood',
          template: '',
          css: ':scope { border: 4px solid var(--color); }',
          vars: { color: { type: 'color', ref: 'accent' } },
          order: 'a0',
        },
        {
          id: 'plain',
          themeId: 'base',
          kind: 'frame',
          name: 'Plain',
          template: '',
          css: '',
          vars: {},
          order: 'a0',
        },
      ],
      composeLayers: [
        frame('f1', { id: 'wood', vars: {} }),
        frame('f2', { id: 'plain', vars: {} }),
      ],
    });

  it('finds the elements using a theme’s looks', () => {
    seed();
    expect(elementsUsingLooks(new Set(['wood'])).map((u) => u.layerId)).toEqual(
      ['f1']
    );
  });

  it('keep as custom: the code and the resolved values stay on the element', async () => {
    seed();
    const ok = await removeLooksWithUses(
      { themeId: 'cozy' },
      async () => 'keep'
    );
    expect(ok).toBe(true);
    expect(cfg('f1')).toEqual({
      look: {
        id: null,
        vars: { color: '#ff8800' },
        decls: { color: { type: 'color' } },
      },
      template: '',
      css: ':scope { border: 4px solid var(--color); }',
    });
    expect(looksNow().map((l) => l.id)).toEqual(['plain']);
  });

  it('switch: the next theme’s default', async () => {
    seed();
    await removeLooksWithUses({ themeId: 'cozy' }, async () => 'switch');
    expect((cfg('f1').look as { id: string }).id).toBe('plain');
  });

  it('cancel removes nothing', async () => {
    seed();
    expect(
      await removeLooksWithUses({ lookId: 'wood' }, async () => null)
    ).toBe(false);
    expect(looksNow()).toHaveLength(2);
    expect((cfg('f1').look as { id: string }).id).toBe('wood');
  });

  it('several looks: one question, all removed, one undo step', async () => {
    seed();
    let asked = 0;
    const ok = await removeLooksWithUses(
      { lookIds: ['wood', 'plain'] },
      async (uses) => {
        asked++;
        expect(uses.map((u) => u.layerId).sort()).toEqual(['f1', 'f2']);
        return 'keep';
      }
    );
    expect(ok).toBe(true);
    expect(asked).toBe(1);
    expect(looksNow()).toHaveLength(0);
    expect((cfg('f1').look as { id: string | null }).id).toBeNull();
    expect((cfg('f2').look as { id: string | null }).id).toBeNull();
    // One undo brings back the looks and the elements' references.
    expect(testPeer().undo()).toBe(true);
    expect(looksNow()).toHaveLength(2);
    expect((cfg('f1').look as { id: string }).id).toBe('wood');
    expect((cfg('f2').look as { id: string }).id).toBe('plain');
  });

  it('removing a single look still in use asks too', async () => {
    seed();
    let asked = false;
    await removeLooksWithUses({ lookId: 'plain' }, async () => {
      asked = true;
      return null;
    });
    // f2 uses plain → asked
    expect(asked).toBe(true);
  });
});

describe('widgets using a look', () => {
  const seed = () =>
    seedEditor({
      themes: [theme('cozy', 'a0')],
      looks: [
        {
          id: 'bubbly',
          themeId: 'cozy',
          kind: 'chat_overlay',
          name: 'Bubbly',
          template: '<div>${vars.x}</div>',
          css: ':scope { color: red; }',
          vars: {},
          order: 'a0',
        },
      ],
      composeLayers: [
        {
          id: 'chat',
          kind: 'html',
          name: 'Chat',
          parentId: null,
          rootComposeSceneId: 'S',
          config: {
            composite: { type: 'chat_overlay', parts: { panel: 'chat' } },
            look: { id: 'bubbly', vars: { gap: '4px' } },
            template: '',
            css: '',
          },
        },
      ],
    });

  it('found through the composite, under its type', () => {
    seed();
    const [u] = elementsUsingLooks(new Set(['bubbly']));
    expect(u).toMatchObject({
      layerId: 'chat',
      layerName: 'Chat',
      slot: 'widget',
      defaultsKey: 'chat_overlay',
    });
    expect(elementsUsingLooks(new Set(['bubbly']))).toHaveLength(1);
  });

  it('switch: the widget type’s first built-in look, values kept', async () => {
    seed();
    await removeLooksWithUses({ lookId: 'bubbly' }, async () => 'switch');
    expect(cfg('chat').look).toEqual({
      id: builtinLooksOf('chat_overlay')[0].id,
      vars: { gap: '4px' },
    });
  });

  it('keep: the look’s code becomes the widget’s own', async () => {
    seed();
    await removeLooksWithUses({ lookId: 'bubbly' }, async () => 'keep');
    expect(cfg('chat')).toMatchObject({
      look: { id: null },
      template: '<div>${vars.x}</div>',
      css: ':scope { color: red; }',
    });
  });
});
