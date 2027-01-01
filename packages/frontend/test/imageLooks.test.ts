/**
 * Image looks on elements: removing an image look in use finds image layers
 * and switches them to the built-in plain look.
 */
import { describe, it, expect } from 'vitest';
import { IMAGE_LOOK_IDS, type Theme } from '@vspark/shared/looks';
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

describe('removing an image look in use', () => {
  const seed = () =>
    seedEditor({
      themes: [theme({})],
      looks: [
        {
          id: 'icon',
          themeId: 't',
          kind: 'image',
          name: 'Icon',
          template: '',
          css: '',
          vars: {},
          order: 'a0',
        },
      ],
      composeLayers: [
        {
          id: 'im',
          kind: 'image',
          name: 'Heart',
          parentId: null,
          rootComposeSceneId: 'S',
          config: { objectFit: 'contain', look: { id: 'icon', vars: {} } },
        },
      ],
    });

  it('finds image layers', () => {
    seed();
    expect(
      elementsUsingLooks(new Set(['icon'])).map((u) => [
        u.layerId,
        u.slot,
        u.defaultsKey,
      ])
    ).toEqual([['im', 'look', 'image']]);
  });

  it('switch: the built-in plain look', async () => {
    seed();
    await removeLooksWithUses({ lookId: 'icon' }, async () => 'switch');
    const layer = typedCollection<{
      id: string;
      config: { look: { id: string } };
    }>(testPeer(), 'compose_layer').get('im')!;
    expect(layer.config.look.id).toBe(IMAGE_LOOK_IDS.plain);
  });
});
