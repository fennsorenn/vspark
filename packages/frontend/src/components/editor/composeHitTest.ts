import { compareByOrder } from '@vspark/shared/orderKeys';
import type { ComposeLayerRecord } from '../../api/client';
import { edgeFromAnchor } from './composeAnchor';
import { visibleOverrideNow } from '../../mesh/runtime';
import { effectiveLayersNow, layerVisible } from './composeGeometry';
import { parentElementId } from '../../mesh/tree';

/** Module-level handle installed by ComposeView so the cycle/capture helpers
 *  can resolve the stage's current (on-screen, already-scaled) bounding rect
 *  without prop-drilling. */
export const composeViewportRect: { current: (() => DOMRect | null) | null } = {
  current: null,
};

/** The scale factor applied to the fixed-resolution compose stage to fit it into
 *  the available editor space (letterbox scale-to-fit). Layer coordinates live in
 *  the stage's canonical pixel space; on-screen client coords must be divided by
 *  this to convert back to canonical. Installed by ComposeView; defaults to 1
 *  (no scaling) when unset. */
export const composeStageScale: { current: (() => number) | null } = {
  current: null,
};

/** Resolve a layer field to pixels, honoring a per-field '%' unit flag in
 *  config (percentage of the given basis — the parent box dimension). */
function toPx(
  value: number,
  config: Record<string, unknown>,
  unitKey: string,
  basis: number
): number {
  return config[unitKey] === '%' ? (value / 100) * basis : value;
}

/** A layer's resolved geometry within its parent's coordinate frame. */
export interface LayerFrame {
  /** Centre in viewport-local px. */
  cx: number;
  cy: number;
  /** Layer +x / +y axes (unit vectors) expressed in viewport space, carrying
   *  the accumulated rotation of this layer and all its ancestors. */
  ux: { x: number; y: number };
  uy: { x: number; y: number };
  /** Half-extents in px. */
  hx: number;
  hy: number;
  /** Accumulated rotation (radians) of this layer plus all ancestors. */
  angle: number;
}

/** The viewport itself, treated as the parent frame of root layers: top-left
 *  origin, no rotation, spanning the whole viewport. */
function viewportFrame(width: number, height: number): LayerFrame {
  return {
    cx: width / 2,
    cy: height / 2,
    ux: { x: 1, y: 0 },
    uy: { x: 0, y: 1 },
    hx: width / 2,
    hy: height / 2,
    angle: 0,
  };
}

/** Compose a layer's frame *within* a given parent frame. The layer's x/y/
 *  width/height (and % units) are interpreted relative to the parent box, its
 *  rotation is added on top of the parent's accumulated rotation, and the whole
 *  thing is projected into viewport space through the parent's axes. This is
 *  what makes nested layers position/rotate/size relative to their parent. */
function childFrame(parent: LayerFrame, layer: ComposeLayerRecord): LayerFrame {
  const cfg = layer.config;
  const pw = parent.hx * 2;
  const ph = parent.hy * 2;
  const x = toPx(layer.x, cfg, 'xUnit', pw);
  const y = toPx(layer.y, cfg, 'yUnit', ph);
  const w = toPx(layer.width, cfg, 'widthUnit', pw);
  const h = toPx(layer.height, cfg, 'heightUnit', ph);

  // Anchored offset → top-left within the parent box (origin at parent's
  // top-left corner, in the parent's un-rotated local coordinates).
  const left = edgeFromAnchor(layer.anchorH, x, w, pw);
  const top = edgeFromAnchor(layer.anchorV, y, h, ph);

  // Offset of this layer's centre from the parent's centre, in parent-local px.
  const ox = left + w / 2 - pw / 2;
  const oy = top + h / 2 - ph / 2;

  // Project that offset into viewport space through the parent's axes.
  const cx = parent.cx + parent.ux.x * ox + parent.uy.x * oy;
  const cy = parent.cy + parent.ux.y * ox + parent.uy.y * oy;

  const angle = parent.angle + (layer.rotation * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    cx,
    cy,
    ux: { x: cos, y: sin },
    uy: { x: -sin, y: cos },
    hx: w / 2,
    hy: h / 2,
    angle,
  };
}

/** The layer `layer` is in, of those in `byId`; undefined at the top of its
 *  compose scene (the scene itself has no frame and isn't drawn). */
export function groupLayerOf(
  layer: ComposeLayerRecord,
  byId?: ReadonlyMap<string, ComposeLayerRecord>
): ComposeLayerRecord | undefined {
  const up = byId?.get(parentElementId(layer) ?? '');
  return up?.kind === 'compose_scene' ? undefined : up;
}

/** Walk a layer's parent chain (root-most first), guarding against cycles and
 *  parents that aren't part of the provided lookup. */
function ancestorChain(
  layer: ComposeLayerRecord,
  byId: Map<string, ComposeLayerRecord>
): ComposeLayerRecord[] {
  const chain: ComposeLayerRecord[] = [];
  const seen = new Set<string>([layer.id]);
  let cur = groupLayerOf(layer, byId);
  while (cur && !seen.has(cur.id)) {
    chain.push(cur);
    seen.add(cur.id);
    cur = groupLayerOf(cur, byId);
  }
  return chain.reverse();
}

/** The frame of the coordinate system a layer's x/y/width/height live in — its
 *  parent layer's composed frame, or the viewport for a root layer. Used by the
 *  gesture math to convert screen-space deltas into the layer's stored units. */
export function layerParentFrame(
  viewport: { width: number; height: number },
  layer: ComposeLayerRecord,
  byId?: Map<string, ComposeLayerRecord>
): LayerFrame {
  let frame = viewportFrame(viewport.width, viewport.height);
  if (byId) {
    for (const anc of ancestorChain(layer, byId))
      frame = childFrame(frame, anc);
  }
  return frame;
}

/** Project a layer's anchored rect into viewport-local coords, composing the
 *  full ancestor chain so nested layers report a frame relative to their
 *  parent. Returns the centre, half-extents, the layer's local axes
 *  (rotation-aware), and the accumulated rotation in viewport space. Shared by
 *  ComposeSelectionOverlay (which draws handles) and the compose hit-test
 *  (which decides which layer is under the cursor). */
export function layerFrame(
  viewport: { width: number; height: number },
  layer: ComposeLayerRecord,
  byId?: Map<string, ComposeLayerRecord>
): LayerFrame {
  return childFrame(layerParentFrame(viewport, layer, byId), layer);
}

/** Whether a layer is shown right now: it and every layer enclosing it are
 *  visible (own flag, or a graph's `visible` override — `layerVisible`), as
 *  the layer stack renders it (`LayerShownContext`): hiding a group hides its
 *  children. The walk goes up the parents through `byId` and stops where the
 *  stack roots a layer — at the compose_scene row (the stack never renders it,
 *  so its flag doesn't count) or at a parent outside `byId`. Layers of an
 *  included scene aren't in the including scene's hit-test set, so the
 *  `scene_include` case is covered by the include layer's own check.
 *  `visibleOverrideOf` reads a layer's graph `visible` override; it defaults
 *  to the replica right now. */
export function layerShownNow(
  layer: ComposeLayerRecord,
  byId?: Map<string, ComposeLayerRecord>,
  visibleOverrideOf: (id: string) => boolean | undefined = (id) =>
    visibleOverrideNow('compose_layer', id)
): boolean {
  const seen = new Set<string>();
  for (
    let cur: ComposeLayerRecord | undefined = layer;
    cur && cur.kind !== 'compose_scene' && !seen.has(cur.id);
    cur = groupLayerOf(cur, byId)
  ) {
    seen.add(cur.id);
    if (!layerVisible(cur, visibleOverrideOf(cur.id))) return false;
  }
  return true;
}

/** Test whether a viewport-local point lies inside a layer's rotated rect.
 *  Hidden layers — and layers inside a hidden one — are never pickable
 *  ({@link layerShownNow}). Note: 2D-locked layers ARE still reported
 *  here so that 3D picking inside a locked camera_view keeps working; the 2D
 *  lock is enforced at the layer-selection / drag sites instead. */
export function pointInLayer(
  viewport: { width: number; height: number },
  layer: ComposeLayerRecord,
  px: number,
  py: number,
  byId?: Map<string, ComposeLayerRecord>
): boolean {
  // Picked where it is shown: not when it, or a layer enclosing it, is hidden
  // (saved flag or a graph's `visible` override), as in the layer stack.
  if (!layerShownNow(layer, byId)) return false;
  return pointInLayerFrame(viewport, layer, px, py, byId);
}

/** Whether a viewport-local point lies inside a layer's rotated rect, shown or
 *  not: where its selection outline is drawn. */
export function pointInLayerFrame(
  viewport: { width: number; height: number },
  layer: ComposeLayerRecord,
  px: number,
  py: number,
  byId?: Map<string, ComposeLayerRecord>
): boolean {
  const f = layerFrame(viewport, layer, byId);
  const dx = px - f.cx;
  const dy = py - f.cy;
  // Project onto local axes (which are unit vectors), then test against half-extents.
  const lx = dx * f.ux.x + dy * f.ux.y;
  const ly = dx * f.uy.x + dy * f.uy.y;
  return Math.abs(lx) <= f.hx && Math.abs(ly) <= f.hy;
}

/** Whether the client-space point (cx, cy) lies inside `layerId`'s outline —
 *  shown or not, with clip and graph overrides applied as in
 *  {@link layersAtClientPoint}. A layer that isn't shown can still be moved by
 *  its selection chrome. */
export function clientPointInLayerFrame(
  viewportRect: DOMRect,
  savedLayers: ComposeLayerRecord[],
  layerId: string,
  cx: number,
  cy: number
): boolean {
  const layers = effectiveLayersNow(savedLayers);
  const layer = layers.find((l) => l.id === layerId);
  if (!layer) return false;
  const s = composeStageScale.current?.() ?? 1;
  const byId = new Map(layers.map((l) => [l.id, l] as const));
  return pointInLayerFrame(
    { width: viewportRect.width / s, height: viewportRect.height / s },
    layer,
    (cx - viewportRect.left) / s,
    (cy - viewportRect.top) / s,
    byId
  );
}

/** Front-to-back-painter-order list of layer ids whose visible rect contains
 *  the client-space point (cx, cy). Front = HIGHEST orderKey (drawn last).
 *  Caller provides the viewport's bounding rect so we can convert client coords
 *  to viewport-local. Nested layers are resolved relative to their parents.
 *  Layers are tested where they are shown: their clip and graph overrides
 *  applied (composeGeometry). */
export function layersAtClientPoint(
  viewportRect: DOMRect,
  savedLayers: ComposeLayerRecord[],
  cx: number,
  cy: number
): string[] {
  const layers = effectiveLayersNow(savedLayers);
  // viewportRect is the on-screen (scaled) stage rect; divide by the stage scale
  // to work in the stage's canonical pixel space, which is what layer coords use.
  const s = composeStageScale.current?.() ?? 1;
  const px = (cx - viewportRect.left) / s;
  const py = (cy - viewportRect.top) / s;
  const vw = viewportRect.width / s;
  const vh = viewportRect.height / s;
  if (px < 0 || py < 0 || px > vw || py > vh) return [];
  const byId = new Map(layers.map((l) => [l.id, l] as const));
  // Front-most first, which is what a "topmost hit" caller wants. Siblings
  // paint by (orderKey, id), and a group's children paint inside the group's
  // own slot — so rank by the whole (orderKey, id) path from the root, not one
  // flat sort across nesting levels (a back group's child is still behind a
  // front sibling of that group). A layer paints over its own ancestors.
  const pathOf = (l: ComposeLayerRecord): ComposeLayerRecord[] => {
    const path: ComposeLayerRecord[] = [];
    for (
      let cur: ComposeLayerRecord | undefined = l, guard = 0;
      cur && guard < 64;
      cur = groupLayerOf(cur, byId), guard++
    )
      path.unshift(cur);
    return path;
  };
  const paths = new Map(layers.map((l) => [l.id, pathOf(l)] as const));
  const comparePaths = (a: ComposeLayerRecord, b: ComposeLayerRecord) => {
    const pa = paths.get(a.id)!;
    const pb = paths.get(b.id)!;
    for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
      const c = compareByOrder(pa[i]!, pb[i]!);
      if (c) return c;
    }
    return pa.length - pb.length;
  };
  const ordered = [...layers].sort((a, b) => comparePaths(b, a));
  const out: string[] = [];
  const viewport = { width: vw, height: vh };
  for (const l of ordered) {
    if (pointInLayer(viewport, l, px, py, byId)) out.push(l.id);
  }
  return out;
}

/** A layer's box size in px: its width/height resolved through the '%' units
 *  of it and its ancestors, down from the compose frame (`frameW` × `frameH`). */
export function layerPxSize(
  layer: ComposeLayerRecord,
  layers: readonly ComposeLayerRecord[],
  frameW: number,
  frameH: number
): { w: number; h: number } {
  const chain: ComposeLayerRecord[] = [];
  const seen = new Set<string>();
  const byId = new Map(layers.map((l) => [l.id, l]));
  let cur: ComposeLayerRecord | undefined = layer;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.unshift(cur);
    cur = groupLayerOf(cur, byId);
  }
  let w = frameW;
  let h = frameH;
  for (const l of chain) {
    w = toPx(l.width, l.config, 'widthUnit', w);
    h = toPx(l.height, l.config, 'heightUnit', h);
  }
  return { w, h };
}

/** A font size converted between px and % of a box `height` px tall, keeping
 *  the same size on screen (% to one decimal, px whole and at least 1). */
export function convertFontSize(
  size: number,
  height: number,
  to: 'px' | '%'
): number {
  return to === '%'
    ? Math.round((size / height) * 1000) / 10
    : Math.max(1, Math.round((size / 100) * height));
}

/** The px size of the box a layer's '%' values and anchors measure against:
 *  its parent layer's box, or the compose frame for a top-level layer. */
export function parentPxSize(
  layer: ComposeLayerRecord,
  layers: readonly ComposeLayerRecord[],
  frameW: number,
  frameH: number
): { w: number; h: number } {
  const parent = groupLayerOf(layer, new Map(layers.map((l) => [l.id, l])));
  if (!parent) return { w: frameW, h: frameH };
  return layerPxSize(parent, layers, frameW, frameH);
}

/** Whether a drag starting at the client-space point (cx, cy) may move the
 *  selected layer `layerId`: a shown layer from anywhere in the viewport, one
 *  that isn't shown (it, or a layer enclosing it, is hidden) only from inside
 *  its outline, its selection chrome. Decided by the user, 2026-12-23: a
 *  hidden layer selected from the layer list keeps its chrome to be dragged
 *  by, and the viewport otherwise skips it. */
export function selectionMovableAt(
  viewportRect: DOMRect,
  savedLayers: ComposeLayerRecord[],
  layerId: string,
  cx: number,
  cy: number
): boolean {
  const layer = savedLayers.find((l) => l.id === layerId);
  if (!layer) return true;
  const byId = new Map(savedLayers.map((l) => [l.id, l] as const));
  if (layerShownNow(layer, byId)) return true;
  return clientPointInLayerFrame(viewportRect, savedLayers, layerId, cx, cy);
}

/** The layer a click at the client-space point (cx, cy) would select, for the
 *  canvas hover outline: the topmost shown layer there that isn't 2D-locked
 *  (click-picking skips locked layers too, composePickCycle). */
export function hoverLayerAt(
  viewportRect: DOMRect,
  savedLayers: ComposeLayerRecord[],
  cx: number,
  cy: number
): string | null {
  const byId = new Map(savedLayers.map((l) => [l.id, l] as const));
  for (const id of layersAtClientPoint(viewportRect, savedLayers, cx, cy)) {
    if (byId.get(id)?.config.locked !== true) return id;
  }
  return null;
}
