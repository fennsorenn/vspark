/**
 * The "Live" marker under override-able fields, and the default / work light
 * (scenes without lights get the default light; the editor can force it).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MeshProvider } from '@fennsorenn/mesh-react';
import { testPeer } from './helpers/mesh';
import { LiveMark } from '../src/components/editor/liveMark';
import { sceneHasLights } from '../src/components/defaultLights';
import { useViewportStore } from '../src/store/viewportStore';
import { type StageObject } from '../src/store/editorTypes';
import { RUNTIME } from '@vspark/shared/models';
import { putDoc } from './helpers/mesh';
import { asDoc } from '../../shared/test/helpers/docs';

const runtime = { channel: RUNTIME } as const;
const wrap = (ui: ReactNode) => (
  <MeshProvider peer={testPeer()}>{ui}</MeshProvider>
);
const setOverride = (
  kind: 'scene_node' | 'compose_layer',
  id: string,
  path: string,
  value: unknown
) => {
  const docId = `${kind}:${id}:${path}`;
  putDoc(
    testPeer().collection('runtime_override'),
    { id: docId, targetKind: kind, targetId: id, paramPath: path, value },
    runtime
  );
};
const clearOverride = (kind: string, id: string, path: string) =>
  testPeer()
    .collection('runtime_override')
    .remove(`${kind}:${id}:${path}`, runtime);

afterEach(() => {
  vi.useRealTimers();
  for (const [k, id, p] of [
    ['scene_node', 'k1', 'light.color'],
    ['scene_node', 'n1', 'position.x'],
    ['scene_node', 'n1', 'position.z'],
    ['compose_layer', 'l1', 'visible'],
  ])
    clearOverride(k, id, p);
});

describe('LiveMark', () => {
  it('shows nothing without an override', () => {
    const { container } = render(
      wrap(<LiveMark kind="scene_node" id="k1" paths={['light.color']} />)
    );
    expect(container.querySelector('.vs-live-mark')).toBeNull();
  });

  it('shows a colour override with a swatch, and goes when it is cleared', () => {
    const { container } = render(
      wrap(<LiveMark kind="scene_node" id="k1" paths={['light.color']} />)
    );
    act(() => setOverride('scene_node', 'k1', 'light.color', '#5e825e'));
    expect(container.querySelector('.vs-live-mark')).not.toBeNull();
    expect(screen.getByText('#5e825e')).toBeTruthy();
    vi.useFakeTimers();
    act(() => clearOverride('scene_node', 'k1', 'light.color'));
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(container.querySelector('.vs-live-mark')).toBeNull();
  });

  it('labels the overridden axes of a vector only', () => {
    act(() => {
      setOverride('scene_node', 'n1', 'position.x', 1.234);
      setOverride('scene_node', 'n1', 'position.z', 0.5);
    });
    const { container } = render(
      wrap(
        <LiveMark
          kind="scene_node"
          id="n1"
          paths={['position.x', 'position.y', 'position.z']}
          labels={['X', 'Y', 'Z']}
        />
      )
    );
    const text = container.querySelector('.vs-live-mark')!.textContent!;
    expect(text).toContain('X1.23');
    expect(text).toContain('Z0.50');
    expect(text).not.toContain('Y');
  });

  it('shows a boolean as on / off', () => {
    act(() => setOverride('compose_layer', 'l1', 'visible', false));
    const { container } = render(
      wrap(<LiveMark kind="compose_layer" id="l1" paths={['visible']} />)
    );
    expect(container.querySelector('.vs-live-mark')!.textContent).toContain(
      'off'
    );
  });
});

describe('default lights', () => {
  const node = (over: Partial<StageObject>): StageObject =>
    asDoc('scene_node', {
      id: 'x',
      kind: 'avatar',
      rootSceneNodeId: 's1',
      ...over,
    });

  it('a scene has lights when one of its shown nodes is a light', () => {
    expect(sceneHasLights([node({ kind: 'light' })], 's1')).toBe(true);
    expect(sceneHasLights([node({})], 's1')).toBe(false);
    // Another scene's light, or a hidden one, doesn't count.
    expect(
      sceneHasLights([node({ kind: 'light', rootSceneNodeId: 's2' })], 's1')
    ).toBe(false);
    expect(sceneHasLights([node({ kind: 'light', hidden: true })], 's1')).toBe(
      false
    );
    expect(sceneHasLights([node({ kind: 'light' })], null)).toBe(false);
  });

  it('judges a light shown by the same rule as the renderer', () => {
    const group = node({ id: 'g', kind: 'group', hidden: true });
    const inGroup = node({ id: 'l', kind: 'light', parentId: 'g' });
    // A light in a hidden group isn't shown, so it doesn't light the scene.
    expect(sceneHasLights([group, inGroup], 's1')).toBe(false);
    // A graph showing the group (or a hidden light) does.
    expect(sceneHasLights([group, inGroup], 's1', { g: true })).toBe(true);
    expect(
      sceneHasLights([node({ kind: 'light', hidden: true })], 's1', {
        x: true,
      })
    ).toBe(true);
    // And a graph hiding a saved-visible light takes it away.
    expect(sceneHasLights([node({ kind: 'light' })], 's1', { x: false })).toBe(
      false
    );
  });

  it('counts the lights of a scene shown through a scene instance', () => {
    const inst = node({
      id: 'i',
      kind: 'scene_instance',
      properties: { sourceSceneId: 's2' },
    } as Partial<StageObject>);
    const light2 = node({ id: 'l2', kind: 'light', rootSceneNodeId: 's2' });
    expect(sceneHasLights([inst, light2], 's1')).toBe(true);
    expect(sceneHasLights([{ ...inst, hidden: true }, light2], 's1')).toBe(
      false
    );
    // Instances of each other don't loop.
    const back = node({
      id: 'b',
      kind: 'scene_instance',
      rootSceneNodeId: 's2',
      properties: { sourceSceneId: 's1' },
    } as Partial<StageObject>);
    expect(sceneHasLights([inst, back], 's1')).toBe(false);
  });

  it('the work light is off by default and remembered', () => {
    expect(useViewportStore.getState().workLightEnabled).toBe(false);
    useViewportStore.getState().setWorkLightEnabled(true);
    expect(useViewportStore.getState().workLightEnabled).toBe(true);
    expect(localStorage.getItem('vspark.workLight')).toBe('1');
    useViewportStore.getState().setWorkLightEnabled(false);
    expect(localStorage.getItem('vspark.workLight')).toBe('0');
  });
});
