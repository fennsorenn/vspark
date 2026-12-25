/**
 * Flat-mounted node kinds share one shell (useNodeShell in Viewport.tsx):
 * every kind registers its outer group, so selection, the gizmo, bone
 * attachment and compose 3D picking find it. 3D text used to skip the
 * registration.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { MeshProvider } from '@fennsorenn/mesh-react';
import { testPeer, seedEditor } from './helpers/mesh';
import { mountR3F, type R3FTestRoot } from './helpers/r3f';
import {
  SceneNodes,
  getNodeGroup,
  listRegisteredNodeGroups,
  FLAT_MOUNT_KINDS,
} from '../src/components/editor/Viewport';
import { FLAT_MOUNTED_KINDS } from '../src/components/editor/sceneTreeMount';

let mounted: R3FTestRoot | null = null;
// jsdom has no 2D canvas; the canvas-backed kinds skip drawing without one.
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  vi.restoreAllMocks();
});

const node = (
  id: string,
  kind: string,
  components: Record<string, unknown> = {},
  parentId: string | null = null
) => ({
  id,
  kind,
  name: id,
  parentId,
  rootSceneNodeId: 'scene-1',
  components: {
    transform: { x: 1, y: 2, z: 3, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1 },
    ...components,
  },
});

describe('flat-mounted node shell', () => {
  it.each([
    'text_troika',
    'text_canvas',
    'billboard',
    'particle',
    'video',
    'feed',
    'live2d',
  ])('%s registers its group', async (kind) => {
    seedEditor({
      scenes: [{ id: 'scene-1', name: 'S' }],
      nodes: [node(`n-${kind}`, kind)],
      activeSceneId: 'scene-1',
    });
    mounted = await mountR3F(
      <MeshProvider peer={testPeer()}>
        <SceneNodes sceneId="scene-1" />
      </MeshProvider>
    );
    const group = getNodeGroup(`n-${kind}`);
    expect(group).not.toBeNull();
    expect(group!.position.toArray()).toEqual([1, 2, 3]);
  });

  async function mountScene(nodes: ReturnType<typeof node>[]) {
    seedEditor({
      scenes: [{ id: 'scene-1', name: 'S' }],
      nodes,
      activeSceneId: 'scene-1',
    });
    mounted = await mountR3F(
      <MeshProvider peer={testPeer()}>
        <SceneNodes sceneId="scene-1" />
      </MeshProvider>
    );
    return mounted;
  }

  it('a child of another node is mounted once, flat', async () => {
    await mountScene([node('g', 'group'), node('t', 'text_canvas', {}, 'g')]);
    const copies = listRegisteredNodeGroups().filter(([id]) => id === 't');
    expect(copies).toHaveLength(1);
  });

  it.each([
    ['text_canvas', { text: { billboard: true } }, true],
    ['text_canvas', { text: { billboard: false } }, false],
    ['billboard', { billboard: { facing: 'screen' } }, true],
    ['billboard', { billboard: { facing: 'world' } }, false],
  ] as const)('%s %j faces the camera: %s', async (kind, components, faces) => {
    const root = await mountScene([node('n', kind, components)]);
    const camera = root.state().camera;
    camera.quaternion.setFromEuler(new THREE.Euler(0.3, 1.2, -0.4));
    await root.frame();
    const facing = getNodeGroup('n')!.children[0];
    const expected = faces ? camera.quaternion : new THREE.Quaternion();
    expect(facing.quaternion.angleTo(expected)).toBeLessThan(1e-6);
  });
});

describe('flat-mounted kinds', () => {
  it('the renderer map and the scene-tree list name the same kinds', () => {
    expect(new Set(Object.keys(FLAT_MOUNT_KINDS))).toEqual(
      new Set(FLAT_MOUNTED_KINDS)
    );
  });
});
