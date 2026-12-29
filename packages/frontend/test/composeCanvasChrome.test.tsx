/**
 * Compose canvas chrome: a locked layer draws as a viewer sees it — no
 * outline or handles, and out of the selection's box (COMP-6) — and the hover
 * outline goes to the layer a click would pick (COMP-7).
 */
import { describe, expect, it } from 'vitest';
import { createRef } from 'react';
import { renderWithProviders } from './helpers/render';
import { seedEditor } from './helpers/mesh';
import { useSelectionStore } from '../src/store/selectionStore';
import type { ComposeLayerRecord } from '../src/api/client';
import { hoverLayerAt } from '../src/components/editor/composeHitTest';
import { ComposeSelectionOverlay } from '../src/components/editor/ComposeSelectionOverlay';

const L = (
  id: string,
  extra: Partial<ComposeLayerRecord> = {}
): ComposeLayerRecord => ({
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

const rect = { left: 0, top: 0, width: 400, height: 400 } as DOMRect;

function renderOverlay(layer: ComposeLayerRecord) {
  const el = document.createElement('div');
  el.getBoundingClientRect = () => rect;
  const ref = createRef<HTMLElement>() as { current: HTMLElement };
  ref.current = el;
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
    unobserve() {}
  } as unknown as typeof ResizeObserver;
  return renderWithProviders(
    <ComposeSelectionOverlay viewportRef={ref} layer={layer} scale={1} />
  );
}

const handles = (c: HTMLElement) =>
  c.querySelectorAll('div[style*="pointer-events: auto"]').length;

describe('locked layers on the canvas', () => {
  it('an unlocked selected layer gets its outline and 9 handles', () => {
    const a = L('a');
    seedEditor({ projectId: 'p1', composeLayers: [a] });
    const { container } = renderOverlay(a);
    expect(container.querySelector('polygon')).not.toBeNull();
    expect(handles(container)).toBe(9);
  });

  it('a locked selected layer draws no outline and no handles', () => {
    const a = L('a', { config: { locked: true } });
    seedEditor({ projectId: 'p1', composeLayers: [a] });
    const { container } = renderOverlay(a);
    expect(container.querySelector('polygon')).toBeNull();
    expect(handles(container)).toBe(0);
  });

  it('a locked layer in a multi-selection gets no outline and stays out of the box', () => {
    const a = L('a');
    const b = L('b', { x: 200, config: { locked: true } });
    const c = L('c', { y: 200 });
    seedEditor({ projectId: 'p1', composeLayers: [a, b, c] });
    useSelectionStore.setState({
      selections: {
        compose_layer: { ids: ['a', 'b', 'c'], anchor: 'a', focus: 'a' },
      } as never,
    });
    const { container } = renderOverlay(a);
    // a's outline + c's outline; b (locked) has none.
    expect(container.querySelectorAll('polygon')).toHaveLength(2);
    const box = container.querySelector('.vs-compose-group-box')!;
    // The box spans a and c only (x 0…100), not b at x 200…300.
    expect(Number(box.getAttribute('width'))).toBe(100);
    expect(Number(box.getAttribute('height'))).toBe(300);
    useSelectionStore.setState({ selections: {} });
  });
});

describe('hover target', () => {
  it('is the topmost shown layer that a click would pick', () => {
    const back = L('back', { orderKey: 'a', width: 400, height: 400 });
    const front = L('front', { orderKey: 'b' });
    expect(hoverLayerAt(rect, [back, front], 50, 50)).toBe('front');
    expect(hoverLayerAt(rect, [back, front], 300, 300)).toBe('back');
    expect(hoverLayerAt(rect, [back, front], 500, 500)).toBeNull();
  });

  it('skips locked and hidden layers', () => {
    const back = L('back', { orderKey: 'a', width: 400, height: 400 });
    const locked = L('locked', { orderKey: 'b', config: { locked: true } });
    const hidden = L('hidden', { orderKey: 'c', visible: false });
    expect(hoverLayerAt(rect, [back, locked, hidden], 50, 50)).toBe('back');
  });
});
