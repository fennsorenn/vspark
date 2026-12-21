/**
 * The frame an element carries (image, video, camera view, browser, feed;
 * themes plan phase 3, user decision 2026-12-16: a frame is part of the
 * element, drawn inside its box). `config.frame` holds an ElementFrame — a
 * frame look's reference with the element's own values, or (Custom, `id`
 * null) the element's own code — or null for no frame.
 */
import {
  canHaveFrame,
  defaultFrameFor,
  findLook,
  resolveElementFrame,
  type ElementFrame,
  type Look,
  type LookRef,
  type Theme,
} from '@vspark/shared/looks';
import { commitLayerPath, previewLayerPath } from '../../mesh/layerWrites';
import { pickFrameLook, pickedLook } from './composeFrame';

export interface FramedLayerLike {
  id: string;
  kind: string;
  config: Record<string, unknown>;
}

/** The element's frame, or null. */
export function elementFrameOf(layer: FramedLayerLike): ElementFrame | null {
  if (!canHaveFrame(layer.kind)) return null;
  const f = layer.config?.frame;
  return f && typeof f === 'object' ? (f as ElementFrame) : null;
}

/** The element's look (`config.look`: a widget's, a feed's, an image's),
 *  which a "From look" frame follows. */
export function contentLookOf(layer: FramedLayerLike): LookRef | undefined {
  const l = layer.config?.look;
  return l && typeof l === 'object' ? (l as LookRef) : undefined;
}

/** What the element's frame draws (a "From look" frame through its look),
 *  or null: no frame. */
export function drawnElementFrame(
  layer: FramedLayerLike,
  looks: readonly Look[]
): ReturnType<typeof resolveElementFrame> {
  return resolveElementFrame(
    elementFrameOf(layer),
    contentLookOf(layer),
    looks
  );
}

/** The frame the element shows as one plain reference: a "From look"
 *  frame as its frame look with the look's values for it under the
 *  element's own (what switching away or saving it keeps). */
export function shownElementFrame(
  layer: FramedLayerLike,
  looks: readonly Look[]
): ElementFrame | null {
  const frame = elementFrameOf(layer);
  if (!frame?.fromLook) return frame;
  const drawn = drawnElementFrame(layer, looks);
  if (!drawn) return null;
  const named = findLook(contentLookOf(layer)?.id, looks)?.frame?.vars ?? {};
  const vars: ElementFrame['vars'] = {};
  for (const [k, v] of Object.entries({ ...named, ...frame.vars }))
    if (v !== null && v !== undefined) vars[k] = v;
  return { id: drawn.frame.id, vars };
}

/** Put `frame` on the element (null removes it). */
export function setElementFrame(
  layerId: string,
  frame: ElementFrame | null
): void {
  commitLayerPath(layerId, 'config.frame', frame);
}

/** Write `path` inside the element's frame (`vars.color`, `css`). */
export function writeElementFrame(
  layer: FramedLayerLike,
  path: string,
  value: unknown
): void {
  if (!elementFrameOf(layer)) return;
  commitLayerPath(layer.id, `config.frame.${path}`, value);
}

export function previewElementFrame(
  layer: FramedLayerLike,
  path: string,
  value: unknown
): void {
  if (!elementFrameOf(layer)) return;
  previewLayerPath(layer.id, `config.frame.${path}`, value);
}

/** Switch the element's frame to look `id` (null: Custom, the look's code
 *  copied onto the element). */
export function pickElementFrame(
  layer: FramedLayerLike,
  id: string | null,
  looks: readonly Look[]
): void {
  const cur = shownElementFrame(layer, looks);
  const r = pickedLook(cur ?? undefined, cur ?? {}, id, looks);
  setElementFrame(layer.id, {
    ...r.ref,
    ...(r.template !== undefined ? { template: r.template, css: r.css } : {}),
  });
}

/** The `config.frame` a new element of `kind` starts with (`noFrame`: the
 *  user asked for none, Alt held on drop). Undefined for kinds without
 *  frames, so their config stays as it was. */
export function initialFrame(
  kind: string,
  themes: readonly Theme[],
  noFrame = false
): ElementFrame | null | undefined {
  if (!canHaveFrame(kind)) return undefined;
  return noFrame ? null : defaultFrameFor(kind, themes);
}

/** Whether a look can be dropped onto a layer of `kind`: a frame layer
 *  takes it as its look, a framed kind as its frame. */
export function takesFrameLook(kind: string): boolean {
  return kind === 'frame' || canHaveFrame(kind);
}

/** A frame look dropped onto a layer (from the Looks dock). Returns whether
 *  the layer took it. */
export function applyLookToLayer(
  layer: FramedLayerLike & { assetId?: string | null },
  lookId: string,
  looks: readonly Look[]
): boolean {
  if (findLook(lookId, looks)?.kind !== 'frame') return false;
  if (layer.kind === 'frame') {
    pickFrameLook(layer, lookId, looks);
    return true;
  }
  if (!canHaveFrame(layer.kind)) return false;
  pickElementFrame(layer, lookId, looks);
  return true;
}
