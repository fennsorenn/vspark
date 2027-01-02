/**
 * A compose layer is clicked, outlined and sent to 3D where it is shown: its
 * track-clip and graph overrides applied (composeGeometry), as the layer
 * stack renders it — not at its saved place.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act } from '@testing-library/react';
import { createRef } from 'react';
import { renderWithProviders } from './helpers/render';
import { seedEditor, testPeer } from './helpers/mesh';
import { useOverridesStore } from '../src/store/overridesStore';
import type { ComposeLayerRecord } from '../src/api/client';
import { effectiveGeometry } from '../src/components/editor/composeGeometry';
import { layersAtClientPoint } from '../src/components/editor/composeHitTest';
import { findOverlappingCameraView } from '../src/components/editor/composeSendTo3D';
import { ComposeSelectionOverlay } from '../src/components/editor/ComposeSelectionOverlay';
import { RUNTIME } from '@vspark/shared/models';
import { putDoc } from './helpers/mesh';
import { asDoc } from '../../shared/test/helpers/docs';

const L = (
  id: string,
  extra: Partial<ComposeLayerRecord> = {}
): ComposeLayerRecord =>
  asDoc('compose_layer', {
    id,
    projectId: 'p1',
    rootComposeSceneId: 'cs',
    cameraNodeId: null,
    parentId: null,
    name: id,
    kind: 'image',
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

/** A graph's runtime override of one param path of a layer. */
function graphSets(id: string, paramPath: string, value: number) {
  putDoc(
    testPeer().collection('runtime_override'),
    {
      id: `compose_layer:${id}:${paramPath}`,
      targetKind: 'compose_layer',
      targetId: id,
      paramPath,
      value,
    },
    { channel: RUNTIME }
  );
}

const rect = { left: 0, top: 0, width: 400, height: 400 } as DOMRect;

afterEach(() => useOverridesStore.setState({ composeLayerOverrides: {} }));

describe('effective layer geometry', () => {
  it('folds the graph override, then the clip override, over the saved values', () => {
    const g = effectiveGeometry(
      L('a'),
      { x: 30 },
      { x: 10, y: 20, 'text.content': 'x' }
    );
    expect(g).toMatchObject({ x: 30, y: 20, width: 100, rotation: 0 });
  });
});

describe('hit-testing', () => {
  it('clicks a layer where a clip has moved it', () => {
    useOverridesStore.setState({ composeLayerOverrides: { a: { x: 200 } } });
    expect(layersAtClientPoint(rect, [L('a')], 50, 50)).toEqual([]);
    expect(layersAtClientPoint(rect, [L('a')], 250, 50)).toEqual(['a']);
  });

  it('clicks a layer where a graph has moved it', () => {
    graphSets('a', 'y', 200);
    expect(layersAtClientPoint(rect, [L('a')], 50, 50)).toEqual([]);
    expect(layersAtClientPoint(rect, [L('a')], 50, 250)).toEqual(['a']);
  });
});

describe('send to 3D', () => {
  it('finds the camera view the layer overlaps where it is shown', () => {
    const cam = L('cam', {
      kind: 'camera_view',
      cameraNodeId: 'n1',
      x: 300,
      width: 100,
    });
    const src = L('src');
    expect(findOverlappingCameraView(src, [cam, src], 400, 400)).toBeNull();
    useOverridesStore.setState({ composeLayerOverrides: { src: { x: 300 } } });
    // The saved record comes back, not the shown copy.
    expect(findOverlappingCameraView(src, [cam, src], 400, 400)).toBe(cam);
  });
});

describe('selection overlay', () => {
  it('outlines a layer where a graph has moved it', () => {
    const a = L('a');
    seedEditor({ projectId: 'p1', composeLayers: [a] });
    graphSets('a', 'x', 200);
    const el = document.createElement('div');
    el.getBoundingClientRect = () => rect;
    const ref = createRef<HTMLElement>() as { current: HTMLElement };
    ref.current = el;
    const RO = globalThis.ResizeObserver;
    globalThis.ResizeObserver ??= class {
      observe() {}
      disconnect() {}
      unobserve() {}
    } as unknown as typeof ResizeObserver;
    try {
      const { container } = renderWithProviders(
        <ComposeSelectionOverlay viewportRef={ref} layer={a} scale={1} />
      );
      const pts = container.querySelector('polygon')?.getAttribute('points');
      expect(pts).toBe('200,0 300,0 300,100 200,100');
      act(() => graphSets('a', 'x', 0));
      expect(container.querySelector('polygon')?.getAttribute('points')).toBe(
        '0,0 100,0 100,100 0,100'
      );
    } finally {
      globalThis.ResizeObserver = RO;
    }
  });

  it('outlines a right-anchored group in stage space at any zoom (U110)', () => {
    const g = L('g', { kind: 'group', anchorH: 'right' });
    const a = L('a', { parentId: 'g' });
    seedEditor({ projectId: 'p1', composeLayers: [g, a] });
    const el = document.createElement('div');
    // On screen at half size: the canonical stage is 800×800.
    el.getBoundingClientRect = () => rect;
    const ref = createRef<HTMLElement>() as { current: HTMLElement };
    ref.current = el;
    const RO = globalThis.ResizeObserver;
    globalThis.ResizeObserver ??= class {
      observe() {}
      disconnect() {}
      unobserve() {}
    } as unknown as typeof ResizeObserver;
    try {
      const { container } = renderWithProviders(
        <ComposeSelectionOverlay viewportRef={ref} layer={a} scale={0.5} />
      );
      const outlines = [...container.querySelectorAll('polygon')].map((p) =>
        p.getAttribute('points')
      );
      // The group's dashed outline sits where the group is: around the
      // layer it holds, not where a 400-px-wide stage would put it.
      expect(outlines).toEqual([
        '700,0 800,0 800,100 700,100',
        '700,0 800,0 800,100 700,100',
      ]);
    } finally {
      globalThis.ResizeObserver = RO;
    }
  });
});
