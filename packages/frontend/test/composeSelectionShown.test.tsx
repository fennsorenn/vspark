/**
 * The compose selection chrome (outline + handles) draws only while the
 * selected layer is shown: ComposeView gates ComposeSelectionOverlay on
 * `useLayerShown`, which applies the stack's rule (composeHitTest
 * `layerShownNow`) to the layer and every layer enclosing it, live on graph
 * `visible` overrides.
 */
import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MeshProvider } from '@fennsorenn/mesh-react';
import { testPeer } from './helpers/mesh';
import type { ComposeLayerRecord } from '../src/store/editorStore';
import { useLayerShown } from '../src/components/editor/composeHitTest';

const wrapper = ({ children }: { children: ReactNode }) => (
  <MeshProvider peer={testPeer()}>{children}</MeshProvider>
);

const L = (
  id: string,
  extra: Partial<ComposeLayerRecord> = {}
): ComposeLayerRecord =>
  ({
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
  }) as ComposeLayerRecord;

function graphShows(id: string, value: boolean | null) {
  const col = testPeer().collection('runtime_override');
  const docId = `compose_layer:${id}:visible`;
  if (value === null) {
    col.remove(docId, { channel: 'runtime' });
    return;
  }
  col.set(
    docId,
    '',
    {
      id: docId,
      targetKind: 'compose_layer',
      targetId: id,
      paramPath: 'visible',
      value,
    },
    { channel: 'runtime' }
  );
}

describe('useLayerShown (selection overlay gate)', () => {
  it('is false for no selection', () => {
    const { result } = renderHook(() => useLayerShown(null, []), { wrapper });
    expect(result.current).toBe(false);
  });

  it('is true for a shown layer, false for a hidden one', () => {
    const shown = L('a');
    const hidden = L('b', { visible: false });
    const layers = [shown, hidden];
    const { result, rerender } = renderHook(
      ({ layer }) => useLayerShown(layer, layers),
      { wrapper, initialProps: { layer: shown } }
    );
    expect(result.current).toBe(true);
    rerender({ layer: hidden });
    expect(result.current).toBe(false);
  });

  it('is false for a layer inside a hidden group or scene_include', () => {
    const group = L('group', { kind: 'group', visible: false });
    const inc = L('inc', { kind: 'scene_include', visible: false });
    const inGroup = L('g-child', { parentId: 'group' });
    const inInc = L('i-child', { parentId: 'inc' });
    const layers = [group, inc, inGroup, inInc];
    const { result, rerender } = renderHook(
      ({ layer }) => useLayerShown(layer, layers),
      { wrapper, initialProps: { layer: inGroup } }
    );
    expect(result.current).toBe(false);
    rerender({ layer: inInc });
    expect(result.current).toBe(false);
  });

  it("follows a graph's visible override on an enclosing group, live", () => {
    const group = L('group', { kind: 'group' });
    const child = L('child', { parentId: 'group' });
    const layers = [group, child];
    const { result } = renderHook(() => useLayerShown(child, layers), {
      wrapper,
    });
    expect(result.current).toBe(true);
    act(() => graphShows('group', false));
    expect(result.current).toBe(false);
    act(() => graphShows('group', null));
    expect(result.current).toBe(true);
  });

  it('shows a saved-hidden layer a graph shows', () => {
    graphShows('a', true);
    const a = L('a', { visible: false });
    const { result } = renderHook(() => useLayerShown(a, [a]), { wrapper });
    expect(result.current).toBe(true);
  });
});
