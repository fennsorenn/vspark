/**
 * The editor's transform gizmo moves the selected node's copy in its own
 * canvas. A node drawn in several canvases (the editor viewport plus each
 * compose camera view) has one registered group per canvas; the gizmo used to
 * take whichever registered first, so with a camera view mounted before the
 * editor viewport it dragged the other canvas's copy.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

const gizmoObjects: THREE.Object3D[] = [];
vi.mock('@react-three/drei', async (orig) => ({
  ...(await orig<typeof import('@react-three/drei')>()),
  TransformControls: ({ object }: { object: THREE.Object3D }) => {
    gizmoObjects.push(object);
    return null;
  },
}));

import { createRef } from 'react';
import { act } from '@react-three/fiber';
import { MeshProvider } from '@fennsorenn/mesh-react';

import { useSelectionStore } from '../src/store/selectionStore';
import {
  SceneNodes,
  TransformGizmo,
  getNodeGroupForScene,
} from '../src/components/editor/Viewport';
import { seedEditor, testPeer } from './helpers/mesh';
import { mountR3F, type R3FTestRoot } from './helpers/r3f';

const roots: R3FTestRoot[] = [];
afterEach(async () => {
  for (const r of roots.splice(0)) await r.unmount();
  gizmoObjects.length = 0;
});

const node = (id: string, x: number) => ({
  id,
  kind: 'group',
  name: id,
  parentId: null,
  rootSceneNodeId: 'scene-1',
  components: {
    transform: { x, y: 0, z: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1 },
  },
});

beforeEach(() => {
  seedEditor({
    scenes: [{ id: 'scene-1', name: 'S' }],
    nodes: [node('a', 1), node('b', 3)],
    activeSceneId: 'scene-1',
  });
});

/** A compose camera view mounts its copy first, then the editor viewport
 *  mounts its copy with the gizmo. */
async function mountViewThenEditor() {
  const view = await mountR3F(
    <MeshProvider peer={testPeer()}>
      <SceneNodes sceneId="scene-1" />
    </MeshProvider>
  );
  roots.push(view);
  const editor = await mountR3F(
    <MeshProvider peer={testPeer()}>
      <SceneNodes sceneId="scene-1" />
      <TransformGizmo mode="translate" orbitRef={createRef()} />
    </MeshProvider>
  );
  roots.push(editor);
  return { viewScene: view.state().scene, editor };
}

describe('transform gizmo per canvas', () => {
  it('a single selection attaches to the copy in its own canvas', async () => {
    const { viewScene, editor } = await mountViewThenEditor();
    // Selected once both canvases are up, as a click in the viewport does.
    await act(async () => useSelectionStore.getState().selectNode('a'));
    const editorScene = editor.state().scene;
    const attached = gizmoObjects.at(-1);
    expect(attached).toBe(getNodeGroupForScene('a', editorScene));
    expect(attached).not.toBe(getNodeGroupForScene('a', viewScene));
  });

  it('a multi-selection centres on the copies in its own canvas', async () => {
    useSelectionStore.getState().selectNode('a');
    useSelectionStore.setState((s) => ({
      selections: {
        ...s.selections,
        scene_node: { ids: ['a', 'b'], anchor: 'a', primary: 'a' },
      },
    }));
    const { viewScene, editor } = await mountViewThenEditor();
    // Move the other canvas's copies away: the pivot follows only its own.
    getNodeGroupForScene('a', viewScene)!.position.set(100, 0, 0);
    getNodeGroupForScene('b', viewScene)!.position.set(100, 0, 0);
    await editor.frame();
    const pivot = gizmoObjects.at(-1)!;
    expect(pivot.position.x).toBeCloseTo(2, 6);
  });
});
