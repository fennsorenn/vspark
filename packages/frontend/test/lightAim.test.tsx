/**
 * Directional and spot lights follow their node's rotation: LightNode mounts
 * `createLocalLightTarget()` next to the light inside the rotated transform
 * group and aims the light at it with `aimLightAtLocalTarget`. These tests
 * mount real light nodes through <SceneNodes> and check the light and its
 * shadow camera aim along the node's local -Z, and that a new directional
 * light starts pointing down.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

vi.mock('../src/mesh/writes', async (orig) => ({
  ...(await orig<typeof import('../src/mesh/writes')>()),
  commitNodeCreate: vi.fn(async (_sceneId: string, node: unknown) => node),
}));

import { MeshProvider } from '@fennsorenn/mesh-react';
import { commitNodeCreate } from '../src/mesh/writes';
import { SceneNodes } from '../src/components/editor/Viewport';
import {
  NODE_KIND_DEFS,
  createSceneNode,
} from '../src/components/editor/createKinds';
import { seedEditor, testPeer } from './helpers/mesh';
import { mountR3F, type R3FTestRoot } from './helpers/r3f';

let mounted: R3FTestRoot | null = null;
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
});

const ROTATION = { rx: 0.4, ry: -1.1, rz: 0.25 };

async function mountLight(lightType: 'directional' | 'spot') {
  seedEditor({
    scenes: [{ id: 'scene-1', name: 'S' }],
    nodes: [
      {
        id: 'l',
        kind: 'light',
        name: 'l',
        parentId: null,
        rootSceneNodeId: 'scene-1',
        components: {
          transform: { x: 2, y: 3, z: -1, ...ROTATION, sx: 1, sy: 1, sz: 1 },
          light: {
            type: 'light',
            lightType,
            color: '#ffffff',
            intensity: 1,
            castShadow: true,
          },
        },
      },
    ],
    activeSceneId: 'scene-1',
  });
  mounted = await mountR3F(
    <MeshProvider peer={testPeer()}>
      <SceneNodes sceneId="scene-1" />
    </MeshProvider>
  );
  const scene = mounted.state().scene;
  scene.updateMatrixWorld(true);
  let light: THREE.DirectionalLight | THREE.SpotLight | null = null;
  scene.traverse((o) => {
    if (
      (o as THREE.DirectionalLight).isDirectionalLight ||
      (o as THREE.SpotLight).isSpotLight
    )
      light = o as THREE.DirectionalLight | THREE.SpotLight;
  });
  if (!light) throw new Error(`no ${lightType} light mounted`);
  return light as THREE.DirectionalLight | THREE.SpotLight;
}

const expected = () =>
  new THREE.Vector3(0, 0, -1).applyEuler(
    new THREE.Euler(ROTATION.rx, ROTATION.ry, ROTATION.rz)
  );

function lightDirection(light: THREE.DirectionalLight | THREE.SpotLight) {
  const from = new THREE.Vector3().setFromMatrixPosition(light.matrixWorld);
  const to = new THREE.Vector3().setFromMatrixPosition(
    light.target.matrixWorld
  );
  return to.sub(from).normalize();
}

describe('light aim', () => {
  for (const lightType of ['directional', 'spot'] as const) {
    it(`${lightType} light shines along the node's local -Z`, async () => {
      const light = await mountLight(lightType);
      expect(lightDirection(light).distanceTo(expected())).toBeLessThan(1e-6);
    });

    it(`${lightType} shadow camera follows the rotation`, async () => {
      const light = await mountLight(lightType);
      light.shadow.updateMatrices(light);
      const dir = light.shadow.camera.getWorldDirection(new THREE.Vector3());
      expect(dir.distanceTo(expected())).toBeLessThan(1e-6);
    });
  }

  it('a new directional light starts pointing straight down', async () => {
    seedEditor({
      scenes: [{ id: 'scene-1', name: 'S' }],
      nodes: [],
      activeSceneId: 'scene-1',
    });
    const def = NODE_KIND_DEFS.find(
      (k) => k.kind === 'light' && k.lightType === 'directional'
    )!;
    await createSceneNode('scene-1', def, null, 'Sun');
    const created = vi.mocked(commitNodeCreate).mock.calls.at(-1)![1] as {
      components: { transform: { rx: number; ry: number; rz: number } };
    };
    const t = created.components.transform;
    const dir = new THREE.Vector3(0, 0, -1).applyEuler(
      new THREE.Euler(t.rx, t.ry, t.rz)
    );
    expect(dir.distanceTo(new THREE.Vector3(0, -1, 0))).toBeLessThan(1e-6);
  });
});
