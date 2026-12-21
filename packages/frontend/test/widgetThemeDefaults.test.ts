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
    const none = { goal_frame: null };
    expect(withThemeDefaults(payload, [theme({ goal: '', ...none })])).toBe(
      payload
    );
    expect(withThemeDefaults(payload, [theme({ goal: null, ...none })])).toBe(
      payload
    );
  });

  it('a frame no theme names is "From look" (user decision 2026-12-21)', () => {
    const out = withThemeDefaults(payload, [theme({ goal: '' })]);
    expect(
      (out.composeLayers[0].config as Record<string, unknown>).frame
    ).toEqual({ id: null, fromLook: true, vars: {} });
  });

  it("frames a compose widget with its type's default frame, never a 3D one", () => {
    const out = withThemeDefaults(payload, [
      theme({
        goal_frame: 'win',
        chat_overlay_3d_frame: 'win',
        feed_frame: 'x',
      }),
    ]);
    expect(out.composeLayers[0].config.frame).toEqual({ id: 'win', vars: {} });
    // The look stays the preset's when the theme names only a frame.
    expect(out.composeLayers[0].config.look.id).toBe('builtin:goal.bar');
    expect(
      (out.sceneNodes[0] as { properties: Record<string, unknown> }).properties
        .frame
    ).toBeUndefined();
    // Plain feeds' default is not a widget's.
    expect(
      (
        withThemeDefaults(payload, [theme({ feed_frame: 'x' })])
          .composeLayers[0].config as Record<string, unknown>
      ).frame
    ).toEqual({ id: null, fromLook: true, vars: {} });
  });

  it('keeps a frame the preset already has', () => {
    const framed = structuredClone(payload);
    (framed.composeLayers[0].config as Record<string, unknown>).frame = {
      id: 'own',
      vars: {},
    };
    const out = withThemeDefaults(framed, [theme({ goal_frame: 'win' })]);
    expect(
      (out.composeLayers[0].config as Record<string, unknown>).frame
    ).toEqual({
      id: 'own',
      vars: {},
    });
  });
});
