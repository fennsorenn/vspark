/**
 * The shared gizmo for several selected scene nodes (multi-select step 7,
 * dev-notes/plans/multi-select.md): one pivot at the centre of the selection,
 * and whatever the gizmo does to the pivot — move, rotate, scale — is done to
 * every node around that centre. Pure three.js; Viewport wires it to the
 * gizmo and the mesh writes.
 */
import * as THREE from 'three';

export interface MultiDragItem {
  id: string;
  group: THREE.Object3D;
  /** The node's world matrix when the drag started. */
  worldStart: THREE.Matrix4;
  /** Inverse of its parent's world matrix (the space its transform is in). */
  parentInv: THREE.Matrix4;
}

export interface MultiDrag {
  pivotInv: THREE.Matrix4;
  items: MultiDragItem[];
}

/** Centre of the objects' world positions (origin for none). */
export function selectionCentre(
  objects: readonly THREE.Object3D[],
  out = new THREE.Vector3()
): THREE.Vector3 {
  out.set(0, 0, 0);
  if (objects.length === 0) return out;
  const p = new THREE.Vector3();
  for (const o of objects) {
    o.updateWorldMatrix(true, false);
    out.add(p.setFromMatrixPosition(o.matrixWorld));
  }
  return out.divideScalar(objects.length);
}

/** Snapshot the pivot and the nodes at the start of a drag. */
export function startMultiDrag(
  pivot: THREE.Object3D,
  nodes: readonly { id: string; group: THREE.Object3D }[]
): MultiDrag {
  pivot.updateWorldMatrix(true, false);
  return {
    pivotInv: pivot.matrixWorld.clone().invert(),
    items: nodes.map(({ id, group }) => {
      group.updateWorldMatrix(true, false);
      const parentInv = group.parent
        ? group.parent.matrixWorld.clone().invert()
        : new THREE.Matrix4();
      return { id, group, worldStart: group.matrixWorld.clone(), parentInv };
    }),
  };
}

/** Apply the pivot's change since the drag started to every node: each
 *  node's position, rotation and scale (local, in its parent's space) are
 *  set from its start matrix moved by the same change. */
export function applyMultiDrag(drag: MultiDrag, pivot: THREE.Object3D): void {
  pivot.updateWorldMatrix(true, false);
  const delta = pivot.matrixWorld.clone().multiply(drag.pivotInv);
  const m = new THREE.Matrix4();
  for (const it of drag.items) {
    m.multiplyMatrices(delta, it.worldStart).premultiply(it.parentInv);
    m.decompose(it.group.position, it.group.quaternion, it.group.scale);
  }
}

/** The flat transform fields a node's transform component stores. */
export function transformOf(o: THREE.Object3D) {
  const p = o.position,
    r = o.rotation,
    s = o.scale;
  return {
    x: p.x,
    y: p.y,
    z: p.z,
    rx: r.x,
    ry: r.y,
    rz: r.z,
    sx: s.x,
    sy: s.y,
    sz: s.z,
  };
}
