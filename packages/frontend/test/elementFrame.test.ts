/**
 * Frames on elements (themes plan phase 3): an image, video, camera view,
 * browser or feed layer carries `config.frame` — a frame look with its own
 * values, its own code (Custom) or null. New elements start with their
 * kind's theme default, look chips drop onto elements, and removing a look
 * an element frame uses switches it to the kind's next default.
 */
import { describe, it, expect } from 'vitest';
import { FRAME_LOOK_IDS, type Theme } from '@vspark/shared/looks';
import {
  applyLookToLayer,
  elementFrameOf,
  initialFrame,
  pickElementFrame,
  setElementFrame,
  writeElementFrame,
} from '../src/components/editor/elementFrame';
import { looksNow } from '../src/mesh/looks';
import { removeLooksWithUses } from '../src/mesh/lookActions';
import { seedEditor, testPeer } from './helpers/mesh';
import { typedCollection } from '@vspark/shared/models';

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
const layer = (id: string, kind: string, config: object = {}) => ({
  id,
  kind,
  name: `Layer ${id}`,
  parentId: null,
  rootComposeSceneId: 'S',
  assetId: null,
  config: config as Record<string, unknown>,
});
const cfg = (id: string) =>
  typedCollection<{
    id: string;
    config: Record<string, unknown>;
  }>(testPeer(), 'compose_layer').get(id)!.config;
const wood = {
  id: 'wood',
  themeId: 'cozy',
  kind: 'frame',
  name: 'Wood',
  template: '',
  css: ':scope { border: 4px solid var(--color); }',
  vars: { color: { type: 'color' as const, default: '#884400' } },
  order: 'a0',
};

describe('element frames', () => {
  it('only framed kinds carry one; null and absent mean none', () => {
    expect(elementFrameOf(layer('a', 'text', { frame: { id: 'x' } }))).toBe(
      null
    );
    expect(elementFrameOf(layer('a', 'image', { frame: null }))).toBe(null);
    expect(elementFrameOf(layer('a', 'image', {}))).toBe(null);
    expect(
      elementFrameOf(layer('a', 'video', { frame: { id: 'x', vars: {} } }))
    ).toEqual({ id: 'x', vars: {} });
  });

  it('new elements start with their kind’s default; Alt means none', () => {
    const themes = [
      theme('cozy', 'a0', { defaults: { image_frame: 'wood' } }),
    ] as Theme[];
    expect(initialFrame('image', themes)).toEqual({ id: 'wood', vars: {} });
    expect(initialFrame('image', themes, true)).toBeNull();
    expect(initialFrame('video', themes)).toEqual({
      id: null,
      fromLook: true,
      vars: {},
    });
    expect(initialFrame('text', themes)).toBeUndefined();
  });

  it('picks a look keeping shared values; Custom copies the code', () => {
    const l = layer('i', 'image', {
      objectFit: 'cover',
      frame: { id: FRAME_LOOK_IDS.solid, vars: { color: '#ff0000' } },
    });
    seedEditor({
      themes: [theme('cozy', 'a0')],
      looks: [wood],
      composeLayers: [l],
    });
    pickElementFrame(l, 'wood', looksNow());
    expect(cfg('i')).toEqual({
      objectFit: 'cover',
      frame: { id: 'wood', vars: { color: '#ff0000' } },
    });
    pickElementFrame(layer('i', 'image', cfg('i')), null, looksNow());
    expect(cfg('i').frame).toEqual({
      id: null,
      vars: { color: '#ff0000' },
      decls: wood.vars,
      template: '',
      css: wood.css,
    });
  });

  it('writes inside the frame, and removes it', () => {
    const l = layer('v', 'video', { frame: { id: 'wood', vars: {} } });
    seedEditor({
      themes: [theme('cozy', 'a0')],
      looks: [wood],
      composeLayers: [l],
    });
    writeElementFrame(l, 'vars.color', '#00ff00');
    expect(cfg('v').frame).toEqual({ id: 'wood', vars: { color: '#00ff00' } });
    setElementFrame('v', null);
    expect(cfg('v').frame).toBeNull();
    // Nothing to write into without a frame.
    writeElementFrame(layer('v', 'video', { frame: null }), 'vars.x', 1);
    expect(cfg('v').frame).toBeNull();
  });

  it('a dropped look chip frames an element or restyles a frame layer', () => {
    const img = layer('i', 'image');
    const fr = layer('f', 'frame', {
      look: { id: FRAME_LOOK_IDS.solid, vars: {} },
    });
    const txt = layer('t', 'text');
    seedEditor({
      themes: [theme('cozy', 'a0')],
      looks: [wood],
      composeLayers: [img, fr, txt],
    });
    const looks = looksNow();
    expect(applyLookToLayer(img, 'wood', looks)).toBe(true);
    expect(cfg('i').frame).toEqual({ id: 'wood', vars: {} });
    expect(applyLookToLayer(fr, 'wood', looks)).toBe(true);
    expect((cfg('f').look as { id: string }).id).toBe('wood');
    expect(applyLookToLayer(txt, 'wood', looks)).toBe(false);
    expect(applyLookToLayer(img, 'missing', looks)).toBe(false);
  });

  it('removing a look an element frame uses switches to the kind’s default', async () => {
    seedEditor({
      themes: [
        theme('cozy', 'a0', { defaults: { image_frame: 'wood' } }),
        theme('base', 'a1', { defaults: { image_frame: 'plain' } }),
      ],
      looks: [wood, { ...wood, id: 'plain', themeId: 'base', name: 'Plain' }],
      composeLayers: [
        layer('i', 'image', { frame: { id: 'wood', vars: {} } }),
        layer('v', 'video', { frame: { id: 'wood', vars: {} } }),
      ],
    });
    await removeLooksWithUses({ themeId: 'cozy' }, async () => 'switch');
    expect(cfg('i').frame).toEqual({ id: 'plain', vars: {} });
    // Videos have no default: the frame goes.
    expect(cfg('v').frame).toBeNull();
  });
});
