import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useSelectionStore } from '../../store/selectionStore';
import { useComposeViewStore } from '../../store/composeViewStore';
import { useLiveViewStore } from '../../store/liveViewStore';
import { type ComposeLayerRecord } from '../../api/client';
import { startDrag, startDragMany } from './composeLayerInteractions';
import { topmostIds } from '../../store/listSelection';
import { cyclePickAt } from './composePickCycle';
import {
  composeSceneStartDrag,
  composeSceneApplyWheel,
} from './ComposeSceneInteractions';
import {
  composeViewportRect,
  composeStageScale,
  clientPointInLayerFrame,
  hoverLayerAt,
  layersAtClientPoint,
  layerParentFrame,
  layerShownNow,
  selectionMovableAt,
} from './composeHitTest';
import type { ComposeFrame } from './composeLayerInteractions';
import { ContextMenu } from './ContextMenu';
import { useComposeLayerMenu } from './composeLayerMenu';
import { composeLayersNow } from '../../mesh/compose';
import { effectiveLayersNow } from './composeGeometry';
import { useComposeKeys } from './composeKeys';
import { nodeLockedNow } from './nodeLock';

const DRAG_THRESHOLD_PX = 3;

interface ComposeEventCaptureProps {
  /** The viewport container. The capture div fills its bounds. */
  viewportRef: RefObject<HTMLDivElement>;
  /** The layer under the pointer while no button is pressed (null when none,
   *  or while dragging), for the hover outline. */
  onHover?: (layerId: string | null) => void;
}

/** A single full-viewport invisible div that captures every pointer and wheel
 *  event in the compose view and dispatches them deliberately:
 *
 *  - On pointerdown: distinguish click vs drag via threshold.
 *    - Click → cyclePickAt: walks every pickable under the cursor (front-to-back)
 *      via elementsFromPoint + the 3D-scene picker and cycles selection.
 *    - Drag → routes to the currently-selected target: a compose layer's drag/
 *      resize/rotate (handled by the selection chrome's gestures, started here
 *      by calling the same startDrag function), or a 3D node's viewport-plane
 *      drag via composeSceneStartDrag (dispatched across the per-camera_view
 *      interaction registry). If nothing's selected, the cycle picks the
 *      topmost slot and that becomes the drag target.
 *  - On wheel: forwards to composeSceneApplyWheel (3D dolly along cursor ray).
 *
 *  Lives above the canvas and layer DOM (which are all pointer-events:none) but
 *  below the selection chrome (which has its own precise handles for resize/
 *  rotate). The chrome's drag body is no longer needed for moves — drags from
 *  the capture overlay handle that. */
export function ComposeEventCapture({
  viewportRef,
  onHover,
}: ComposeEventCaptureProps) {
  const captureRef = useRef<HTMLDivElement>(null);
  const onHoverRef = useRef(onHover);
  onHoverRef.current = onHover;
  // 'move' over the selected layer's body, where a drag moves it.
  const [cursor, setCursor] = useState<'default' | 'move'>('default');
  // Arrow nudges the selected layers, Escape clears the selection.
  useComposeKeys(parentFrameFor);
  // The layer menu (composeLayerMenu.ts), the same as the layer's tree row:
  // for `layerId`, or for the selection when several layers are selected and
  // `layerId` is one of them.
  const menuFor = useComposeLayerMenu();
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    layerId: string;
  } | null>(null);

  // Right-click on the stage never shows the browser's menu. Over a layer
  // (the topmost a click could pick: locked layers are skipped, as by a left
  // click) it opens that layer's menu, selecting it first unless it is
  // already selected; over a camera view's 3D objects that is the camera
  // view's menu (decision 37). Several layers selected and one of them under
  // the pointer: the selection's menu. Over empty stage, nothing.
  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const target = contextMenuTarget(e.clientX, e.clientY);
    if (!target) return;
    const store = useSelectionStore.getState();
    if (!target.inSelection) {
      store.select('compose_layer', target.layerId, 'replace');
      store.selectNode(null);
    }
    setCtxMenu({ x: e.clientX, y: e.clientY, layerId: target.layerId });
  };

  useEffect(() => {
    const el = captureRef.current;
    if (!el) return;

    // Hover: the layer a click would pick gets an outline, and the cursor
    // says 'move' over the selected layer. Hit-tested once per frame.
    let hoverFrame = 0;
    let lastHover: string | null = null;
    let lastCursor: 'default' | 'move' = 'default';
    const setHover = (id: string | null, cur: 'default' | 'move') => {
      if (id !== lastHover) {
        lastHover = id;
        onHoverRef.current?.(id);
      }
      if (cur !== lastCursor) {
        lastCursor = cur;
        setCursor(cur);
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (e.buttons !== 0) {
        cancelAnimationFrame(hoverFrame);
        hoverFrame = 0;
        setHover(null, lastCursor);
        return;
      }
      const { clientX, clientY } = e;
      if (hoverFrame) cancelAnimationFrame(hoverFrame);
      hoverFrame = requestAnimationFrame(() => {
        hoverFrame = 0;
        const h = hoverAt(clientX, clientY);
        setHover(h.layerId, h.cursor);
      });
    };
    const onPointerLeave = () => {
      cancelAnimationFrame(hoverFrame);
      hoverFrame = 0;
      setHover(null, 'default');
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      setHover(null, lastCursor);
      const start = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
      let dragging = false;

      const onMove = (ev: PointerEvent) => {
        if (dragging) return;
        const dx = ev.clientX - start.x;
        const dy = ev.clientY - start.y;
        if (
          Math.abs(dx) < DRAG_THRESHOLD_PX &&
          Math.abs(dy) < DRAG_THRESHOLD_PX
        )
          return;
        dragging = true;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        startDragOnCurrentTarget(start.x, start.y, start.pointerId);
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        if (dragging) return;
        cyclePickAt(start.x, start.y);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    };

    const onWheel = (ev: WheelEvent) => {
      // Alt+wheel zooms the canvas (ComposeView).
      if (ev.altKey) return;
      const store = useSelectionStore.getState();
      if (!store.selectedNodeId) return;
      // A locked node isn't moved, so the wheel is left alone.
      if (nodeLockedNow(store.selectedNodeId)) return;
      // Don't dolly through a camera_view whose 3D interaction is locked.
      const topId = layerUnderCursor(ev.clientX, ev.clientY);
      const topLayer = topId
        ? composeLayersNow().find((l) => l.id === topId)
        : null;
      if (topLayer?.kind === 'camera_view' && topLayer.config.locked3d === true)
        return;
      ev.preventDefault();
      composeSceneApplyWheel(
        ev.deltaY,
        ev.clientX,
        ev.clientY,
        ev.ctrlKey,
        ev.shiftKey
      );
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerleave', onPointerLeave);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      cancelAnimationFrame(hoverFrame);
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerleave', onPointerLeave);
      el.removeEventListener('wheel', onWheel);
      if (lastHover) onHoverRef.current?.(null);
    };
  }, [viewportRef]);

  return (
    <>
      <div
        ref={captureRef}
        onContextMenu={onContextMenu}
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: 50,
          background: 'transparent',
          cursor,
        }}
      />
      {/* Rendered into <body>: the stage is CSS-scaled for the zoom, and a
          fixed-position menu inside a transformed element would be placed
          and scaled relative to it. */}
      {ctxMenu &&
        createPortal(
          <ContextMenu
            x={ctxMenu.x}
            y={ctxMenu.y}
            onClose={() => setCtxMenu(null)}
            items={menuFor(ctxMenu.layerId)}
          />,
          document.body
        )}
    </>
  );
}

/** The coordinate frame a layer's x/y live in — its parent box (or the
 *  viewport for a root layer) — used to convert screen-space drag deltas into
 *  the layer's stored units and to project them through a rotated parent. */
function parentFrameFor(layer: ComposeLayerRecord): ComposeFrame | undefined {
  const rect = composeViewportRect.current?.();
  if (!rect) return undefined;
  // rect is the on-screen (scaled) stage rect; divide by the stage scale to get
  // the parent frame in canonical px, and pass the scale so screen-space drag
  // deltas are converted back to canonical.
  const s = composeStageScale.current?.() ?? 1;
  // The parent as shown (clip and graph overrides applied), as the selection
  // overlay hands to resize and rotate.
  const byId = new Map(
    effectiveLayersNow(composeLayersNow()).map((l) => [l.id, l] as const)
  );
  const pf = layerParentFrame(
    { width: rect.width / s, height: rect.height / s },
    layer,
    byId
  );
  return { width: pf.hx * 2, height: pf.hy * 2, angle: pf.angle, scale: s };
}

/** Drag routing on the *current* selection at the moment the drag is detected.
 *
 *  Priority:
 *  1. If the cursor is over a camera_view layer AND a 3D node is selected,
 *     the drag manipulates that 3D node (in-border 3D editing).
 *  2. Else if a compose layer is selected, MOVE it — from anywhere in the
 *     viewport, including outside its own border or over empty space. This is
 *     what lets a camera_view layer be repositioned without its 3D interaction
 *     swallowing the drag: grab outside the 3D area and drag.
 *     A selected layer that isn't shown (it, or a layer enclosing it, is
 *     hidden) moves only when the drag starts on its outline — its selection
 *     chrome; anywhere else the viewport goes on as if nothing were selected
 *     (decided by the user, 2026-12-23).
 *  3. Else if a 3D node is selected, drag it.
 *  4. Else cycle-pick the topmost slot under the cursor and drag that. */
function startDragOnCurrentTarget(x: number, y: number, pointerId: number) {
  const store = useSelectionStore.getState();
  const storeLive = useLiveViewStore.getState();
  const topId = layerUnderCursor(x, y);
  const topLayer = topId
    ? composeLayersNow().find((l) => l.id === topId)
    : null;
  const overCameraView = topLayer?.kind === 'camera_view';
  const cameraView3dLocked =
    overCameraView && topLayer?.config.locked3d === true;

  // 1. 3D editing inside a camera_view (unless its 3D interaction is locked).
  if (overCameraView && !cameraView3dLocked && store.selectedNodeId) {
    if (composeSceneStartDrag(store.selectedNodeId, x, y, pointerId)) return;
  }

  // 2. Move the selected compose layer from anywhere — several selected
  //    move together (multi-select step 7). A selected layer that isn't
  //    shown is moved only by its outline.
  const many = store.selections.compose_layer?.ids;
  const selectedLayerId = store.selectedComposeLayerId;
  const movable = !!selectedLayerId && movableFrom(selectedLayerId, x, y);
  if (movable && many && many.length > 1 && many.includes(selectedLayerId!)) {
    const all = composeLayersNow();
    const byId = new Map(all.map((l) => [l.id, l]));
    const items = topmostIds(many, (id) => byId.get(id)?.parentId ?? null)
      .map((id) => byId.get(id))
      .filter((l): l is ComposeLayerRecord => !!l)
      .map((layer) => ({ layer, frame: parentFrameFor(layer) }));
    startDragMany({ clientX: x, clientY: y }, items);
    return;
  }
  if (movable) {
    const layer = composeLayersNow().find(
      (l) => l.id === store.selectedComposeLayerId
    );
    if (layer) {
      const apply = (patch: Partial<ComposeLayerRecord>) =>
        storeLive.setLiveLayer(layer.id, patch);
      startDrag(
        { clientX: x, clientY: y, pointerId },
        layer,
        apply,
        parentFrameFor(layer)
      );
      return;
    }
  }

  // 3. Drag the selected 3D node.
  if (store.selectedNodeId) {
    if (composeSceneStartDrag(store.selectedNodeId, x, y, pointerId)) return;
  }

  // 4. Nothing useful selected: cycle to pick the topmost slot, then drag it.
  cyclePickAt(x, y);
  const s2 = useSelectionStore.getState();
  const s2Live = useLiveViewStore.getState();
  if (s2.selectedComposeLayerId) {
    const layer = composeLayersNow().find(
      (l) => l.id === s2.selectedComposeLayerId
    );
    if (layer) {
      const apply = (patch: Partial<ComposeLayerRecord>) =>
        s2Live.setLiveLayer(layer.id, patch);
      startDrag(
        { clientX: x, clientY: y, pointerId },
        layer,
        apply,
        parentFrameFor(layer)
      );
    }
  } else if (s2.selectedNodeId) {
    composeSceneStartDrag(s2.selectedNodeId, x, y, pointerId);
  }
}

/** What the pointer at (x, y) hovers: the layer a click would pick, and the
 *  cursor — 'move' over the body of the selected layer (shown and not
 *  locked), where a drag moves it. */
function hoverAt(
  x: number,
  y: number
): { layerId: string | null; cursor: 'default' | 'move' } {
  const rect = composeViewportRect.current?.();
  if (!rect) return { layerId: null, cursor: 'default' };
  const store = useSelectionStore.getState();
  const storeComposeView = useComposeViewStore.getState();
  const all = composeLayersNow();
  const layers = all.filter(
    (l) => l.rootComposeSceneId === storeComposeView.activeComposeSceneId
  );
  const layerId = hoverLayerAt(rect, layers, x, y);
  const selId = store.selectedComposeLayerId;
  const sel = selId ? layers.find((l) => l.id === selId) : undefined;
  const byId = new Map(all.map((l) => [l.id, l] as const));
  const overSelected =
    !!sel &&
    sel.config.locked !== true &&
    layerShownNow(sel, byId) &&
    clientPointInLayerFrame(rect, layers, sel.id, x, y);
  return { layerId, cursor: overSelected ? 'move' : 'default' };
}

/** {@link selectionMovableAt} for the live viewport. */
function movableFrom(layerId: string, x: number, y: number): boolean {
  const rect = composeViewportRect.current?.();
  return !rect || selectionMovableAt(rect, composeLayersNow(), layerId, x, y);
}

/** Return the id of the topmost compose layer at the given client coords. */
function layerUnderCursor(x: number, y: number): string | null {
  const rect = composeViewportRect.current?.();
  if (!rect) return null;
  const store = useComposeViewStore.getState();
  const visible = composeLayersNow().filter(
    (l) => l.rootComposeSceneId === store.activeComposeSceneId
  );
  const ids = layersAtClientPoint(rect, visible, x, y);
  return ids[0] ?? null;
}

/** Which layer a right-click at (x, y) opens the menu for: the topmost layer
 *  a click could pick there (not locked), or — with several layers selected
 *  and one of them under the pointer — that selected one, so the menu acts
 *  on the selection. Null over empty stage. */
export function contextMenuTarget(
  x: number,
  y: number
): { layerId: string; inSelection: boolean } | null {
  const rect = composeViewportRect.current?.();
  if (!rect) return null;
  const store = useSelectionStore.getState();
  const storeComposeView = useComposeViewStore.getState();
  const layers = composeLayersNow().filter(
    (l) => l.rootComposeSceneId === storeComposeView.activeComposeSceneId
  );
  const ids = layersAtClientPoint(rect, layers, x, y);
  const selected = store.selections.compose_layer?.ids ?? [];
  if (selected.length > 1) {
    const hit = ids.find((id) => selected.includes(id));
    if (hit) return { layerId: hit, inSelection: true };
  }
  const byId = new Map(layers.map((l) => [l.id, l] as const));
  const top = ids.find((id) => byId.get(id)?.config.locked !== true);
  if (!top) return null;
  return {
    layerId: top,
    inSelection: selected.includes(top) || store.selectedComposeLayerId === top,
  };
}
