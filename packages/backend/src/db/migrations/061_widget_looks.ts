// 061_widget_looks: placed widgets refer to a look (plan:
// dev-notes/plans/themes.md, phase 4; @vspark/shared/looks).
//
// Before, a widget's look was code copied into its feed part (`template` /
// `css` where its Template setting points), the look settings CSS custom
// properties declared in that CSS. Each widget of a built-in type gets
// `<prefix>.look`: the built-in look its code is (values that differ from
// the look's become the widget's own; the copied code is cleared), or — code
// that is no built-in look — Custom: its code without the look properties'
// declarations, their values the widget's own. Plugin widgets are not
// converted (their types are not registered yet); they keep working on their
// code as before.
import { COMPOSITE_TYPES, MARKER_PATH } from '@vspark/shared/composites';
import { convertWidgetPart, widgetLookSite } from '@vspark/shared/looks';

interface Db {
  prepare(sql: string): {
    all(...params: unknown[]): Record<string, unknown>[];
    get(...params: unknown[]): Record<string, unknown> | undefined;
    run(...params: unknown[]): void;
  };
}

type Obj = Record<string, unknown>;

const TABLE = { compose_layer: 'compose_layers', scene_node: 'scene_nodes' };

function parse(s: unknown): Obj | null {
  try {
    const v = JSON.parse(String(s ?? '{}')) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null;
  } catch {
    return null;
  }
}

function getIn(o: Obj, keys: string[]): unknown {
  let cur: unknown = o;
  for (const k of keys) {
    if (!cur || typeof cur !== 'object') return undefined;
    cur = (cur as Obj)[k];
  }
  return cur;
}

export default function run(db: Db): void {
  for (const rootRtype of ['compose_layer', 'scene_node'] as const) {
    const [markerCol, ...markerKeys] = MARKER_PATH[rootRtype].split('.');
    const roots = db
      .prepare(`SELECT id, ${markerCol} AS m FROM ${TABLE[rootRtype]}`)
      .all();
    for (const root of roots) {
      const marker = getIn(parse(root.m) ?? {}, markerKeys) as
        | { type?: string; parts?: Record<string, string> }
        | undefined;
      const def = marker?.type ? COMPOSITE_TYPES[marker.type] : undefined;
      const site = def ? widgetLookSite(def) : undefined;
      if (!def || !site) continue;
      const partRtype = def.parts[site.part];
      const partId = marker?.parts?.[site.part];
      if (
        !partId ||
        (partRtype !== 'compose_layer' && partRtype !== 'scene_node')
      )
        continue;
      const col = site.prefix.split('.')[0];
      const row = db
        .prepare(`SELECT ${col} AS c FROM ${TABLE[partRtype]} WHERE id = ?`)
        .get(partId);
      const value = row ? parse(row.c) : null;
      if (!value) continue;
      const doc = { [col]: value };
      if (!convertWidgetPart(def, doc)) continue;
      db.prepare(`UPDATE ${TABLE[partRtype]} SET ${col} = ? WHERE id = ?`).run(
        JSON.stringify(value),
        partId
      );
    }
  }
}
