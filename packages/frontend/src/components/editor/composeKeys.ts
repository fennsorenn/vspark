/**
 * Compose view keys: Arrow nudges the selected layers 1 px (Shift: 10 px),
 * Escape clears the layer selection, Ctrl+Shift+↑ / Ctrl+Shift+↓ bring the
 * selected layer to the front / send it to the back of its level, Ctrl+↑ /
 * Ctrl+↓ move it one step forward / backward, Ctrl+G groups the
 * selected layers and Ctrl+Shift+G ungroups the selected groups. A gesture in progress takes Escape
 * itself (composeLayerInteractions cancels it), so this only sees Escape when
 * nothing is being dragged.
 */
import { useEffect } from 'react';
import { useSelectionStore } from '../../store/selectionStore';
import { useOverridesStore } from '../../store/overridesStore';
import { useLiveViewStore } from '../../store/liveViewStore';
import { type ComposeLayerRecord } from '../../api/client';
import { composeLayersNow } from '../../mesh/compose';
import { commitLayerPatch, previewLayerFields } from '../../mesh/layerWrites';
import { meshBatch } from '../../mesh/peer';
import { topmostIds } from '../../store/listSelection';
import { isTypingTarget } from '../../lib/keys';
import { inEscapeScope, overlayOpen } from '../../hooks/useEscapeKey';
import { restackLayer, type RestackTarget } from './composeOrder';
import { groupLayers, selectedLayerIds, ungroupLayers } from './composeGroup';
import {
  movedLayerPosition,
  type ComposeFrame,
} from './composeLayerInteractions';
import { parentElementId } from '../../mesh/tree';

/** Idle time after the last arrow press before the nudges are written: a
 *  burst of presses is one write, one undo step. */
export const NUDGE_COMMIT_MS = 500;

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Whether a view-wide key should be left to whatever has focus.
 *  `modified` = the key is a Ctrl/⌘ shortcut of ours (the restack arrows). */
function keyBelongsElsewhere(e: KeyboardEvent, modified = false): boolean {
  if (e.defaultPrevented || e.altKey) return true;
  if (!modified && (e.ctrlKey || e.metaKey)) return true;
  if (isTypingTarget(e.target) || overlayOpen()) return true;
  // Focus inside a floating window: Escape closes it, arrows stay with it.
  if (inEscapeScope(e.target)) return true;
  const el = e.target as HTMLElement | null;
  // Menus, list boxes and the logic graph canvas use the arrows themselves.
  return !!el?.closest?.('[role="menu"], [role="listbox"], .react-flow');
}

/** Ctrl+↑ / Ctrl+↓ (⌘ on a Mac) move the layer one step forward / backward,
 *  with Shift all the way to the front / back. Arrow keys exist on every
 *  layout (the earlier Ctrl+] / Ctrl+[ were Ctrl++ and Ctrl+Ü on German
 *  QWERTZ). Returns where to move, or null for any other key. */
export function restackKey(e: KeyboardEvent): RestackTarget | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  if (e.key === 'ArrowUp') return e.shiftKey ? 'front' : 'forward';
  if (e.key === 'ArrowDown') return e.shiftKey ? 'back' : 'backward';
  return null;
}

/** Ctrl+G / Ctrl+Shift+G (⌘ on a Mac), matched by the physical key. Returns which, or null for any other key. */
export function groupKey(e: KeyboardEvent): 'group' | 'ungroup' | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.code !== 'KeyG') return null;
  return e.shiftKey ? 'ungroup' : 'group';
}

/** Restack one selected layer (with several selected, the keys do
 *  nothing). True when the key was used. */
function restackSelected(to: RestackTarget): boolean {
  const st = useSelectionStore.getState();
  const many = st.selections.compose_layer?.ids ?? [];
  const id = st.selectedComposeLayerId;
  if (!id || many.length > 1) return false;
  restackLayer(id, to);
  return true;
}

/** The layers a nudge moves: the selection (only the outermost of nested
 *  ones, so a child doesn't move twice), else the one selected layer; locked
 *  layers stay. */
function nudgeTargets(): ComposeLayerRecord[] {
  const st = useSelectionStore.getState();
  const all = composeLayersNow();
  const byId = new Map(all.map((l) => [l.id, l]));
  const many = st.selections.compose_layer?.ids ?? [];
  const ids = many.length
    ? topmostIds(many, (id) => parentElementId(byId.get(id)))
    : st.selectedComposeLayerId
      ? [st.selectedComposeLayerId]
      : [];
  return ids
    .map((id) => byId.get(id))
    .filter((l): l is ComposeLayerRecord => !!l && l.config.locked !== true);
}

/** Collects a burst of nudges and writes them as one step. `frameFor` gives a
 *  layer's parent frame (its size for % units and its rotation). */
export function createNudger(
  frameFor: (layer: ComposeLayerRecord) => ComposeFrame | undefined
) {
  const pending = new Map<string, { x: number; y: number }>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!pending.size) return;
    const writes = [...pending];
    pending.clear();
    meshBatch(() => {
      for (const [id, pos] of writes) commitLayerPatch(id, pos);
    });
    const st = useLiveViewStore.getState();
    for (const [id] of writes) st.setLiveLayer(id, null);
  };

  /** Move the targets by (dx, dy) stage px on screen. */
  const nudge = (dx: number, dy: number): boolean => {
    const layers = nudgeTargets();
    if (!layers.length) return false;
    const st = useOverridesStore.getState();
    const stLive = useLiveViewStore.getState();
    for (const layer of layers) {
      const base = pending.get(layer.id) ?? { x: layer.x, y: layer.y };
      const frame = frameFor(layer);
      // Arrow steps are stage px, not screen px: no stage scale.
      const pos = movedLayerPosition(
        { ...layer, ...base },
        frame ? { ...frame, scale: 1 } : undefined,
        dx,
        dy
      );
      st.suppressOverride('compose_layer', layer.id, 'x');
      st.suppressOverride('compose_layer', layer.id, 'y');
      pending.set(layer.id, pos);
      stLive.setLiveLayer(layer.id, pos);
      previewLayerFields(layer.id, pos);
    }
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, NUDGE_COMMIT_MS);
    return true;
  };

  return { nudge, flush };
}

/** Installs the compose view's keys while the view is mounted. */
export function useComposeKeys(
  frameFor: (layer: ComposeLayerRecord) => ComposeFrame | undefined
): void {
  useEffect(() => {
    const nudger = createNudger(frameFor);
    const onKey = (e: KeyboardEvent) => {
      const grouping = groupKey(e);
      if (grouping) {
        if (e.defaultPrevented || isTypingTarget(e.target) || overlayOpen())
          return;
        const ids = selectedLayerIds();
        if (!ids.length) return;
        // With layers selected the key is ours, even when it can't group
        // them (the menu entry says why): no browser "find next".
        e.preventDefault();
        if (grouping === 'group') groupLayers(ids);
        else ungroupLayers(ids);
        return;
      }
      const restack = restackKey(e);
      if (restack) {
        // Arrow keys: left to menus, lists, the logic canvas and floating
        // windows like the plain arrows.
        if (keyBelongsElsewhere(e, true)) return;
        if (restackSelected(restack)) e.preventDefault();
        return;
      }
      if (keyBelongsElsewhere(e)) return;
      const dir = ARROWS[e.key];
      if (dir) {
        const step = e.shiftKey ? 10 : 1;
        if (nudger.nudge(dir[0] * step, dir[1] * step)) e.preventDefault();
        return;
      }
      if (e.key === 'Escape') {
        const st = useSelectionStore.getState();
        if (
          st.selectedComposeLayerId ||
          st.selections.compose_layer?.ids.length
        ) {
          e.preventDefault();
          st.clearSelection('compose_layer');
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      nudger.flush();
    };
  }, [frameFor]);
}
