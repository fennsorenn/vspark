/**
 * A compose scene's colour-set choice (`config.colours` on its
 * `compose_scene` row) is what the scene's layers inherit.
 */
import { describe, it, expect, vi } from 'vitest';
import type { ReactNode } from 'react';
import { renderWithProviders } from './helpers/render';
import { seedEditor } from './helpers/mesh';
import type { ComposeLayerRecord } from '../src/api/client';
import { asDoc } from '../../shared/test/helpers/docs';

// Record the inherited choice on the DOM, so the test can see which choice
// wraps a layer, and every choice passed in, so it can see their identity.
const seen = vi.hoisted(() => [] as unknown[]);
vi.mock('../src/components/looks/colourSets', async (orig) => ({
  ...(await orig<typeof import('../src/components/looks/colourSets')>()),
  InheritColours: ({
    choice,
    children,
  }: {
    choice: { id?: string | null } | null;
    children: ReactNode;
  }) => {
    seen.push(choice);
    return <div data-inherit={choice?.id ?? ''}>{children}</div>;
  },
}));

const { ComposeLayerStack } =
  await import('../src/components/editor/ComposeLayerStack');

const row = (
  id: string,
  kind: ComposeLayerRecord['kind'],
  extra: Partial<ComposeLayerRecord> = {}
): ComposeLayerRecord =>
  asDoc('compose_layer', {
    id,
    projectId: 'p1',
    rootComposeSceneId: 'cs1',
    cameraNodeId: null,
    parentId: null,
    name: id,
    kind,
    assetId: null,
    config: {},
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    rotation: 0,
    anchorH: 'left',
    anchorV: 'top',
    orderKey: 'a',
    visible: true,
    ...extra,
  });

describe('compose scene colours', () => {
  it('the scene’s colour choice reaches its layers', () => {
    const scene = row('cs1', 'compose_scene', {
      rootComposeSceneId: null,
      config: { colours: { id: 'red' } },
    });
    const text = row('t1', 'text', {
      parentId: 'cs1',
      config: { content: 'hi' },
    });
    seedEditor({
      projectId: 'p1',
      composeScenes: [scene],
      composeLayers: [text],
    });
    const { container } = renderWithProviders(
      <ComposeLayerStack layers={[text]} assets={[]} />
    );
    const layer = container.querySelector('[data-compose-layer-id="t1"]');
    expect(layer).toBeTruthy();
    expect(layer!.closest('[data-inherit]')?.getAttribute('data-inherit')).toBe(
      'red'
    );
  });

  it('the scene’s choice keeps its identity across stack renders', () => {
    const scene = row('cs1', 'compose_scene', {
      rootComposeSceneId: null,
      config: { colours: { id: 'red' } },
    });
    const text = row('t1', 'text', {
      parentId: 'cs1',
      config: { content: 'hi' },
    });
    seedEditor({
      projectId: 'p1',
      composeScenes: [scene],
      composeLayers: [text],
    });
    const r = renderWithProviders(
      <ComposeLayerStack layers={[text]} assets={[]} />
    );
    const first = seen.at(-1);
    expect(first).toMatchObject({ id: 'red' });
    seen.length = 0;
    r.rerender(<ComposeLayerStack layers={[{ ...text }]} assets={[]} />);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.at(-1)).toBe(first);
  });
});
