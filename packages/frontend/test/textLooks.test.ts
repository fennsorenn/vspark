/**
 * Text looks on elements (themes plan phase 7): an alert's caption takes the
 * theme's text look when placed, 3D text draws the look's values, and
 * removing a text look switches text layers and 3D text to the built-in one.
 */
import { describe, it, expect } from 'vitest';
import { TEXT_LOOK_IDS, type Theme } from '@vspark/shared/looks';
import { withThemeDefaults } from '../src/components/editor/composites/compositeModel';
import {
  colorAlpha,
  px,
  textLookValues,
} from '../src/components/editor/textLook3d';
import {
  elementsUsingLooks,
  removeLooksWithUses,
} from '../src/mesh/lookActions';
import { seedEditor, testPeer } from './helpers/mesh';
import { typedCollection } from '@vspark/shared/models';

const theme = (defaults: Theme['defaults']): Theme => ({
  id: 't',
  projectId: 'p',
  name: 'T',
  sourceId: '',
  version: '',
  order: 'a0',
  own: false,
  vars: {},
  defaults,
});

describe('placing an alert', () => {
  const payload = {
    composeLayers: [
      {
        presetId: 'l3',
        kind: 'text',
        config: { content: 'hi', color: '#ffffff', weight: 700, fontSize: 40 },
      },
    ],
  };

  it('its caption takes the theme’s text look, its own style gone', () => {
    const out = withThemeDefaults(payload, [
      theme({ text: TEXT_LOOK_IDS.banner }),
    ]);
    expect(out.composeLayers[0].config).toEqual({
      content: 'hi',
      fontSize: 40,
      look: { id: TEXT_LOOK_IDS.banner, vars: {} },
    });
  });

  it('no theme default: unchanged', () => {
    expect(withThemeDefaults(payload, [theme({})])).toBe(payload);
  });
});

describe('3D text values', () => {
  it('lengths, alpha and defaults', () => {
    expect(px('4px 12px')).toBe(4);
    expect(px('normal')).toBe(0);
    expect(colorAlpha('#00000080')).toBeCloseTo(0.5, 2);
    expect(colorAlpha('#0008')).toBeCloseTo(0.53, 2);
    expect(colorAlpha('#ff0000')).toBe(1);
    expect(
      textLookValues({ 'outline-width': '2px', uppercase: true, color: null })
    ).toMatchObject({ outlineWidth: 2, uppercase: true, color: '#ffffff' });
  });
});

describe('removing a text look in use', () => {
  const seed = () =>
    seedEditor({
      themes: [theme({})],
      looks: [
        {
          id: 'mine',
          themeId: 't',
          kind: 'text',
          name: 'Mine',
          template: '',
          css: '',
          vars: {},
          order: 'a0',
        },
      ],
      composeLayers: [
        {
          id: 'tx',
          kind: 'text',
          name: 'Title',
          parentId: null,
          rootComposeSceneId: 'S',
          config: { content: 'x', look: { id: 'mine', vars: {} } },
        },
      ],
      nodes: [
        {
          id: 'n3',
          kind: 'text_troika',
          name: 'Sign',
          parentId: null,
          components: {
            text: { type: 'text', content: 'x', look: { id: 'mine' } },
          },
        },
      ],
    });

  it('finds text layers and 3D text', () => {
    seed();
    expect(
      elementsUsingLooks(new Set(['mine'])).map((u) => [
        u.layerId,
        u.defaultsKey,
      ])
    ).toEqual([
      ['tx', 'text'],
      ['n3', 'text'],
    ]);
  });

  it('switch: the built-in plain look', async () => {
    seed();
    await removeLooksWithUses({ lookId: 'mine' }, async () => 'switch');
    const layer = typedCollection<{
      id: string;
      config: { look: { id: string } };
    }>(testPeer(), 'compose_layer').get('tx')!;
    expect(layer.config.look.id).toBe(TEXT_LOOK_IDS.plain);
    const node = typedCollection<{
      id: string;
      components: { text: { look: { id: string } } };
    }>(testPeer(), 'scene_node').get('n3')!;
    expect(node.components.text.look.id).toBe(TEXT_LOOK_IDS.plain);
  });
});
