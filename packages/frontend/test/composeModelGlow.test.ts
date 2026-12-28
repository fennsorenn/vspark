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

describe('visibleMeshBox on a skinned mesh', () => {
  /** A unit cube skinned wholly to `hand`, a child of an unweighted root
   *  bone at the origin. */
  function rig() {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0, 1, 0);
    const n = geo.getAttribute('position').count;
    geo.setAttribute(
      'skinIndex',
      new THREE.Uint16BufferAttribute(
        new Array(n * 4).fill(0).map((_, i) => (i % 4 === 0 ? 1 : 0)),
        4
      )
    );
    geo.setAttribute(
      'skinWeight',
      new THREE.Float32BufferAttribute(
        new Array(n * 4).fill(0).map((_, i) => (i % 4 === 0 ? 1 : 0)),
        4
      )
    );
    const root = new THREE.Bone();
    const hand = new THREE.Bone();
    hand.position.set(0, 1, 0);
    root.add(hand);
    const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
    mesh.add(root);
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton([root, hand]));
    const group = new THREE.Group();
    group.add(mesh);
    group.updateMatrixWorld(true);
    return { group, mesh, hand };
  }

  it('follows the pose after the first measurement', () => {
    const { group, mesh, hand } = rig();
    const first = visibleMeshBox(group, new THREE.Box3());
    expect(first.min.x).toBeCloseTo(-0.5, 5);
    expect(first.max.x).toBeCloseTo(0.5, 5);
    expect(first.min.y).toBeCloseTo(0.5, 5);
    expect(first.max.y).toBeCloseTo(1.5, 5);

    // Root motion: the bone moves, the mesh object doesn't.
    hand.position.set(5, 3, 0);
    group.updateMatrixWorld(true);
    const moved = visibleMeshBox(group, new THREE.Box3());
    expect(moved.min.x).toBeCloseTo(4.5, 5);
    expect(moved.max.x).toBeCloseTo(5.5, 5);
    expect(moved.min.y).toBeCloseTo(2.5, 5);
    expect(moved.max.y).toBeCloseTo(3.5, 5);
    // The unweighted root bone at the origin doesn't stretch the box.
    expect(moved.containsPoint(new THREE.Vector3(0, 0, 0))).toBe(false);
    // Raycasting's box on the mesh is left alone.
    expect(mesh.boundingBox).toBeNull();
  });
});
