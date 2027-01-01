/**
 * Frame layers draw a frame look (@vspark/shared/looks): the editor helpers
 * read an old-shape config as its look, store the new shape on the first
 * edit, carry values across looks, and turn a look into Custom code.
 */
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MeshProvider } from '@fennsorenn/mesh-react';
import { FRAME_LOOK_IDS } from '@vspark/shared/looks';
import {
  applyFrameImage,
  frameLookOf,
  pickFrameLook,
  writeFrame,
} from '../src/components/editor/composeFrame';
import { LookView } from '../src/components/looks/LookView';
import { seedEditor, testPeer } from './helpers/mesh';
import { typedCollection } from '@vspark/shared/models';

const layer = (id: string, config: Record<string, unknown>) => ({
  id,
  kind: 'frame',
  name: 'Guest',
  parentId: null,
  rootComposeSceneId: 'S',
  assetId: null,
  config,
});
const cfg = (id: string) =>
  typedCollection<{
    id: string;
    config: Record<string, unknown>;
  }>(testPeer(), 'compose_layer').get(id)!.config;

describe('frame helpers', () => {
  it('reads an old-shape frame as its look', () => {
    expect(
      frameLookOf(layer('a', { style: 'dashed', color: '#ff0000' })).ref
    ).toEqual({
      id: FRAME_LOOK_IDS.dashed,
      vars: { color: '#ff0000' },
    });
  });

  it('writes one field of a new-shape frame', () => {
    const l = layer('b', {
      look: { id: FRAME_LOOK_IDS.solid, vars: {} },
      opacity: 0.5,
    });
    seedEditor({ composeLayers: [l] });
    writeFrame(l, 'look.vars.color', '#00ff00');
    expect(cfg('b')).toEqual({
      opacity: 0.5,
      look: { id: FRAME_LOOK_IDS.solid, vars: { color: '#00ff00' } },
    });
  });

  it('stores an old-shape frame whole in the new shape on its first edit', () => {
    const l = layer('c', { style: 'glow', thickness: 5 });
    seedEditor({ composeLayers: [l] });
    writeFrame(l, 'look.vars.color', '#123456');
    expect(cfg('c')).toEqual({
      look: {
        id: FRAME_LOOK_IDS.glow,
        vars: { thickness: '5px', color: '#123456' },
      },
    });
  });

  it('a new look keeps the values it also has', () => {
    const l = layer('d', {
      look: {
        id: FRAME_LOOK_IDS.solid,
        vars: { color: '#ff0000', radius: '4px' },
      },
    });
    seedEditor({ composeLayers: [l] });
    pickFrameLook(l, FRAME_LOOK_IDS.gradient, []);
    // gradient has colour but no corners
    expect(cfg('d').look).toEqual({
      id: FRAME_LOOK_IDS.gradient,
      vars: { color: '#ff0000' },
    });
  });

  it('Custom starts from the look’s code and variables', () => {
    const l = layer('e', {
      look: { id: FRAME_LOOK_IDS.solid, vars: { color: '#ff0000' } },
    });
    seedEditor({ composeLayers: [l] });
    pickFrameLook(l, null, []);
    const c = cfg('e');
    expect((c.look as { id: unknown }).id).toBeNull();
    expect(c.css).toContain('var(--color)');
    expect(Object.keys((c.look as { decls: object }).decls)).toEqual([
      'color',
      'thickness',
      'radius',
    ]);
    expect((c.look as { vars: object }).vars).toEqual({ color: '#ff0000' });
  });

  it('an image dropped on a frame makes it a 9-slice frame', () => {
    const l = layer('f', { look: { id: FRAME_LOOK_IDS.solid, vars: {} } });
    seedEditor({ composeLayers: [l] });
    applyFrameImage(l, 'img1', []);
    expect(cfg('f').look).toEqual({
      id: FRAME_LOOK_IDS.image,
      vars: { image: 'img1' },
    });
  });
});

const wrapper = ({ children }: { children: ReactNode }) => (
  <MeshProvider peer={testPeer()}>{children}</MeshProvider>
);

describe('LookView', () => {
  it('puts the values on the root and scopes the CSS', () => {
    seedEditor({});
    const { container } = render(
      <LookView
        lookRef={{ id: FRAME_LOOK_IDS.solid, vars: { color: '#ff0000' } }}
        name="Guest"
      />,
      { wrapper }
    );
    const root = container.querySelector('[data-look-scope]') as HTMLElement;
    expect(root.style.getPropertyValue('--color')).toBe('#ff0000');
    expect(root.style.getPropertyValue('--thickness')).toBe('8px');
    expect(container.querySelector('style')!.textContent).toMatch(
      /^@scope \(\[data-look-scope="look-/
    );
  });

  it('renders a theme look’s template with its variables and the content', () => {
    seedEditor({
      themes: [
        {
          id: 't',
          name: 'Cozy',
          sourceId: '',
          version: '',
          order: 'a0',
          own: false,
          vars: { accent: { type: 'color', default: '#ff8800' } },
          defaults: {},
        },
      ],
      looks: [
        {
          id: 'win',
          themeId: 't',
          kind: 'frame',
          name: 'Window',
          template:
            '<div className="bar">${vars.title}</div><div className="body"><${Content} /></div>',
          css: '',
          vars: {
            title: { type: 'text', default: '{name}' },
            bar: { type: 'color', ref: 'accent' },
          },
          order: 'a0',
        },
      ],
    });
    const { container } = render(
      <LookView lookRef={{ id: 'win' }} name="Guest">
        <span className="inner">cam</span>
      </LookView>,
      { wrapper }
    );
    expect(container.querySelector('.bar')!.textContent).toBe('Guest');
    expect(container.querySelector('.body .inner')!.textContent).toBe('cam');
    const root = container.querySelector('[data-look-scope]') as HTMLElement;
    expect(root.style.getPropertyValue('--bar')).toBe('#ff8800');
  });
});
