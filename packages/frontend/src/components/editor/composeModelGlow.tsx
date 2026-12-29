/**
 * A warm outline and a name tag on the selected 3D model inside a compose
 * camera view (COMP-13), so a model picked on the canvas (or anywhere else)
 * is easy to recognise as selected. Editor only: viewers and the output
 * never mount it.
 *
 * **Decided** (user, 2026-12-29): the model itself is outlined, along its
 * silhouette, using postprocessing's OutlineEffect in the camera's existing
 * effect composer. This replaces plan decision 40's option (c), a glow
 * behind the model's 2D bounding box, which read as a glow on the camera
 * background rather than on the model.
 *
 * As built (implementation choices, not decided): the outline is a soft,
 * blurred warm edge; where scenery covers part of the model, that part's
 * edge shows dimmer (x-ray). Only the primary selected node is outlined. The
 * tag sits above the model's projected bounding box, kept at a readable size
 * whatever the stage zoom; a tracker inside the canvas projects the box
 * every rendered frame and writes the tag's style directly (no React render
 * per frame). A node that isn't in this camera's scene, is off screen or has
 * no visible mesh shows neither. A skinned mesh's box follows its pose every
 * frame: the box of its weighted bones, padded by how far the skin reached
 * past them when the mesh was first measured.
 */
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { BlendFunction, KernelSize, OutlineEffect } from 'postprocessing';
import { useTranslation } from 'react-i18next';
import { useSelectionStore } from '../../store/selectionStore';
import { useSceneNode } from '../../mesh/nodes';
import { getNodeGroupForScene } from './Viewport';
import { composeStageScale } from './composeHitTest';

/** Screen px the tag needs above the box to sit there. */
const TAG_ROOM = 22;

export interface ScreenRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const _corner = new THREE.Vector3();

/**
 * The 2D rectangle (px from the canvas' top-left) that `box` (world space)
 * covers as seen by `camera` on a `width` × `height` canvas, clamped to the
 * canvas; null when the box is empty, wholly behind the camera or off the
 * canvas. Pure — unit-tested in composeModelGlow.test.ts.
 */
export function projectedRect(
  box: THREE.Box3,
  camera: THREE.Camera,
  width: number,
  height: number
): ScreenRect | null {
  if (box.isEmpty() || width <= 0 || height <= 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let inFront = 0;
  for (let i = 0; i < 8; i++) {
    _corner.set(
      i & 1 ? box.max.x : box.min.x,
      i & 2 ? box.max.y : box.min.y,
      i & 4 ? box.max.z : box.min.z
    );
    _corner.project(camera);
    // Behind the camera (perspective): z beyond 1 after projection.
    if (_corner.z > 1 || _corner.z < -1) continue;
    inFront++;
    const sx = ((_corner.x + 1) / 2) * width;
    const sy = ((1 - _corner.y) / 2) * height;
    minX = Math.min(minX, sx);
    maxX = Math.max(maxX, sx);
    minY = Math.min(minY, sy);
    maxY = Math.max(maxY, sy);
  }
  if (inFront === 0) return null;
  const left = Math.max(0, minX);
  const top = Math.max(0, minY);
  const right = Math.min(width, maxX);
  const bottom = Math.min(height, maxY);
  if (right <= left || bottom <= top) return null;
  return { left, top, width: right - left, height: bottom - top };
}

const _meshBox = new THREE.Box3();
const _bonePos = new THREE.Vector3();
const _vertex = new THREE.Vector3();
const _invWorld = new THREE.Matrix4();

/** Per skinned mesh: the bones that move its vertices, and how far its skin
 *  reached past those bones (mesh-local, per side) when it was measured. */
interface SkinFit {
  bones: THREE.Bone[];
  below: THREE.Vector3;
  above: THREE.Vector3;
}
const skinFits = new WeakMap<THREE.SkinnedMesh, SkinFit>();

/** The mesh-local box of the positions of `bones` as currently posed. */
function boneBox(
  mesh: THREE.SkinnedMesh,
  bones: THREE.Bone[],
  out: THREE.Box3
) {
  out.makeEmpty();
  _invWorld.copy(mesh.matrixWorld).invert();
  for (const bone of bones) {
    _bonePos.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(_invWorld);
    out.expandByPoint(_bonePos);
  }
  return out;
}

/** Measure a skinned mesh once: which bones carry weight, and the margin
 *  between its exactly skinned box and those bones' box in the current pose.
 *  Doesn't touch `mesh.boundingBox` (raycasting reads it). */
function fitSkin(mesh: THREE.SkinnedMesh): SkinFit {
  const geo = mesh.geometry;
  const pos = geo.getAttribute('position');
  const idx = geo.getAttribute('skinIndex');
  const wt = geo.getAttribute('skinWeight');
  const all = mesh.skeleton?.bones ?? [];
  const used = new Set<number>();
  if (idx && wt) {
    for (let i = 0; i < idx.count; i++) {
      for (let k = 0; k < 4; k++) {
        if (wt.getComponent(i, k) > 0) used.add(idx.getComponent(i, k));
      }
    }
  }
  const bones = [...used]
    .map((i) => all[i])
    .filter((b): b is THREE.Bone => !!b);
  const exact = new THREE.Box3();
  if (pos) {
    for (let i = 0; i < pos.count; i++) {
      mesh.getVertexPosition(i, _vertex);
      exact.expandByPoint(_vertex);
    }
  }
  const below = new THREE.Vector3();
  const above = new THREE.Vector3();
  if (bones.length && !exact.isEmpty()) {
    const posed = boneBox(mesh, bones, new THREE.Box3());
    const zero = new THREE.Vector3();
    below.subVectors(posed.min, exact.min).max(zero);
    above.subVectors(exact.max, posed.max).max(zero);
  }
  return { bones, below, above };
}

/**
 * The mesh-local box of a skinned mesh in its current pose: the box of its
 * weighted bones, padded by the skin margin measured once in
 * {@link fitSkin}. Cheap enough to run every frame, and it follows the
 * pose (root motion through the hips, arms coming down from a T-pose).
 */
function skinnedBox(mesh: THREE.SkinnedMesh, out: THREE.Box3) {
  let fit = skinFits.get(mesh);
  if (!fit) {
    fit = fitSkin(mesh);
    skinFits.set(mesh, fit);
  }
  if (!fit.bones.length) return out.makeEmpty();
  boneBox(mesh, fit.bones, out);
  out.min.sub(fit.below);
  out.max.add(fit.above);
  return out;
}

const _skinBox = new THREE.Box3();

/** The world-space box of `root`'s visible meshes. A skinned mesh's box
 *  follows its current pose (see {@link skinnedBox}). */
export function visibleMeshBox(root: THREE.Object3D, out: THREE.Box3) {
  out.makeEmpty();
  root.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const skinned = o as THREE.SkinnedMesh;
    let local: THREE.Box3 | null;
    if (skinned.isSkinnedMesh && skinned.skeleton) {
      local = skinnedBox(skinned, _skinBox);
    } else {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      local = mesh.geometry.boundingBox;
    }
    if (!local || local.isEmpty()) return;
    _meshBox.copy(local).applyMatrix4(mesh.matrixWorld);
    out.union(_meshBox);
  });
  return out;
}

interface GlowRefs {
  tag: RefObject<HTMLDivElement>;
}

/** The ref the tracker (inside the canvas) and the tag share. */
export function useModelGlowRefs(): GlowRefs {
  return { tag: useRef<HTMLDivElement>(null) };
}

/** Warm edge on the selected model's visible part, dimmer where covered. */
const OUTLINE_VISIBLE = 0xf5a524;
const OUTLINE_HIDDEN = 0x7a5212;

function sameSet(a: Set<THREE.Object3D>, b: Set<THREE.Object3D>) {
  if (a.size !== b.size) return false;
  for (const o of a) if (!b.has(o)) return false;
  return true;
}

/**
 * OutlineEffect, with the renderer's autoClear off while it draws its mask.
 * @react-three/postprocessing's EffectComposer turns autoClear on for each
 * frame; the mask pass first clears its target to white and then renders,
 * and with autoClear on that render clears it again to the canvas' clear
 * colour (transparent black), so the mask has no edges and nothing shows.
 */
class EditorOutlineEffect extends OutlineEffect {
  override update(
    renderer: THREE.WebGLRenderer,
    inputBuffer: THREE.WebGLRenderTarget,
    deltaTime?: number
  ) {
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    try {
      super.update(renderer, inputBuffer, deltaTime);
    } finally {
      renderer.autoClear = autoClear;
    }
  }
}

/**
 * The selected model's outline, as an effect of the camera's effect
 * composer: render it as a child of `CameraEffects`. Each frame it hands the
 * selected node's visible meshes to the effect's selection (only when that
 * set changed).
 */
export function ModelOutline() {
  const { scene, camera } = useThree();
  const effect = useMemo(
    () =>
      new EditorOutlineEffect(scene, camera, {
        blendFunction: BlendFunction.SCREEN,
        edgeStrength: 4,
        visibleEdgeColor: OUTLINE_VISIBLE,
        hiddenEdgeColor: OUTLINE_HIDDEN,
        blur: true,
        kernelSize: KernelSize.SMALL,
        xRay: true,
      }),
    [scene, camera]
  );
  // R3F doesn't dispose a primitive on unmount; its render targets are freed
  // here. (No `dispose={null}` on the primitive: R3F would write that onto
  // the effect and replace its dispose method.)
  useEffect(() => () => effect.dispose(), [effect]);
  const selected = useRef(new Set<THREE.Object3D>());
  useFrame(() => {
    const id = useSelectionStore.getState().selectedNodeId;
    const group = id ? getNodeGroupForScene(id, scene) : null;
    const meshes = new Set<THREE.Object3D>();
    group?.traverseVisible((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.add(o);
    });
    if (sameSet(meshes, selected.current)) return;
    selected.current = meshes;
    effect.selection.set(meshes);
  });
  return <primitive object={effect} />;
}

/** The name tag, drawn over the canvas: "<model> · 3D in <camera view>". */
export function ModelGlowTag({
  refs,
  viewName,
}: {
  refs: GlowRefs;
  viewName: string;
}) {
  const { t } = useTranslation('compose');
  const id = useSelectionStore((s) => s.selectedNodeId);
  const node = useSceneNode(id);
  return (
    <div
      ref={refs.tag}
      style={{
        position: 'absolute',
        display: 'none',
        pointerEvents: 'none',
        whiteSpace: 'nowrap',
        fontSize: 11,
        lineHeight: '14px',
        padding: '2px 6px',
        borderRadius: 4,
        background: '#3b2a12',
        color: '#f5c27a',
        boxShadow: '0 0 6px rgba(245,165,36,.5)',
      }}
    >
      {node ? t('stack.modelTag', { name: node.name, view: viewName }) : null}
    </div>
  );
}

const _box = new THREE.Box3();

/** Inside the camera's canvas: places the tag over the selected node each
 *  frame, or hides it. */
export function ModelGlowTracker({ refs }: { refs: GlowRefs }) {
  const { scene, camera, size } = useThree();
  const shown = useRef(false);
  useFrame(() => {
    const tag = refs.tag.current;
    if (!tag) return;
    const id = useSelectionStore.getState().selectedNodeId;
    const group = id ? getNodeGroupForScene(id, scene) : null;
    const rect = group
      ? projectedRect(
          visibleMeshBox(group, _box),
          camera,
          size.width,
          size.height
        )
      : null;
    if (!rect) {
      if (shown.current) {
        tag.style.display = 'none';
        shown.current = false;
      }
      return;
    }
    shown.current = true;
    // Keep the tag readable at any stage zoom: undo the stage's scale.
    const stage = composeStageScale.current?.() || 1;
    // Above the box; inside its top edge when there is no room above.
    const above = rect.top > TAG_ROOM / stage;
    Object.assign(tag.style, {
      display: 'block',
      left: `${rect.left + rect.width / 2}px`,
      top: `${above ? rect.top - 4 : rect.top + 4}px`,
      transformOrigin: above ? '50% 100%' : '50% 0',
      transform: `translate(-50%, ${above ? '-100%' : '0'}) scale(${1 / stage})`,
    });
  });
  return null;
}
