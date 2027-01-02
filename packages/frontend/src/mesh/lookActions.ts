/**
 * What the Looks dock and the element editors do with looks beyond plain
 * field writes: save an element's look as a new look, duplicate a look, and
 * remove looks or themes that elements still use (user decision 2026-12-16:
 * the user picks — keep as custom, or switch to the next default).
 */
import {
  BUILTIN_LOOKS,
  COLOUR_SET_KIND,
  COLOURS_DEFAULT,
  COLOURS_FALLBACK,
  FRAME_LOOK_IDS,
  colourSetSettingDecls,
  defaultLookFor,
  discoverVars,
  findLook,
  frameSlotKey,
  resolveLookVars,
  widgetLookSite,
  type Look,
  type LookRef,
  type Theme,
  type VarDecls,
  type VarValue,
  themeIdOf,
} from '@vspark/shared/looks';
import {
  getPath,
  partDoc,
  type CompositeRootRtype,
  type PartRtype,
} from '@vspark/shared/composites';
import { composeLayersNow } from './compose';
import { sceneNodesNow } from './nodes';
import { commitSettingWrites, compositeOf, compositeView } from './composites';
import { commitLayerPath } from './layerWrites';
import { randomUUID } from '@fennsorenn/mesh';
import { meshBatch } from './peer';
import {
  createLook,
  createTheme,
  ensureOwnTheme,
  looksNow,
  removeLook,
  removeTheme,
  themesNow,
  type LookDoc,
} from './looks';

/** Where an element keeps a look: a frame layer's own look (`config.look`,
 *  its custom code in `config.template` / `config.css`), the frame an
 *  element carries (`config.frame`, custom code inside it), or a widget's
 *  look (`<prefix>.look` on one of its parts, 2D or 3D, custom code next to
 *  it). */
export type LookSlot = 'look' | 'frame' | 'widget';

export interface LookUse {
  /** The document holding the look (a widget: its part). */
  layerId: string;
  /** Shown name (a widget: its root's). */
  layerName: string;
  slot: LookSlot;
  ref: LookRef;
  /** The theme-defaults key the next default is looked up under. */
  defaultsKey: string;
  /** Widgets and 3D text: the document's collection and where its look
   *  sits (`<prefix>.look`, own code next to it). */
  site?: { rtype: PartRtype; prefix: string };
}

/** Every element using one of `ids`. */
export function elementsUsingLooks(ids: ReadonlySet<string>): LookUse[] {
  const out: LookUse[] = [];
  for (const l of composeLayersNow()) {
    const cfg = (l.config ?? {}) as Record<string, unknown>;
    for (const slot of ['look', 'frame'] as const) {
      // A layer's own look is a frame layer's; a widget part's is found below.
      if (
        slot === 'look' &&
        l.kind !== 'frame' &&
        l.kind !== 'text' &&
        l.kind !== 'image'
      )
        continue;
      const ref = cfg[slot] as LookRef | undefined;
      if (ref && typeof ref === 'object' && ref.id && ids.has(ref.id))
        out.push({
          layerId: l.id,
          layerName: l.name,
          slot,
          ref,
          defaultsKey: slot === 'look' ? l.kind : frameSlotKey(l.kind),
        });
    }
  }
  // 3D text: its look in `components.text`.
  for (const n of sceneNodesNow()) {
    if (n.kind !== 'text_troika' && n.kind !== 'text_canvas') continue;
    const ref = (n.components?.text as { look?: LookRef } | undefined)?.look;
    if (ref && typeof ref === 'object' && ref.id && ids.has(ref.id))
      out.push({
        layerId: n.id,
        layerName: n.name,
        slot: 'look',
        ref,
        defaultsKey: 'text',
        site: { rtype: 'scene_node', prefix: 'components.text' },
      });
  }
  // Widgets, 2D and 3D: found through their composite's marker.
  const roots: [CompositeRootRtype, { id: string; name: string }][] = [
    ...composeLayersNow().map(
      (l) => ['compose_layer', l] as [CompositeRootRtype, typeof l]
    ),
    ...sceneNodesNow().map(
      (n) => ['scene_node', n] as [CompositeRootRtype, typeof n]
    ),
  ];
  for (const [rtype, root] of roots) {
    const c = compositeOf(rtype, root);
    const site = c && widgetLookSite(c.def);
    if (!c || !site) continue;
    const part = partDoc(
      compositeView(rtype, root.id, c.marker),
      c.def,
      site.part
    );
    const ref =
      part && (getPath(part.doc, site.lookPath) as LookRef | undefined);
    if (part && ref && typeof ref === 'object' && ref.id && ids.has(ref.id))
      out.push({
        layerId: part.id,
        layerName: root.name,
        slot: 'widget',
        ref,
        defaultsKey: c.def.type,
        site: { rtype: part.rtype, prefix: site.prefix },
      });
  }
  return out;
}

/** The element keeps exactly what it shows, as its own code: the look's code
 *  and every value resolved now (theme values included), no references. */
export function detachUse(
  use: LookUse,
  looks: readonly Look[],
  themes: readonly Theme[]
): void {
  const look = findLook(use.ref.id, looks);
  if (!look) return;
  const resolved = resolveLookVars(look, use.ref.vars, themes, {});
  const decls: VarDecls = {};
  const vars: Record<string, VarValue> = {};
  for (const r of resolved) {
    const { ref: _ref, value: _value, ...rest } = r.decl;
    decls[r.key] = rest;
    // Raw values ({name} stays a placeholder): from the element, else the
    // look's resolved one.
    const own = use.ref.vars?.[r.key];
    const v = own !== undefined && own !== null ? own : r.bound;
    if (v !== null && v !== undefined) vars[r.key] = v;
  }
  if (use.site) {
    const { rtype, prefix } = use.site;
    commitSettingWrites(
      (
        [
          ['look', { id: null, vars, decls }],
          ['template', look.template],
          ['css', look.css],
        ] as const
      ).map(([k, value]) => ({
        rtype,
        id: use.layerId,
        path: `${prefix}.${k}`,
        value,
      }))
    );
    return;
  }
  const layer = composeLayersNow().find((l) => l.id === use.layerId);
  if (!layer) return;
  if (use.slot === 'look') {
    commitLayerPath(use.layerId, 'config', {
      ...layer.config,
      look: { id: null, vars, decls },
      template: look.template,
      css: look.css,
    });
  } else {
    commitLayerPath(use.layerId, 'config.frame', {
      id: null,
      vars,
      decls,
      template: look.template,
      css: look.css,
    });
  }
}

/** The look elements of `use`'s kind get when theirs goes (`gone`): the next
 *  default, else the built-in one (a frame layer) or none (an element's
 *  frame). */
export function nextDefaultFor(
  use: LookUse,
  themes: readonly Theme[],
  gone: ReadonlySet<string>
): string | null {
  const fallback =
    use.slot === 'frame'
      ? null
      : (builtinLooksOf(use.defaultsKey)[0]?.id ?? null);
  const id = defaultLookFor(use.defaultsKey, themes, fallback);
  return id && gone.has(id) ? fallback : id;
}

export function switchUse(use: LookUse, to: string | null): void {
  if (use.site) {
    const id = to ?? builtinLooksOf(use.defaultsKey)[0]?.id;
    if (!id) return;
    commitSettingWrites([
      {
        rtype: use.site.rtype,
        id: use.layerId,
        path: `${use.site.prefix}.look`,
        value: { id, vars: use.ref.vars ?? {} },
      },
    ]);
    return;
  }
  if (use.slot === 'look')
    commitLayerPath(use.layerId, 'config.look', {
      id: to ?? builtinLooksOf(use.defaultsKey)[0]?.id ?? FRAME_LOOK_IDS.solid,
      vars: use.ref.vars ?? {},
    });
  else
    commitLayerPath(
      use.layerId,
      'config.frame',
      to ? { id: to, vars: use.ref.vars ?? {} } : null
    );
}

export type RemoveChoice = 'keep' | 'switch';

/** Remove looks (or a theme with its looks). `choose` asks the user when
 *  elements use them — once, for several looks too; it resolves null to
 *  cancel. Returns whether removed. */
export async function removeLooksWithUses(
  target: { themeId: string } | { lookId: string } | { lookIds: string[] },
  choose: (uses: LookUse[]) => Promise<RemoveChoice | null>
): Promise<boolean> {
  const looks = looksNow();
  const ids = new Set(
    'themeId' in target
      ? looks.filter((l) => themeIdOf(l) === target.themeId).map((l) => l.id)
      : 'lookIds' in target
        ? target.lookIds
        : [target.lookId]
  );
  const uses = elementsUsingLooks(ids);
  const choice = uses.length > 0 ? await choose(uses) : null;
  if (uses.length > 0 && !choice) return false;
  const themes = themesNow();
  // Without the removed theme: its defaults no longer count.
  const remaining =
    'themeId' in target
      ? themes.filter((t) => t.id !== target.themeId)
      : themes;
  // The elements' changes and the removal are one undo step.
  const done = await Promise.all(
    meshBatch(() => {
      for (const u of uses)
        if (choice === 'keep') detachUse(u, looks, themes);
        else switchUse(u, nextDefaultFor(u, remaining, ids));
      return 'themeId' in target
        ? [removeTheme(target.themeId)]
        : [...ids].map(removeLook);
    })
  );
  return done.every(Boolean);
}

/** A new look from what an element shows now: its look's code (or its own)
 *  and declarations, with the element's own values as the look's values —
 *  in `themeId`, else the project's own theme. Returns the new look's id. */
export async function saveAsLook(opts: {
  kind: string;
  name: string;
  ref: LookRef | undefined;
  own: { template?: string; css?: string };
  ownThemeName: string;
  themeId?: string;
}): Promise<string> {
  const looks = looksNow();
  const from = findLook(opts.ref?.id, looks);
  const decls: VarDecls = structuredClone(
    from ? from.vars : (opts.ref?.decls ?? {})
  );
  // Custom code: values may be set on variables its code declares.
  const found = from ? {} : discoverVars(opts.own);
  for (const [k, v] of Object.entries(opts.ref?.vars ?? {})) {
    const d = decls[k] ?? found[k];
    if (d && v !== null && v !== undefined) decls[k] = { ...d, value: v };
  }
  const themeId = opts.themeId ?? (await ensureOwnTheme(opts.ownThemeName)).id;
  const look = await createLook(themeId, {
    kind: opts.kind,
    name: opts.name,
    template: from ? from.template : (opts.own.template ?? ''),
    css: from ? from.css : (opts.own.css ?? ''),
    vars: decls,
    ...(from?.frame ? { frame: structuredClone(from.frame) } : {}),
  });
  return look.id;
}

/** A copy of a look (a built-in one included) in `themeId`. */
export async function duplicateLook(
  source: Look,
  themeId: string,
  name: string
): Promise<LookDoc> {
  return createLook(themeId, {
    kind: source.kind,
    name,
    template: source.template,
    css: source.css,
    vars: structuredClone(source.vars),
    ...(source.frame ? { frame: structuredClone(source.frame) } : {}),
  });
}

/** The built-in looks of `kind` (to start a new look from). */
export function builtinLooksOf(kind: string): Look[] {
  return BUILTIN_LOOKS.filter((l) => l.kind === kind);
}

// ── Colour sets (ux-layout plan, LOOKS-9/12) ────────────────────────────────

/** The settings a new colour set starts with: a harmonic one with the
 *  standard sliders (as the dock's "+ Look → Colour set" makes it). */
export function newColourSetVars(): VarDecls {
  const vars = colourSetSettingDecls();
  vars.mode = { ...vars.mode!, default: 'harmonic' };
  return vars;
}

/** "+ New colour set…" in a colour set chooser (plan decision 51): a new
 *  set in `themeId` — else the project's own theme, made now if there is
 *  none — and `assign` writing its id where the chooser points, as one undo
 *  step. The set exists in the replica at once: `id` is usable straight
 *  away; `done` settles once the writes are acknowledged. */
export function newColourSetAssigned(opts: {
  themeId: string | null;
  name: string;
  ownThemeName: string;
  assign: (id: string) => void;
}): { id: string; done: Promise<void> } {
  const { id, acks } = meshBatch(() => {
    const acks: Promise<unknown>[] = [];
    let themeId = opts.themeId ?? themesNow().find((t) => t.own)?.id ?? null;
    if (!themeId) {
      themeId = randomUUID();
      acks.push(createTheme(opts.ownThemeName, { id: themeId, own: true }));
    }
    const id = randomUUID();
    acks.push(
      createLook(themeId, {
        id,
        kind: COLOUR_SET_KIND,
        name: opts.name,
        template: '',
        css: '',
        vars: newColourSetVars(),
      })
    );
    opts.assign(id);
    return { id, acks };
  });
  return { id, done: Promise.all(acks).then(() => undefined) };
}

/** Who uses colour set `id` (plan decision 53: what picks it, not what
 *  inherits it): the elements (groups, scenes) picking it under Colours,
 *  the looks naming it, and the themes naming it as their default or
 *  fallback set. */
export interface ColourSetUses {
  elements: number;
  looks: number;
  defaultOf: Theme[];
  fallbackOf: Theme[];
}

export function colourSetUses(
  id: string,
  ctx: {
    layers: readonly { config?: Record<string, unknown> | null }[];
    looks: readonly Look[];
    themes: readonly Theme[];
  }
): ColourSetUses {
  const picks = (config: Record<string, unknown> | null | undefined) => {
    const c = config?.colours as { id?: unknown } | null | undefined;
    return !!c && typeof c === 'object' && c.id === id;
  };
  return {
    elements: ctx.layers.filter((l) => picks(l.config)).length,
    looks: ctx.looks.filter(
      (l) => l.kind !== COLOUR_SET_KIND && l.colours === id
    ).length,
    defaultOf: ctx.themes.filter((t) => t.defaults?.[COLOURS_DEFAULT] === id),
    fallbackOf: ctx.themes.filter((t) => t.defaults?.[COLOURS_FALLBACK] === id),
  };
}
