/**
 * What the Looks dock and the element editors do with looks beyond plain
 * field writes: save an element's look as a new look, duplicate a look, and
 * remove looks or themes that elements still use (user decision 2026-12-16:
 * the user picks — keep as custom, or switch to the next default).
 */
import {
  BUILTIN_LOOKS,
  FRAME_LOOK_IDS,
  defaultLookFor,
  discoverVars,
  findLook,
  frameSlotKey,
  resolveLookVars,
  type Look,
  type LookRef,
  type Theme,
  type VarDecls,
  type VarValue,
} from '@vspark/shared/looks';
import { composeLayersNow } from './compose';
import { commitLayerPath } from './layerWrites';
import { meshBatch } from './peer';
import {
  createLook,
  ensureOwnTheme,
  looksNow,
  removeLook,
  removeTheme,
  themesNow,
  type LookDoc,
} from './looks';

/** Where an element keeps a look: a frame layer's own look (`config.look`,
 *  its custom code in `config.template` / `config.css`), or the frame an
 *  element carries (`config.frame`, custom code inside it). */
export type LookSlot = 'look' | 'frame';

export interface LookUse {
  layerId: string;
  layerName: string;
  slot: LookSlot;
  ref: LookRef;
  /** The theme-defaults key the next default is looked up under. */
  defaultsKey: string;
}

/** Every element using one of `ids`. */
export function elementsUsingLooks(ids: ReadonlySet<string>): LookUse[] {
  const out: LookUse[] = [];
  for (const l of composeLayersNow()) {
    const cfg = (l.config ?? {}) as Record<string, unknown>;
    for (const slot of ['look', 'frame'] as const) {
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
  const fallback = use.slot === 'look' ? FRAME_LOOK_IDS.solid : null;
  const id = defaultLookFor(use.defaultsKey, themes, fallback);
  return id && gone.has(id) ? fallback : id;
}

export function switchUse(use: LookUse, to: string | null): void {
  if (use.slot === 'look')
    commitLayerPath(use.layerId, 'config.look', {
      id: to ?? FRAME_LOOK_IDS.solid,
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
 *  elements use them; it resolves null to cancel. Returns whether removed. */
export async function removeLooksWithUses(
  target: { themeId: string } | { lookId: string },
  choose: (uses: LookUse[]) => Promise<RemoveChoice | null>
): Promise<boolean> {
  const looks = looksNow();
  const ids = new Set(
    'themeId' in target
      ? looks.filter((l) => l.themeId === target.themeId).map((l) => l.id)
      : [target.lookId]
  );
  const uses = elementsUsingLooks(ids);
  if (uses.length > 0) {
    const choice = await choose(uses);
    if (!choice) return false;
    const themes = themesNow();
    // Without the removed theme: its defaults no longer count.
    const remaining =
      'themeId' in target
        ? themes.filter((t) => t.id !== target.themeId)
        : themes;
    meshBatch(() => {
      for (const u of uses)
        if (choice === 'keep') detachUse(u, looks, themes);
        else switchUse(u, nextDefaultFor(u, remaining, ids));
    });
  }
  return 'themeId' in target
    ? removeTheme(target.themeId)
    : removeLook(target.lookId);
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
  const look = await createLook({
    themeId,
    kind: opts.kind,
    name: opts.name,
    template: from ? from.template : (opts.own.template ?? ''),
    css: from ? from.css : (opts.own.css ?? ''),
    vars: decls,
  });
  return look.id;
}

/** A copy of a look (a built-in one included) in `themeId`. */
export async function duplicateLook(
  source: Look,
  themeId: string,
  name: string
): Promise<LookDoc> {
  return createLook({
    themeId,
    kind: source.kind,
    name,
    template: source.template,
    css: source.css,
    vars: structuredClone(source.vars),
  });
}

/** The built-in looks of `kind` (to start a new look from). */
export function builtinLooksOf(kind: string): Look[] {
  return BUILTIN_LOOKS.filter((l) => l.kind === kind);
}
