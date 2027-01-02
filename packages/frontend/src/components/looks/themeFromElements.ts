/**
 * A theme from the project's customized elements (themes plan phase 6): the
 * elements whose look differs from what a new element gets, grouped by how
 * far they went, become looks of a new theme — and use them from then on.
 *
 * Degrees, furthest first:
 *  - `code`: own code (Custom);
 *  - `look`: a built-in look other than its kind's first;
 *  - `values`: own values on a look.
 * An element on its kind's first built-in look with no values of its own, or
 * on a theme's look as it is, is not customized.
 */
import {
  findLook,
  TEXT_FIELD_VARS,
  imageLookRef,
  textLookRef,
  type Look,
  type LookRef,
  type Theme,
  themeIdOf,
} from '@vspark/shared/looks';
import type { CompositeRootRtype } from '@vspark/shared/composites';
import { composeLayersNow } from '../../mesh/compose';
import { sceneNodesNow } from '../../mesh/nodes';
import {
  commitSettingWrites,
  compositeOf,
  compositeView,
} from '../../mesh/composites';
import { commitLayerPath } from '../../mesh/layerWrites';
import { commitNodePath } from '../../mesh/writes';
import { meshBatch } from '../../mesh/peer';
import { createTheme } from '../../mesh/looks';
import { builtinLooksOf, saveAsLook } from '../../mesh/lookActions';
import { widgetLookOf } from '../editor/composites/WidgetLookSection';

export type Degree = 'code' | 'look' | 'values';
export const DEGREES: readonly Degree[] = ['code', 'look', 'values'];

export interface CustomizedElement {
  /** Unique within one scan. */
  key: string;
  name: string;
  /** The look kind it would make (a frame, a widget type). */
  kind: string;
  degree: Degree;
  ref: LookRef;
  own: { template?: string; css?: string };
  /** Point the element at `lookId` (its own values dropped: they went into
   *  the look). */
  use: (lookId: string) => void;
}

const hasValues = (ref: LookRef) =>
  Object.values(ref.vars ?? {}).some((v) => v !== null && v !== undefined);

/** How far `ref` is from what a new element of `kind` gets; null: not. */
export function degreeOf(
  ref: LookRef,
  kind: string,
  looks: readonly Look[]
): Degree | null {
  if (ref.id === null) return 'code';
  const look = findLook(ref.id, looks);
  if (!look) return null;
  if (themeIdOf(look) === null && look.id !== builtinLooksOf(kind)[0]?.id)
    return 'look';
  return hasValues(ref) ? 'values' : null;
}

/** The project's customized elements: frame layers, elements' frames,
 *  widgets (2D and 3D). */
export function customizedElements(
  looks: readonly Look[]
): CustomizedElement[] {
  const out: CustomizedElement[] = [];
  const add = (
    e: Omit<CustomizedElement, 'degree'> & { degree?: undefined }
  ) => {
    const degree = degreeOf(e.ref, e.kind, looks);
    if (degree) out.push({ ...e, degree });
  };
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const layers = composeLayersNow();
  for (const l of layers) {
    const cfg = (l.config ?? {}) as Record<string, unknown>;
    const look = cfg.look as LookRef | undefined;
    if (l.kind === 'frame' && look && typeof look === 'object')
      add({
        key: `${l.id}/look`,
        name: l.name,
        kind: 'frame',
        ref: look,
        own: { template: str(cfg.template), css: str(cfg.css) },
        use: (id) => commitLayerPath(l.id, 'config.look', { id, vars: {} }),
      });
    const text = l.kind === 'text' ? textLookRef(cfg) : undefined;
    if (text)
      add({
        key: `${l.id}/text`,
        name: l.name,
        kind: 'text',
        ref: text,
        own: { template: str(cfg.template), css: str(cfg.css) },
        // Its own font / colour / weight went into the look too.
        use: (id) => {
          commitLayerPath(l.id, 'config.look', { id, vars: {} });
          for (const field of Object.values(TEXT_FIELD_VARS))
            commitLayerPath(l.id, `config.${field}`, null);
        },
      });
    const image = l.kind === 'image' ? imageLookRef(cfg) : undefined;
    if (image)
      add({
        key: `${l.id}/image`,
        name: l.name,
        kind: 'image',
        ref: image,
        own: { template: str(cfg.template), css: str(cfg.css) },
        use: (id) => commitLayerPath(l.id, 'config.look', { id, vars: {} }),
      });
    const frame = cfg.frame as
      | (LookRef & { template?: string; css?: string })
      | null
      | undefined;
    if (frame && typeof frame === 'object')
      add({
        key: `${l.id}/frame`,
        name: l.name,
        kind: 'frame',
        ref: frame,
        own: { template: str(frame.template), css: str(frame.css) },
        use: (id) => commitLayerPath(l.id, 'config.frame', { id, vars: {} }),
      });
  }
  for (const n of sceneNodesNow()) {
    if (n.kind !== 'text_troika' && n.kind !== 'text_canvas') continue;
    const tc = (n.components?.text ?? {}) as Record<string, unknown>;
    const ref = textLookRef(tc);
    if (!ref) continue;
    add({
      key: `${n.id}/text`,
      name: n.name,
      kind: 'text',
      ref,
      own: { template: str(tc.template), css: str(tc.css) },
      use: (id) => {
        commitNodePath(n.id, 'components.text.look', { id, vars: {} });
        commitNodePath(n.id, 'components.text.color', null);
      },
    });
  }
  const roots: {
    rtype: CompositeRootRtype;
    id: string;
    name: string;
    doc: unknown;
  }[] = [
    ...layers.map((l) => ({
      rtype: 'compose_layer' as const,
      id: l.id,
      name: l.name,
      doc: l,
    })),
    ...sceneNodesNow().map((n) => ({
      rtype: 'scene_node' as const,
      id: n.id,
      name: n.name,
      doc: n,
    })),
  ];
  for (const r of roots) {
    const c = compositeOf(r.rtype, r.doc);
    if (!c) continue;
    const w = widgetLookOf(compositeView(r.rtype, r.id, c.marker), c.def);
    if (!w) continue;
    add({
      key: `${r.id}/widget`,
      name: r.name,
      kind: c.def.type,
      ref: w.ref,
      own: w.own,
      use: (id) =>
        commitSettingWrites([
          { ...w.part, path: `${w.prefix}.look`, value: { id, vars: {} } },
        ]),
    });
  }
  return out;
}

/** What makes two elements end up with the same look. */
const sameLookKey = (e: CustomizedElement) =>
  JSON.stringify([
    e.kind,
    e.ref.id,
    e.ref.vars ?? {},
    e.ref.id === null ? [e.own.template ?? '', e.own.css ?? ''] : null,
  ]);

/** A new theme (on top) with a look per picked element — elements that look
 *  the same share one — and the elements switched to them. */
export async function themeFromElements(
  name: string,
  picked: readonly CustomizedElement[]
): Promise<Theme> {
  const theme = await createTheme(name);
  const made = new Map<string, string>();
  const uses: [CustomizedElement, string][] = [];
  for (const e of picked) {
    const k = sameLookKey(e);
    let id = made.get(k);
    if (!id) {
      id = await saveAsLook({
        kind: e.kind,
        name: e.name,
        ref: e.ref,
        own: e.own,
        ownThemeName: name,
        themeId: theme.id,
      });
      made.set(k, id);
    }
    uses.push([e, id]);
  }
  meshBatch(() => {
    for (const [e, id] of uses) e.use(id);
  });
  return theme;
}
