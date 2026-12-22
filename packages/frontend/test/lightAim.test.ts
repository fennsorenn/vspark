/**
 * Directional and spot lights follow their node's rotation: LightNode mounts
 * `createLocalLightTarget()` next to the light inside the rotated transform
 * group and aims the light at it with `aimLightAtLocalTarget`. This reproduces that tree in plain
 * three.js and checks the light and its shadow camera aim along local -Z.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  aimLightAtLocalTarget,
  createLocalLightTarget,
} from '../src/components/editor/lightAim';

function mount(light: THREE.DirectionalLight | THREE.SpotLight) {
  const group = new THREE.Group();
  group.position.set(2, 3, -1);
  group.rotation.set(0.4, -1.1, 0.25);
  const target = createLocalLightTarget();
  group.add(target);
  group.add(light);
  aimLightAtLocalTarget(light, target);
  const scene = new THREE.Scene();
  scene.add(group);
  scene.updateMatrixWorld(true);
  const expected = new THREE.Vector3(0, 0, -1)
    .applyQuaternion(group.quaternion)
    .normalize();
  return { group, expected };
}

function lightDirection(light: THREE.DirectionalLight | THREE.SpotLight) {
  const from = new THREE.Vector3().setFromMatrixPosition(light.matrixWorld);
  const to = new THREE.Vector3().setFromMatrixPosition(
    light.target.matrixWorld
  );
  return to.sub(from).normalize();
}

function shadowCameraDirection(
  light: THREE.DirectionalLight | THREE.SpotLight
) {
  light.shadow.updateMatrices(light);
  return light.shadow.camera.getWorldDirection(new THREE.Vector3());
}

describe('light aim', () => {
  for (const make of [
    () => new THREE.DirectionalLight(),
    () => new THREE.SpotLight(),
  ]) {
    const name = make().type;
    it(`${name} shines along the node's local -Z`, () => {
      const light = make();
      const { expected } = mount(light);
      expect(lightDirection(light).distanceTo(expected)).toBeLessThan(1e-6);
    });

    it(`${name} shadow camera follows the rotation`, () => {
      const light = make();
      const { expected } = mount(light);
      expect(shadowCameraDirection(light).distanceTo(expected)).toBeLessThan(
        1e-6
      );
    });
  }

  it('without the aim the light ignores the rotation', () => {
    // The previous behaviour: aimed at the world origin from one unit up.
    const light = new THREE.DirectionalLight();
    const group = new THREE.Group();
    group.position.set(0, 5, 0);
    group.rotation.set(0, 0, Math.PI / 2);
    group.add(light);
    group.updateMatrixWorld(true);
    light.target.updateMatrixWorld(true);
    const dir = lightDirection(light);
    expect(dir.y).toBeLessThan(-0.9);
  });
});
