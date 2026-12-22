import * as THREE from 'three';

/**
 * Directional and spot lights shine from their position toward `light.target`.
 * three.js leaves that target at the world origin and starts both lights one
 * unit up (`Object3D.DEFAULT_UP`), so without help a light node's rotation has
 * no effect on where it shines.
 *
 * The light node mounts the object returned by `createLocalLightTarget` next to
 * the light inside its transform group, one unit along local -Z (the direction
 * the editor's light gizmo rays point), and calls `aimLightAtLocalTarget` on the
 * light. The shadow camera aims at the same target, so shadows follow the
 * rotation too.
 */
export function createLocalLightTarget(): THREE.Object3D {
  const target = new THREE.Object3D();
  target.position.set(0, 0, -1);
  return target;
}

export function aimLightAtLocalTarget(
  light: THREE.DirectionalLight | THREE.SpotLight,
  target: THREE.Object3D
): void {
  light.position.set(0, 0, 0);
  light.target = target;
}
