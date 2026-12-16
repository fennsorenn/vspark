/**
 * Placing a widget (themes plan phase 4): its look switches to the default
 * the project's themes name for its type; without one it stays the built-in.
 */
import { describe, it, expect } from 'vitest';
import type { Theme } from '@vspark/shared/looks';
import { withThemeDefaults } from '../src/components/editor/composites/compositeModel';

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

const payload = {
  composeLayers: [
    {
      presetId: 'l1',
      config: {
        look: { id: 'builtin:goal.bar', vars: {} },
        composite: { type: 'goal', parts: { panel: '__preset:l1' } },
      },
    },
  ],
  sceneNodes: [
    {
      presetId: 'n1',
      properties: {
        composite: {
          type: 'chat_overlay_3d',
          parts: { panel: '__preset:n1' },
        },
      },
      componentsBag: {
        feed: { look: { id: 'builtin:chat_overlay_3d.bubbles', vars: {} } },
      },
    },
  ],
};

describe('widgets start with the theme default', () => {
  it('switches each widget whose type has a default', () => {
    const out = withThemeDefaults(payload, [
      theme({ goal: 'mine', chat_overlay_3d: 'chat3d' }),
    ]);
    expect(out.composeLayers[0].config.look).toEqual({ id: 'mine', vars: {} });
    expect(out.sceneNodes[0].componentsBag.feed.look).toEqual({
      id: 'chat3d',
      vars: {},
    });
    // The built-in preset itself is untouched.
    expect(payload.composeLayers[0].config.look.id).toBe('builtin:goal.bar');
  });

  it('leaves widgets alone without a default (or with “none”)', () => {
    expect(withThemeDefaults(payload, [theme({ goal: '' })])).toBe(payload);
    expect(withThemeDefaults(payload, [theme({ goal: null })])).toBe(payload);
  });
});
