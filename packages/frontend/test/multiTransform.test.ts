/**
 * Shared gizmo math (multi-select step 7): the pivot's change is applied to
 * every selected node around the selection's centre, in each node's own
 * parent space.
 */
import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import {
  applyMultiDrag,
  selectionCentre,
  startMultiDrag,
  transformOf,
} from '../src/components/editor/multiTransform';

function setup() {
  const scene = new THREE.Scene();
  const a = new THREE.Group();
  a.position.set(-1, 0, 0);
  // b hangs under a parent that is moved and scaled: its transform is local.
  const parent = new THREE.Group();
  parent.position.set(10, 0, 0);
  parent.scale.setScalar(2);
  const b = new THREE.Group();
  b.position.set(-4.5, 0, 0); // world x = 10 + 2 * -4.5 = 1
  parent.add(b);
  const pivot = new THREE.Group();
  scene.add(a, parent, pivot);
  selectionCentre([a, b], pivot.position);
  return { a, b, pivot };
}

const world = (o: THREE.Object3D) => {
  o.updateWorldMatrix(true, false);
  return new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
};

describe('multiTransform', () => {
  test('the centre of the selection', () => {
    const { pivot } = setup();
    expect(pivot.position.toArray()).toEqual([0, 0, 0]);
  });

  test('a move moves every node by the same amount', () => {
    const { a, b, pivot } = setup();
    const drag = startMultiDrag(pivot, [
      { id: 'a', group: a },
      { id: 'b', group: b },
    ]);
    pivot.position.set(0, 3, 0);
    applyMultiDrag(drag, pivot);
    expect(world(a).toArray()).toEqual([-1, 3, 0]);
    expect(world(b).x).toBeCloseTo(1);
    expect(world(b).y).toBeCloseTo(3);
    // b's local values are in its parent's (scaled) space.
    expect(b.position.y).toBeCloseTo(1.5);
  });

  test('a rotation turns the nodes around the centre', () => {
    const { a, b, pivot } = setup();
    const drag = startMultiDrag(pivot, [
      { id: 'a', group: a },
      { id: 'b', group: b },
    ]);
    pivot.rotation.set(0, Math.PI, 0);
    applyMultiDrag(drag, pivot);
    expect(world(a).x).toBeCloseTo(1);
    expect(world(b).x).toBeCloseTo(-1);
    // The node turns with the pivot (Euler angles may come out as (π, 0, π)).
    const half = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      Math.PI
    );
    expect(a.quaternion.angleTo(half)).toBeCloseTo(0);
  });

  test('a scale spreads the nodes and scales them', () => {
    const { a, pivot } = setup();
    const drag = startMultiDrag(pivot, [{ id: 'a', group: a }]);
    pivot.scale.setScalar(2);
    applyMultiDrag(drag, pivot);
    expect(world(a).x).toBeCloseTo(-2);
    expect(transformOf(a).sx).toBeCloseTo(2);
  });
});
