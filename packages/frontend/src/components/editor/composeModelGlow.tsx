/**
 * A warm glow and a name tag on the selected 3D model inside a compose
 * camera view (COMP-13), so a model picked on the canvas (or anywhere else)
 * is easy to recognise as selected.
 *
 * **Decided** (user, 2026-12-28, plan decision 40): option (c) — a
 * screen-space glow behind the model's projected 2D bounding box — with a
 * name tag, editor only (never in a viewer or the output), and no new
 * dependency.
 *
 * As built (implementation choices, not decided): the glow is a soft
 * gradient in a DOM layer between the camera's background image and its
 * transparent canvas, so it shows around the model and behind it; the tag
 * sits above the box's top edge, kept at a readable size whatever the
 * stage zoom. A tracker inside the canvas projects the model's bounding box
 * every rendered frame and writes the two elements' styles directly (no
 * React render per frame). Only the primary selected node glows; a node that
 * isn't in this camera's scene, is off screen or has no visible mesh shows
 * nothing. A skinned mesh's box follows its pose every frame: the box of its
 * weighted bones, padded by how far the skin reached past them when the mesh
 * was first measured.
 *
 * The soft glow sits behind the canvas, so opaque 3D scenery around the
 * model (a room, a set, a floor behind it) hides it. A thin warm outline
 * at the same box is drawn over the canvas too, so the selection stays
 * visible there; the help page says so.
 */
import { useRef, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useTranslation } from 'react-i18next';
import { useEditorStore } from '../../store/editorStore';
import { useSceneNode } from '../../mesh/nodes';
import { getNodeGroupForScene } from './Viewport';
import { composeStageScale } from './composeHitTest';

/** How far the glow reaches past the box, as a share of its size. */
const GLOW_SPREAD = 0.18;
/** Screen px the outline keeps around the box (at most the glow's spread). */
const RING_PAD = 8;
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
  glow: RefObject<HTMLDivElement>;
  ring: RefObject<HTMLDivElement>;
  tag: RefObject<HTMLDivElement>;
}

/** The refs the tracker (inside the canvas) and the overlay share. */
export function useModelGlowRefs(): GlowRefs {
  return {
    glow: useRef<HTMLDivElement>(null),
    ring: useRef<HTMLDivElement>(null),
    tag: useRef<HTMLDivElement>(null),
  };
}

/** The glow, drawn behind the canvas. Hidden until the tracker places it. */
export function ModelGlow({ refs }: { refs: GlowRefs }) {
  return (
    <div
      ref={refs.glow}
      aria-hidden
      style={{
        position: 'absolute',
        display: 'none',
        pointerEvents: 'none',
        borderRadius: '50%',
        background:
          'radial-gradient(closest-side, rgba(245,165,36,.55), rgba(245,165,36,.22) 65%, rgba(245,165,36,0))',
        filter: 'blur(6px)',
      }}
    />
  );
}

/** A thin warm outline at the glow's box, drawn over the canvas, so the
 *  selection still shows where opaque 3D scenery hides the glow behind. */
export function ModelGlowRing({ refs }: { refs: GlowRefs }) {
  return (
    <div
      ref={refs.ring}
      aria-hidden
      style={{
        position: 'absolute',
        display: 'none',
        pointerEvents: 'none',
        boxSizing: 'border-box',
        borderRadius: 12,
        border: '1.5px solid rgba(245,165,36,.75)',
        boxShadow:
          '0 0 8px rgba(245,165,36,.45), inset 0 0 8px rgba(245,165,36,.3)',
        mixBlendMode: 'screen',
      }}
    />
  );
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
  const id = useEditorStore((s) => s.selectedNodeId);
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

/** Inside the camera's canvas: places the glow and tag on the selected node
 *  each frame, or hides them. */
export function ModelGlowTracker({ refs }: { refs: GlowRefs }) {
  const { scene, camera, size } = useThree();
  const shown = useRef(false);
  useFrame(() => {
    const glow = refs.glow.current;
    const ring = refs.ring.current;
    const tag = refs.tag.current;
    if (!glow || !ring || !tag) return;
    const id = useEditorStore.getState().selectedNodeId;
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
        glow.style.display = 'none';
        ring.style.display = 'none';
        tag.style.display = 'none';
        shown.current = false;
      }
      return;
    }
    shown.current = true;
    const padX = rect.width * GLOW_SPREAD;
    const padY = rect.height * GLOW_SPREAD;
    Object.assign(glow.style, {
      display: 'block',
      left: `${rect.left - padX}px`,
      top: `${rect.top - padY}px`,
      width: `${rect.width + 2 * padX}px`,
      height: `${rect.height + 2 * padY}px`,
    });
    // The outline hugs the box a little closer than the glow reaches.
    const ringX = Math.min(padX, RING_PAD);
    const ringY = Math.min(padY, RING_PAD);
    Object.assign(ring.style, {
      display: 'block',
      left: `${rect.left - ringX}px`,
      top: `${rect.top - ringY}px`,
      width: `${rect.width + 2 * ringX}px`,
      height: `${rect.height + 2 * ringY}px`,
    });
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
