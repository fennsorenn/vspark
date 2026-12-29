import type { ComposeLayerRecord } from '../../api/client';
import { useComposeViewStore } from '../../store/composeViewStore';
import { useOverridesStore } from '../../store/overridesStore';
import { useLiveViewStore } from '../../store/liveViewStore';
import { commitLayerPatch } from '../../mesh/layerWrites';
import { previewLayerFields } from '../../mesh/layerWrites';
import { meshBatch } from '../../mesh/peer';
import { setSnapGuides, clearSnapGuides } from './composeSnap';
import { anchorFromEdge, edgeFromAnchor } from './composeAnchor';
import { composeLayersNow } from '../../mesh/compose';
import { effectiveLayersNow } from './composeGeometry';
import { layerShownNow } from './composeHitTest';

const PREVIEW_INTERVAL_MS = 33; // ~30 Hz cap on outgoing layer previews

// Snap the dragged layer's edges/centre to the parent box's edges/centre, and
// to the edges/centres of the layers next to it (same parent), when within
// this many SCREEN px (converted to canonical px via the stage scale, so
// the pull feels constant regardless of zoom). Hold Alt to drag freely.
const SNAP_SCREEN_PX = 6;

const toPxBasis = (
  v: number,
  config: Record<string, unknown>,
  unitKey: string,
  basis: number
): number => (config[unitKey] === '%' && basis > 0 ? (v / 100) * basis : v);
const fromPxBasis = (
  px: number,
  config: Record<string, unknown>,
  unitKey: string,
  basis: number
): number => (config[unitKey] === '%' && basis > 0 ? (px / basis) * 100 : px);

/** Pick the smallest correction that snaps any of `lines` onto any of `targets`
 *  within `thresh`. Returns the delta to add to every line + the snapped target
 *  (for drawing a guide), or null if nothing is within range. */
function bestSnap(
  lines: number[],
  targets: number[],
  thresh: number
): { delta: number; guide: number } | null {
  let best: { delta: number; guide: number; abs: number } | null = null;
  for (const l of lines) {
    for (const target of targets) {
      const delta = target - l;
      const abs = Math.abs(delta);
      if (abs <= thresh && (!best || abs < best.abs))
        best = { delta, guide: target, abs };
    }
  }
  return best ? { delta: best.delta, guide: best.guide } : null;
}

/** More lines to snap to, in the parent box's local px: vertical lines (`x`)
 *  and horizontal ones (`y`). */
export interface SnapTargets {
  x: number[];
  y: number[];
}

/** The left / centre / right and top / centre / bottom lines of the layers
 *  next to `layer` (same scene, same parent), in the parent box's local px
 *  (`fw` × `fh`). A rotated layer counts by its bounding box. `shown` decides
 *  which layers count (hidden ones don't). **Decided** (user, 2026-12-26):
 *  dragging and resizing snap to same-level layers as well as the parent;
 *  hidden layers are ignored, rotated ones count by their bounding box.
 *  Pure — unit-tested in composeSnap.test.ts. */
export function siblingSnapTargets(
  layer: Pick<ComposeLayerRecord, 'id' | 'parentId' | 'rootComposeSceneId'>,
  layers: readonly ComposeLayerRecord[],
  fw: number,
  fh: number,
  shown: (l: ComposeLayerRecord) => boolean = (l) => l.visible
): SnapTargets {
  const x: number[] = [];
  const y: number[] = [];
  if (fw <= 0 || fh <= 0) return { x, y };
  const parent = layer.parentId ?? null;
  for (const l of layers) {
    if (l.id === layer.id || l.kind === 'compose_scene') continue;
    if (l.rootComposeSceneId !== layer.rootComposeSceneId) continue;
    if ((l.parentId ?? null) !== parent) continue;
    if (!shown(l)) continue;
    const cfg = l.config;
    const w = toPxBasis(l.width, cfg, 'widthUnit', fw);
    const h = toPxBasis(l.height, cfg, 'heightUnit', fh);
    const left = edgeFromAnchor(
      l.anchorH,
      toPxBasis(l.x, cfg, 'xUnit', fw),
      w,
      fw
    );
    const top = edgeFromAnchor(
      l.anchorV,
      toPxBasis(l.y, cfg, 'yUnit', fh),
      h,
      fh
    );
    const cx = left + w / 2;
    const cy = top + h / 2;
    const r = (l.rotation * Math.PI) / 180;
    const c = Math.abs(Math.cos(r));
    const sn = Math.abs(Math.sin(r));
    const hw = (w / 2) * c + (h / 2) * sn;
    const hh = (w / 2) * sn + (h / 2) * c;
    x.push(cx - hw, cx, cx + hw);
    y.push(cy - hh, cy, cy + hh);
  }
  return { x, y };
}

/** {@link siblingSnapTargets} for a layer right now: the live replica, with
 *  clip and graph overrides applied and hidden layers (or ones in a hidden
 *  group) left out, as they are drawn. */
function siblingSnapTargetsNow(
  layer: ComposeLayerRecord,
  fw: number,
  fh: number
): SnapTargets {
  const all = effectiveLayersNow(composeLayersNow());
  const byId = new Map(all.map((l) => [l.id, l]));
  return siblingSnapTargets(layer, all, fw, fh, (l) => layerShownNow(l, byId));
}

/** Snap a proposed move (in the layer's stored units) so the layer's left /
 *  centre / right and top / centre / bottom pull onto the parent box's edges +
 *  centre when within `thresh` (canonical px). `fw`/`fh` are the parent box size
 *  in canonical px (the viewport, for a top-level layer). Returns the adjusted
 *  x/y plus the parent-local px positions of any guides that snapped. Pure —
 *  unit-tested in composeSnap.test.ts. */
export function snapLayerMove(
  xVal: number,
  yVal: number,
  layer: Pick<
    ComposeLayerRecord,
    'anchorH' | 'anchorV' | 'config' | 'width' | 'height'
  >,
  fw: number,
  fh: number,
  thresh: number,
  extra: SnapTargets = { x: [], y: [] }
): { x: number; y: number; vx: number[]; hy: number[] } {
  if (fw <= 0 || fh <= 0) return { x: xVal, y: yVal, vx: [], hy: [] };
  const cfg = layer.config;
  const wPx = toPxBasis(layer.width, cfg, 'widthUnit', fw);
  const hPx = toPxBasis(layer.height, cfg, 'heightUnit', fh);
  const vx: number[] = [];
  const hy: number[] = [];
  let x = xVal;
  let y = yVal;

  let xPx = toPxBasis(xVal, cfg, 'xUnit', fw);
  const left = edgeFromAnchor(layer.anchorH, xPx, wPx, fw);
  const sX = bestSnap(
    [left, left + wPx / 2, left + wPx],
    [0, fw / 2, fw, ...extra.x],
    thresh
  );
  if (sX) {
    const newLeft = left + sX.delta;
    xPx = anchorFromEdge(layer.anchorH, newLeft, wPx, fw);
    x = fromPxBasis(xPx, cfg, 'xUnit', fw);
    vx.push(sX.guide);
  }

  let yPx = toPxBasis(yVal, cfg, 'yUnit', fh);
  const top = edgeFromAnchor(layer.anchorV, yPx, hPx, fh);
  const sY = bestSnap(
    [top, top + hPx / 2, top + hPx],
    [0, fh / 2, fh, ...extra.y],
    thresh
  );
  if (sY) {
    const newTop = top + sY.delta;
    yPx = anchorFromEdge(layer.anchorV, newTop, hPx, fh);
    y = fromPxBasis(yPx, cfg, 'yUnit', fh);
    hy.push(sY.guide);
  }

  return { x, y, vx, hy };
}

/** Snap the moving edges of a resize to the parent box's edges + centre. `box`
 *  is the proposed rect in parent-local px; `moving` marks which edges the grab
 *  is dragging. Only the moving edge is pulled (the opposite, pinned edge stays),
 *  and the box never inverts. Returns the adjusted rect + guide positions. Pure —
 *  unit-tested in composeSnap.test.ts. */
export function snapResizeBox(
  box: { left: number; right: number; top: number; bottom: number },
  moving: { e: boolean; w: boolean; n: boolean; s: boolean },
  fw: number,
  fh: number,
  thresh: number,
  extra: SnapTargets = { x: [], y: [] }
): {
  left: number;
  right: number;
  top: number;
  bottom: number;
  vx: number[];
  hy: number[];
} {
  let { left, right, top, bottom } = box;
  const vx: number[] = [];
  const hy: number[] = [];
  const xTargets = [0, fw / 2, fw, ...extra.x];
  const yTargets = [0, fh / 2, fh, ...extra.y];

  if (moving.e) {
    const s = bestSnap([right], xTargets, thresh);
    if (s && s.guide > left) {
      right = s.guide;
      vx.push(s.guide);
    }
  }
  if (moving.w) {
    const s = bestSnap([left], xTargets, thresh);
    if (s && s.guide < right) {
      left = s.guide;
      vx.push(s.guide);
    }
  }
  if (moving.s) {
    const s = bestSnap([bottom], yTargets, thresh);
    if (s && s.guide > top) {
      bottom = s.guide;
      hy.push(s.guide);
    }
  }
  if (moving.n) {
    const s = bestSnap([top], yTargets, thresh);
    if (s && s.guide < bottom) {
      top = s.guide;
      hy.push(s.guide);
    }
  }
  return { left, right, top, bottom, vx, hy };
}

/** Suppress any active clip override on the given layer params so a manual
 *  gesture's value isn't masked by a paused/playing clip — same precedence the
 *  properties-panel edits use (manual edit overrules a paused clip). */
function suppressLayerParams(layerId: string, params: string[]): void {
  const store = useOverridesStore.getState();
  for (const p of params) store.suppressOverride('compose_layer', layerId, p);
}

/** Throttled preview emitter scoped to a single gesture. */
function makePreviewEmitter(id: string) {
  let last = 0;
  return (patch: Partial<ComposeLayerRecord>) => {
    const now = performance.now();
    if (now - last < PREVIEW_INTERVAL_MS) return;
    last = now;
    previewLayerFields(id, patch as Record<string, unknown>);
  };
}

/** Escape during a gesture cancels it: `cancel` runs instead of the commit.
 *  Listens in the capture phase and stops the key there, so the same press
 *  doesn't also clear the selection or close a window. Returns the remover. */
function onGestureEscape(cancel: () => void): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    cancel();
  };
  window.addEventListener('keydown', onKey, true);
  return () => window.removeEventListener('keydown', onKey, true);
}

/** Put a cancelled gesture back: drop the local live value and send the
 *  stored values on the preview channel so other tabs drop theirs too. */
function revertGesture(layer: ComposeLayerRecord, paths: string[]): void {
  const orig: Record<string, unknown> = {};
  for (const p of paths)
    orig[p] = (layer as unknown as Record<string, unknown>)[p];
  previewLayerFields(layer.id, orig);
  useLiveViewStore.getState().setLiveLayer(layer.id, null);
}

/** Shift while moving: keep only the larger of the two deltas, so the move
 *  runs along one axis. Pure. */
export function lockToAxis(dx: number, dy: number): { dx: number; dy: number } {
  return Math.abs(dx) >= Math.abs(dy) ? { dx, dy: 0 } : { dx: 0, dy };
}

/** Shift while rotating: whole 15° steps. Pure. */
export function snapRotation(deg: number): number {
  const r = Math.round(deg / 15) * 15;
  return r <= -180 ? r + 360 : r;
}

/** Shift while resizing: keep the start aspect ratio. A corner grab scales
 *  by whichever side grew more, keeping the opposite corner; a side grab sets
 *  the other side to match, centred on the box's start centre. `box` is the
 *  proposed rect in parent px, `w0`/`h0` the start size. Pure. */
export function keepAspectBox(
  box: { left: number; right: number; top: number; bottom: number },
  moving: { e: boolean; w: boolean; n: boolean; s: boolean },
  w0: number,
  h0: number
): { left: number; right: number; top: number; bottom: number } {
  if (w0 <= 0 || h0 <= 0) return box;
  const out = { ...box };
  const horiz = moving.e || moving.w;
  const vert = moving.n || moving.s;
  const w = box.right - box.left;
  const h = box.bottom - box.top;
  if (horiz && vert) {
    const k = Math.max(w / w0, h / h0);
    const nw = w0 * k;
    const nh = h0 * k;
    if (moving.e) out.right = out.left + nw;
    else out.left = out.right - nw;
    if (moving.s) out.bottom = out.top + nh;
    else out.top = out.bottom - nh;
  } else if (horiz) {
    const nh = (w / w0) * h0;
    const cy = (box.top + box.bottom) / 2;
    out.top = cy - nh / 2;
    out.bottom = cy + nh / 2;
  } else if (vert) {
    const nw = (h / h0) * w0;
    const cx = (box.left + box.right) / 2;
    out.left = cx - nw / 2;
    out.right = cx + nw / 2;
  }
  return out;
}

/** Sign multipliers so that "dragging towards the bottom-right of the screen"
 *  always increases width/height, regardless of which corner the layer is anchored to.
 *  For position: positive offset means "away from the anchored edge". */
function anchorSigns(layer: ComposeLayerRecord): { sx: number; sy: number } {
  return {
    sx: layer.anchorH === 'right' ? -1 : 1, // centre: +x is right, like left
    sy: layer.anchorV === 'bottom' ? -1 : 1,
  };
}

export type ResizeEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/** The coordinate frame a layer's stored x/y/width/height live in — its parent
 *  layer's box (or the viewport, for a root layer). `width`/`height` are the
 *  parent box dimensions in px (the basis for '%' fields); `angle` is the
 *  parent's accumulated rotation in radians, used to map screen-space pointer
 *  deltas into the parent's (possibly rotated) local axes so nested layers
 *  drag/resize relative to their parent. */
export interface ComposeFrame {
  width: number;
  height: number;
  angle?: number;
  /** Stage scale (letterbox fit). Screen-space pointer deltas are divided by
   *  this to convert to the stage's canonical pixel space. Defaults to 1. */
  scale?: number;
}

/** Convert a screen-space px delta to the field's stored unit. */
function deltaInUnit(
  dPx: number,
  config: Record<string, unknown>,
  unitKey: string,
  basis: number
): number {
  return config[unitKey] === '%' && basis > 0 ? (dPx / basis) * 100 : dPx;
}

/** Start a drag-move gesture. Returns the live patch as the pointer moves;
 *  caller is expected to apply it locally (optimistic) and persist on done. */
export function startDrag(
  e:
    | PointerEvent
    | {
        clientX: number;
        clientY: number;
        pointerId?: number;
        preventDefault?: () => void;
      },
  layer: ComposeLayerRecord,
  apply: (patch: Partial<ComposeLayerRecord>) => void,
  frame?: ComposeFrame
) {
  if (layer.config.locked === true) return;
  suppressLayerParams(layer.id, ['x', 'y']);
  const start = { x: e.clientX, y: e.clientY, lx: layer.x, ly: layer.y };
  const { sx, sy } = anchorSigns(layer);
  const emit = makePreviewEmitter(layer.id);
  const fw = frame?.width ?? 0;
  const fh = frame?.height ?? 0;
  // Map screen-space deltas into the parent's local axes so a layer nested under
  // a rotated parent still tracks the cursor along the parent's orientation.
  const pa = frame?.angle ?? 0;
  const cosP = Math.cos(pa);
  const sinP = Math.sin(pa);
  const scale = frame?.scale ?? 1;
  let last: Partial<ComposeLayerRecord> | null = null;
  // The other layers stay put during the drag: their lines once, at the start.
  const targets = siblingSnapTargetsNow(layer, fw, fh);

  const move = (ev: PointerEvent) => {
    const dxs = (ev.clientX - start.x) / scale;
    const dys = (ev.clientY - start.y) / scale;
    let dx = cosP * dxs + sinP * dys;
    let dy = -sinP * dxs + cosP * dys;
    // Shift: along one axis only.
    if (ev.shiftKey) ({ dx, dy } = lockToAxis(dx, dy));
    const xVal = start.lx + deltaInUnit(dx * sx, layer.config, 'xUnit', fw);
    const yVal = start.ly + deltaInUnit(dy * sy, layer.config, 'yUnit', fh);

    // Snap the layer's edges/centre to the parent box's edges/centre (the
    // viewport, for a top-level layer) and to the layers next to it. Off when
    // the toggle is disabled or Alt is held.
    const snapOn =
      useComposeViewStore.getState().composeSnapEnabled && !ev.altKey;
    const snapped = snapOn
      ? snapLayerMove(
          xVal,
          yVal,
          layer,
          fw,
          fh,
          SNAP_SCREEN_PX / (scale || 1),
          targets
        )
      : { x: xVal, y: yVal, vx: [], hy: [] };
    setSnapGuides({ vx: snapped.vx, hy: snapped.hy });

    last = { x: snapped.x, y: snapped.y };
    apply(last);
    emit(last);
  };
  const end = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    offEscape();
    clearSnapGuides();
  };
  const up = () => {
    end();
    if (last) commitLayerPatch(layer.id, last);
    // The committed write is in the replica now; stop showing the gesture.
    useLiveViewStore.getState().setLiveLayer(layer.id, null);
  };
  const offEscape = onGestureEscape(() => {
    end();
    if (last) revertGesture(layer, ['x', 'y']);
  });
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

/** Where a layer's stored x/y go for a screen-space pointer delta (no
 *  snapping): the delta is mapped into the parent's (possibly rotated) axes
 *  and its units. */
export function movedLayerPosition(
  layer: Pick<ComposeLayerRecord, 'x' | 'y' | 'anchorH' | 'anchorV' | 'config'>,
  frame: ComposeFrame | undefined,
  dxScreen: number,
  dyScreen: number
): { x: number; y: number } {
  const { sx, sy } = anchorSigns(layer as ComposeLayerRecord);
  const scale = frame?.scale ?? 1;
  const pa = frame?.angle ?? 0;
  const dxs = dxScreen / scale;
  const dys = dyScreen / scale;
  const dx = Math.cos(pa) * dxs + Math.sin(pa) * dys;
  const dy = -Math.sin(pa) * dxs + Math.cos(pa) * dys;
  return {
    x: layer.x + deltaInUnit(dx * sx, layer.config, 'xUnit', frame?.width ?? 0),
    y:
      layer.y + deltaInUnit(dy * sy, layer.config, 'yUnit', frame?.height ?? 0),
  };
}

/** Move several layers together (multi-select step 7): every layer follows
 *  the pointer by the same screen distance, each in its own parent's frame;
 *  locked layers stay. No snapping — one pull can't line up several boxes.
 *  The release commits them all as ONE undo step. */
export function startDragMany(
  e: { clientX: number; clientY: number },
  items: readonly { layer: ComposeLayerRecord; frame?: ComposeFrame }[]
) {
  const moving = items.filter((it) => it.layer.config.locked !== true);
  if (moving.length === 0) return;
  for (const it of moving) suppressLayerParams(it.layer.id, ['x', 'y']);
  const start = { x: e.clientX, y: e.clientY };
  const emits = new Map(
    moving.map((it) => [it.layer.id, makePreviewEmitter(it.layer.id)])
  );
  const last = new Map<string, { x: number; y: number }>();
  const store = () => useLiveViewStore.getState();

  const move = (ev: PointerEvent) => {
    let dx = ev.clientX - start.x;
    let dy = ev.clientY - start.y;
    // Shift: along one axis only.
    if (ev.shiftKey) ({ dx, dy } = lockToAxis(dx, dy));
    for (const it of moving) {
      const pos = movedLayerPosition(it.layer, it.frame, dx, dy);
      last.set(it.layer.id, pos);
      store().setLiveLayer(it.layer.id, pos);
      emits.get(it.layer.id)!(pos);
    }
  };
  const end = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    offEscape();
  };
  const up = () => {
    end();
    if (last.size)
      meshBatch(() => {
        for (const [id, pos] of last) commitLayerPatch(id, pos);
      });
    for (const it of moving) store().setLiveLayer(it.layer.id, null);
  };
  const offEscape = onGestureEscape(() => {
    end();
    for (const it of moving)
      if (last.has(it.layer.id)) revertGesture(it.layer, ['x', 'y']);
  });
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

/** Start a resize gesture from a specific edge/corner. */
export function startResize(
  e: PointerEvent | { clientX: number; clientY: number },
  layer: ComposeLayerRecord,
  edge: ResizeEdge,
  apply: (patch: Partial<ComposeLayerRecord>) => void,
  frame?: ComposeFrame
) {
  if (layer.config.locked === true) return;
  suppressLayerParams(layer.id, ['x', 'y']);
  const fw = frame?.width ?? 0;
  const fh = frame?.height ?? 0;
  const wUnit = (d: number) => deltaInUnit(d, layer.config, 'widthUnit', fw);
  const hUnit = (d: number) => deltaInUnit(d, layer.config, 'heightUnit', fh);
  const start = {
    x: e.clientX,
    y: e.clientY,
    lx: layer.x,
    ly: layer.y,
    w: layer.width,
    h: layer.height,
  };
  const emit = makePreviewEmitter(layer.id);
  // Which directions does this edge stretch in?
  const touchesWest = edge.includes('w');
  const touchesEast = edge.includes('e');
  const touchesNorth = edge.includes('n');
  const touchesSouth = edge.includes('s');
  let last: Partial<ComposeLayerRecord> | null = null;

  // Project screen-space deltas onto the layer's local axes so rotated layers
  // resize along their own edges. The layer's orientation in screen space is its
  // own rotation plus the parent's accumulated rotation. Axis-aligned, the
  // edge opposite the dragged one stays put, whatever the anchor. (A rotated
  // layer only changes size; its position isn't compensated.)
  const rad = (frame?.angle ?? 0) + (layer.rotation * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);
  const scale = frame?.scale ?? 1;
  // Only the axis-aligned case can pin the opposite edge.
  const axisAligned = Math.abs(rad) < 1e-6;
  // Start geometry in the parent's canonical px — the basis for edge snapping.
  const startWpx = toPxBasis(start.w, layer.config, 'widthUnit', fw);
  const startHpx = toPxBasis(start.h, layer.config, 'heightUnit', fh);
  const startXpx = toPxBasis(start.lx, layer.config, 'xUnit', fw);
  const startYpx = toPxBasis(start.ly, layer.config, 'yUnit', fh);
  const targets = siblingSnapTargetsNow(layer, fw, fh);

  const move = (ev: PointerEvent) => {
    const dxs = (ev.clientX - start.x) / scale;
    const dys = (ev.clientY - start.y) / scale;
    const dxl = cosR * dxs + sinR * dys;
    const dyl = -sinR * dxs + cosR * dys;
    const patch: Partial<ComposeLayerRecord> = {};
    let guides = { vx: [] as number[], hy: [] as number[] };

    if (!axisAligned || fw <= 0 || fh <= 0) {
      // Rotated (or no parent frame to measure against): only the size
      // changes, along the layer's own axes; the position stays.
      if (touchesEast) patch.width = Math.max(0, start.w + wUnit(dxl));
      else if (touchesWest) patch.width = Math.max(0, start.w - wUnit(dxl));
      if (touchesSouth) patch.height = Math.max(0, start.h + hUnit(dyl));
      else if (touchesNorth) patch.height = Math.max(0, start.h - hUnit(dyl));
      // Shift: keep the aspect ratio, scaled by the side that grew more.
      if (ev.shiftKey && start.w > 0 && start.h > 0) {
        const k = Math.max(
          patch.width !== undefined ? patch.width / start.w : 0,
          patch.height !== undefined ? patch.height / start.h : 0
        );
        patch.width = start.w * k;
        patch.height = start.h * k;
      }
    } else {
      // Axis-aligned: move the dragged edges of the box in parent px — the
      // opposite edge stays put, whatever the anchor — then express the box
      // back as size + anchored offset.
      const left0 = edgeFromAnchor(layer.anchorH, startXpx, startWpx, fw);
      const top0 = edgeFromAnchor(layer.anchorV, startYpx, startHpx, fh);
      let box = {
        left: left0,
        right: left0 + startWpx,
        top: top0,
        bottom: top0 + startHpx,
      };
      if (touchesEast) box.right = Math.max(box.left, box.right + dxs);
      else if (touchesWest) box.left = Math.min(box.right, box.left + dxs);
      if (touchesSouth) box.bottom = Math.max(box.top, box.bottom + dys);
      else if (touchesNorth) box.top = Math.min(box.bottom, box.top + dys);

      // Snap the moving edge(s) to the parent box's edges + centre and the
      // layers next to it. Off when the toggle is disabled or Alt held.
      if (!ev.altKey && useComposeViewStore.getState().composeSnapEnabled) {
        const snapped = snapResizeBox(
          box,
          {
            e: touchesEast,
            w: touchesWest,
            n: touchesNorth,
            s: touchesSouth,
          },
          fw,
          fh,
          SNAP_SCREEN_PX / (scale || 1),
          targets
        );
        guides = { vx: snapped.vx, hy: snapped.hy };
        box = snapped;
      }
      // Shift: keep the aspect ratio (both sides change).
      const keep = ev.shiftKey && startWpx > 0 && startHpx > 0;
      if (keep)
        box = keepAspectBox(
          box,
          {
            e: touchesEast,
            w: touchesWest,
            n: touchesNorth,
            s: touchesSouth,
          },
          startWpx,
          startHpx
        );

      const cfg = layer.config;
      if (keep || touchesEast || touchesWest) {
        const wPx = Math.max(0, box.right - box.left);
        patch.width = fromPxBasis(wPx, cfg, 'widthUnit', fw);
        patch.x = fromPxBasis(
          anchorFromEdge(layer.anchorH, box.left, wPx, fw),
          cfg,
          'xUnit',
          fw
        );
      }
      if (keep || touchesNorth || touchesSouth) {
        const hPx = Math.max(0, box.bottom - box.top);
        patch.height = fromPxBasis(hPx, cfg, 'heightUnit', fh);
        patch.y = fromPxBasis(
          anchorFromEdge(layer.anchorV, box.top, hPx, fh),
          cfg,
          'yUnit',
          fh
        );
      }
    }
    setSnapGuides(guides);

    last = patch;
    apply(patch);
    emit(patch);
  };
  const end = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    offEscape();
    clearSnapGuides();
  };
  const up = () => {
    end();
    if (last) commitLayerPatch(layer.id, last);
    // The committed write is in the replica now; stop showing the gesture.
    useLiveViewStore.getState().setLiveLayer(layer.id, null);
  };
  const offEscape = onGestureEscape(() => {
    end();
    if (last) revertGesture(layer, ['x', 'y', 'width', 'height']);
  });
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

/** Start a rotation gesture. Rotation is measured in degrees clockwise around the layer center.
 *  `centre` is the layer centre in screen-client coords. */
export function startRotate(
  e: PointerEvent | { clientX: number; clientY: number },
  layer: ComposeLayerRecord,
  centre: { x: number; y: number },
  apply: (patch: Partial<ComposeLayerRecord>) => void
) {
  if (layer.config.locked === true) return;
  suppressLayerParams(layer.id, ['rotation']);
  const cx = centre.x;
  const cy = centre.y;
  const startAngle =
    (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
  const startRotation = layer.rotation;
  const emit = makePreviewEmitter(layer.id);
  let last: Partial<ComposeLayerRecord> | null = null;

  const move = (ev: PointerEvent) => {
    const a = (Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI;
    let next = startRotation + (a - startAngle);
    // Normalize to (-180, 180]
    while (next > 180) next -= 360;
    while (next <= -180) next += 360;
    // Shift: whole 15° steps.
    last = {
      rotation: ev.shiftKey ? snapRotation(next) : Math.round(next * 10) / 10,
    };
    apply(last);
    emit(last);
  };
  const end = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    offEscape();
  };
  const up = () => {
    end();
    if (last) commitLayerPatch(layer.id, last);
    // The committed write is in the replica now; stop showing the gesture.
    useLiveViewStore.getState().setLiveLayer(layer.id, null);
  };
  const offEscape = onGestureEscape(() => {
    end();
    if (last) revertGesture(layer, ['rotation']);
  });
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}
