/**
 * Frame layers draw a frame look (@vspark/shared/looks, plan:
 * dev-notes/plans/themes.md): `config.look` names the look and holds the
 * frame's own values; `look.id` null is Custom — the frame's own
 * `config.template` / `config.css`.
 *
 * A config from before looks (`mode` / `style` / `color` / …: an old preset, a
 * layer made through the REST API) is read as the look it would have become
 * (migration 060), and its first edit stores the new shape.
 */
import {
  FRAME_LOOK_IDS,
  findLook,
  frameConfigWithLook,
  type Look,
  type LookRef,
  type VarValue,
} from '@vspark/shared/looks';
import { commitLayerPath, previewLayerPath } from '../../mesh/layerWrites';

export interface FrameLayerLike {
  id: string;
  config: Record<string, unknown>;
  assetId?: string | null;
}

/** The frame's config in the look shape (converted when it is old). */
export function frameConfig(layer: FrameLayerLike): {
  config: Record<string, unknown>;
  legacy: boolean;
} {
  const converted = frameConfigWithLook(layer.config, layer.assetId ?? null);
  return converted
    ? { config: converted, legacy: true }
    : { config: layer.config, legacy: false };
}

/** The frame's look reference and own code. */
export function frameLookOf(layer: FrameLayerLike): {
  ref: LookRef;
  own: { template?: string; css?: string };
} {
  const { config } = frameConfig(layer);
  return {
    ref: (config.look as LookRef) ?? { id: FRAME_LOOK_IDS.solid, vars: {} },
    own: {
      template: typeof config.template === 'string' ? config.template : '',
      css: typeof config.css === 'string' ? config.css : '',
    },
  };
}

/** Write `value` at `path` inside the frame's config (`look.vars.color`). An
 *  old-shape frame is stored whole in the new shape. */
export function writeFrame(
  layer: FrameLayerLike,
  path: string,
  value: unknown
): void {
  const { config, legacy } = frameConfig(layer);
  if (!legacy) {
    commitLayerPath(layer.id, `config.${path}`, value);
    return;
  }
  const next = structuredClone(config);
  setIn(next, path.split('.'), value);
  commitLayerPath(layer.id, 'config', next);
}

/** The live value while dragging (only for a frame in the new shape — an old
 *  one is converted by its commit). */
export function previewFrame(
  layer: FrameLayerLike,
  path: string,
  value: unknown
): void {
  if (frameConfig(layer).legacy) return;
  previewLayerPath(layer.id, `config.${path}`, value);
}

function setIn(obj: Record<string, unknown>, keys: string[], value: unknown) {
  let cur = obj;
  for (const k of keys.slice(0, -1)) {
    if (!cur[k] || typeof cur[k] !== 'object') cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  cur[keys[keys.length - 1]] = value;
}

/** What an element's look becomes when the user picks look `id` (null:
 *  Custom). A look keeps the values the new look also has (a colour carries
 *  over); going Custom copies the look's code and declarations onto the
 *  element, so it can be edited from there. */
export function pickedLook(
  cur: LookRef | undefined,
  own: { template?: string; css?: string },
  id: string | null,
  looks: readonly Look[]
): { ref: LookRef; template?: string; css?: string } {
  const vars = cur?.vars ?? {};
  if (id) {
    const look = findLook(id, looks);
    const kept: Record<string, VarValue> = {};
    for (const [k, v] of Object.entries(vars))
      if (look?.vars[k] && v !== null) kept[k] = v;
    return { ref: { id, vars: kept } };
  }
  const from = findLook(cur?.id, looks);
  return {
    ref: { id: null, vars, decls: from ? from.vars : (cur?.decls ?? {}) },
    template: from ? from.template : (own.template ?? ''),
    css: from ? from.css : (own.css ?? ''),
  };
}

/** Switch the frame layer to look `id` (null: Custom). */
export function pickFrameLook(
  layer: FrameLayerLike,
  id: string | null,
  looks: readonly Look[]
): void {
  const { config } = frameConfig(layer);
  const { ref, own } = frameLookOf(layer);
  const r = pickedLook(config.look ? ref : undefined, own, id, looks);
  writeFrameConfig(layer, {
    ...config,
    look: r.ref,
    ...(r.template !== undefined ? { template: r.template, css: r.css } : {}),
  });
}

function writeFrameConfig(layer: FrameLayerLike, config: object) {
  commitLayerPath(layer.id, 'config', config);
}

/** Make an image asset a frame's 9-slice image: the look's image variable
 *  when it has one, else the built-in image look. */
export function applyFrameImage(
  layer: FrameLayerLike,
  assetId: string,
  looks: readonly Look[]
): void {
  const { config } = frameConfig(layer);
  const ref = (config.look as LookRef | undefined) ?? { id: null };
  const look = findLook(ref.id, looks);
  const imageVar = look
    ? Object.entries(look.vars).find(([, d]) => d?.type === 'image')?.[0]
    : undefined;
  if (imageVar) {
    writeFrame(layer, `look.vars.${imageVar}`, assetId);
    return;
  }
  writeFrameConfig(layer, {
    ...config,
    look: { id: FRAME_LOOK_IDS.image, vars: { image: assetId } },
  });
}
