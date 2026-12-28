/**
 * The selected-model glow in compose camera views (B24, COMP-13, decision
 * 40 c): the projected 2D box it is drawn behind.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  projectedRect,
  visibleMeshBox,
} from '../src/components/editor/composeModelGlow';

function camera() {
  const cam = new THREE.PerspectiveCamera(90, 1, 0.1, 100);
  cam.position.set(0, 0, 5);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  return cam;
}

describe('projectedRect', () => {
  it('covers the box as the camera sees it', () => {
    // A 2×2 face at z = 1 (4 units away): with a 90° fov the canvas spans
    // ±4 there, so the face takes the middle quarter of each axis.
    const box = new THREE.Box3(
      new THREE.Vector3(-1, -1, 1),
      new THREE.Vector3(1, 1, 1)
    );
    const r = projectedRect(box, camera(), 800, 800)!;
    expect(r.left).toBeCloseTo(300, 4);
    expect(r.top).toBeCloseTo(300, 4);
    expect(r.width).toBeCloseTo(200, 4);
    expect(r.height).toBeCloseTo(200, 4);
  });

  it('puts higher points nearer the top', () => {
    const box = new THREE.Box3(
      new THREE.Vector3(-0.5, 1, 1),
      new THREE.Vector3(0.5, 2, 1)
    );
    const r = projectedRect(box, camera(), 800, 800)!;
    expect(r.top + r.height).toBeLessThan(400);
  });

  it('clamps to the canvas and hides what is off it or behind', () => {
    const wide = new THREE.Box3(
      new THREE.Vector3(-20, -1, 1),
      new THREE.Vector3(1, 1, 1)
    );
    const r = projectedRect(wide, camera(), 800, 800)!;
    expect(r.left).toBe(0);
    expect(r.left + r.width).toBeCloseTo(500, 4);

    const off = new THREE.Box3(
      new THREE.Vector3(30, -1, 1),
      new THREE.Vector3(31, 1, 1)
    );
    expect(projectedRect(off, camera(), 800, 800)).toBeNull();
    const behind = new THREE.Box3(
      new THREE.Vector3(-1, -1, 7),
      new THREE.Vector3(1, 1, 8)
    );
    expect(projectedRect(behind, camera(), 800, 800)).toBeNull();
    expect(projectedRect(new THREE.Box3(), camera(), 800, 800)).toBeNull();
  });
});

describe('visibleMeshBox', () => {
  it('spans the visible meshes in world space', () => {
    const root = new THREE.Group();
    root.position.set(10, 0, 0);
    const a = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2));
    const hidden = new THREE.Mesh(new THREE.BoxGeometry(50, 50, 50));
    hidden.visible = false;
    root.add(a, hidden);
    root.updateMatrixWorld(true);
    const box = visibleMeshBox(root, new THREE.Box3());
    expect(box.min.toArray()).toEqual([9, -1, -1]);
    expect(box.max.toArray()).toEqual([11, 1, 1]);
    expect(visibleMeshBox(new THREE.Group(), new THREE.Box3()).isEmpty()).toBe(
      true
    );
  });
});
