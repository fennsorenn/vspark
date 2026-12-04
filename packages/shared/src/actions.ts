/**
 * Actions — preauthored, project-level workflows (plan: dev-notes/plans/actions.md).
 *
 * An Action is an interface over a Logic graph: each kind ships a template
 * (`build`), a settings form edits the Action's `settings`, and the graph reads
 * those settings through `settings` nodes at runtime. The graph is stored (a
 * `logic` row owned by the action) and stays fully editable.
 *
 * This module is shared so the backend (create / rebuild / boot regeneration)
 * and the editor (preview, Modified / template-update badges, rebuild-on-shape
 * change) run the SAME template code and the SAME fingerprint — a second copy
 * would drift silently and every graph would read as "modified".
 *
 * Settings come in two classes (decided, see the plan):
 *   - value settings reach the graph through `settings` nodes, live, and never
 *     touch the graph structure;
 *   - shape settings select the template's structure and regenerate the graph.
 * A kind marks its shape fields; every other field is a value. `build` only
 * ever receives the shape projection ({@link shapeOf}), so a template cannot
 * accidentally bake a value setting into the graph.
 */
import {
  toGraphDescriptor,
  type GraphDescriptor,
  type GraphDescriptorDoc,
} from './signal.js';
import {
  RESPONSE_TYPES,
  Tpl,
  addCooldown,
  addRankGate,
  checkContributionId,
  commandNames,
  commandPattern,
  isObj,
  normalizeCooldown,
  pluginKey,
  qualifyForm,
  rankOf,
  rewardPattern,
  RegistrationError,
  escapeRegExp,
  type ActionKindDef,
  type ActionSettings,
  type PreviewToken,
  type ResponseTypeDef,
  type SettingClass,
} from './actionCore.js';

export * from './actionCore.js';
export * from './actionModel.js';
import { ACTION_KIND, addResponseStep, composedActionKind, missingTypes, unregisterModelContributions } from './actionModel.js';

// ── registry ─────────────────────────────────────────────────────────────────

/** Every kind, built-ins first, then plugin kinds in registration order. The
 *  array is extended in place by {@link registerActionKind}. */
export const ACTION_KINDS: readonly ActionKindDef[] = [composedActionKind];

const BY_KIND = new Map(ACTION_KINDS.map((k) => [k.kind, k]));

export function actionKind(kind: string): ActionKindDef | undefined {
  return BY_KIND.get(kind);
}

/** Add a plugin's response type. It becomes available to every kind with a
 *  response (Hotkey, Chat keyword, Keyword combo, Redemption, Named trigger). */
export function registerResponseType(
  pluginId: string,
  id: string,
  def: ResponseTypeDef
): void {
  checkContributionId(pluginId, id, 'response type');
  if (RESPONSE_TYPES[id])
    throw new RegistrationError(`response type "${id}" already exists`);
  (RESPONSE_TYPES as Record<string, ResponseTypeDef>)[id] = {
    ...def,
    label: pluginKey(pluginId, def.label ?? `response.${id}`),
    form: qualifyForm(pluginId, def.form) ?? [],
    plugin: pluginId,
  };
  addResponseStep(id, (RESPONSE_TYPES as Record<string, ResponseTypeDef>)[id]!);
}

/** Add a plugin's Action kind. Preview `msg` keys and the kind's label /
 *  description (`kinds.<kind>.label`) are looked up in the plugin's namespace. */
export function registerActionKind(pluginId: string, def: ActionKindDef): void {
  checkContributionId(pluginId, def.kind, 'action kind');
  if (BY_KIND.has(def.kind))
    throw new RegistrationError(`action kind "${def.kind}" already exists`);
  const qualify = (line: PreviewToken[]): PreviewToken[] =>
    line.map((t) => (t.t === 'msg' ? { ...t, key: pluginKey(pluginId, t.key) } : t));
  const reg: ActionKindDef = {
    ...def,
    form: qualifyForm(pluginId, def.form),
    preview: (s) => {
      const p = def.preview(s);
      return { headline: qualify(p.headline), lines: p.lines.map(qualify) };
    },
    plugin: pluginId,
  };
  (ACTION_KINDS as ActionKindDef[]).push(reg);
  BY_KIND.set(reg.kind, reg);
}

/** Remove everything a plugin registered here (a failed activation, tests).
 *  Stored actions of a removed kind stay; they show as unknown kinds. */
export function unregisterActionContributions(pluginId: string): void {
  const kinds = ACTION_KINDS as ActionKindDef[];
  for (let i = kinds.length - 1; i >= 0; i--) {
    if (kinds[i]!.plugin === pluginId) {
      BY_KIND.delete(kinds[i]!.kind);
      kinds.splice(i, 1);
    }
  }
  const types = RESPONSE_TYPES as Record<string, ResponseTypeDef>;
  for (const [id, def] of Object.entries(types))
    if (def.plugin === pluginId) delete types[id];
  unregisterModelContributions(pluginId);
}

/** Is `path` (concrete, dotted) a shape setting of `kind`? */
export function settingClassOf(kind: string, path: string): SettingClass {
  const def = actionKind(kind);
  if (!def) return 'value';
  const segs = path.split('.');
  for (const f of def.fields) {
    if (f.class !== 'shape') continue;
    const pat = f.path.split('.');
    if (pat.length !== segs.length) continue;
    if (pat.every((p, i) => p === '*' || p === segs[i])) return 'shape';
  }
  return 'value';
}

/** Copy the parts of `src` addressed by `pat` (dotted, `*` = every key). */
function pick(
  src: unknown,
  pat: string[],
  out: Record<string, unknown>
): void {
  if (!isObj(src) || pat.length === 0) return;
  const [head, ...rest] = pat;
  const keys = head === '*' ? Object.keys(src) : [head];
  for (const k of keys) {
    if (!(k in src)) continue;
    const v = src[k];
    if (rest.length === 0) {
      out[k] = v;
    } else if (isObj(v)) {
      const child = (isObj(out[k]) ? out[k] : (out[k] = {})) as Record<
        string,
        unknown
      >;
      pick(v, rest, child);
    }
  }
}

/** The shape projection of `settings`: only the fields `kind` marks as shape,
 *  after normalization. What `build` receives. */
export function shapeOf(kind: string, settings: unknown): ActionSettings {
  const def = actionKind(kind);
  if (!def) return {};
  const norm = def.normalize(settings);
  if (def.shape) return def.shape(norm);
  const out: ActionSettings = {};
  for (const f of def.fields)
    if (f.class === 'shape') pick(norm, f.path.split('.'), out);
  return out;
}

/** Can an action of `kind` with these settings run? Not when its kind, or
 *  (for the trigger → steps kind) its trigger or a step type, is not
 *  registered — the plugin providing it is missing. */
export function actionRunnable(kind: string, settings: unknown): boolean {
  if (!actionKind(kind)) return false;
  if (kind !== ACTION_KIND) return true;
  const m = missingTypes(settings);
  return !m.trigger && m.steps.length === 0;
}

/** Normalize settings for `kind` (unknown kinds pass through as an object). */
export function normalizeSettings(
  kind: string,
  settings: unknown
): ActionSettings {
  const def = actionKind(kind);
  if (def) return def.normalize(settings);
  return isObj(settings) ? { ...settings } : {};
}

/** The graph id an action's graph is created under. Derived, not minted, so
 *  two writers that both build an action's graph (a tab and the server's boot
 *  repair, say) converge on one document instead of creating two. */
export function actionGraphId(actionId: string): string {
  return `${actionId}-graph`;
}

/** The template output for `kind` + `settings` as a runtime descriptor. */
export function buildActionGraph(
  kind: string,
  settings: unknown,
  graphId: string,
  label: string
): GraphDescriptor {
  const def = actionKind(kind);
  const g = def ? def.build(shapeOf(kind, settings)) : { nodes: [], edges: [] };
  return { id: graphId, label, readonly: false, nodes: g.nodes, edges: g.edges };
}

// ── fingerprint ──────────────────────────────────────────────────────────────

function canonical(v: unknown): string {
  if (v === undefined) return 'null';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
    .join(',')}}`;
}

/** cyrb53 — a small, fast, well-distributed 53-bit string hash. Not
 *  cryptographic; it only has to tell graph structures apart. */
function hash53(str: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const n = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return n.toString(16).padStart(14, '0');
}

/**
 * Fingerprint of a graph's STRUCTURE: node ids, kinds and defaultConfig, and
 * the edges. Node positions, the graph's own id / label / readonly, and edge
 * transport hints are left out — tidying the canvas is not a modification.
 * Accepts the runtime (list) or document (keyed) form.
 */
export function graphFingerprint(
  d: GraphDescriptor | GraphDescriptorDoc | null | undefined
): string {
  const g = toGraphDescriptor(d);
  const nodes = g.nodes
    .map((n) => ({ id: n.id, kind: n.kind, config: n.defaultConfig ?? {} }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const edges = g.edges
    .map((e) => `${e.fromNodeId}:${e.fromPort}>${e.toNodeId}:${e.toPort}`)
    .sort();
  return hash53(canonical({ nodes, edges }));
}

/** Fingerprint of what the template produces for these settings. */
export function templateFingerprint(kind: string, settings: unknown): string {
  return graphFingerprint(buildActionGraph(kind, settings, '', ''));
}

/** Would changing `prev` to `next` change the generated graph (a shape
 *  change)? Value-only edits answer false. */
export function changesShape(
  kind: string,
  prev: unknown,
  next: unknown
): boolean {
  return templateFingerprint(kind, prev) !== templateFingerprint(kind, next);
}

export interface ActionGraphStatus {
  /** No graph exists for the action (Reset creates it). */
  missingGraph: boolean;
  /** The graph differs from the template output it was generated from. */
  modified: boolean;
  /** The template now produces something else than what the graph was
   *  generated from (template code changed, or a shape edit was kept off a
   *  modified graph). */
  templateUpdateAvailable: boolean;
}

/** Derived state for the panel badges and the REST read model. */
export function actionGraphStatus(
  action: { kind: string; settings: unknown; templateFingerprint?: string | null },
  graphDescriptor: GraphDescriptor | GraphDescriptorDoc | null | undefined
): ActionGraphStatus {
  const generated = action.templateFingerprint ?? null;
  const target = templateFingerprint(action.kind, action.settings);
  if (!graphDescriptor)
    return {
      missingGraph: true,
      modified: false,
      templateUpdateAvailable: generated !== target,
    };
  return {
    missingGraph: false,
    modified: graphFingerprint(graphDescriptor) !== generated,
    templateUpdateAvailable: generated !== target,
  };
}

// ── plugin SDK surface ───────────────────────────────────────────────────────

/** The `sdk.actions` object handed to plugin factories (backend and editor
 *  alike), so plugin Action kinds build graphs with the same helpers as the
 *  built-in kinds. Part of the plugin API (`apiVersion` 1). */
export const PLUGIN_ACTIONS_SDK = {
  Tpl,
  addRankGate,
  addCooldown,
  commandNames,
  commandPattern,
  escapeRegExp,
  rewardPattern,
  normalizeRank: rankOf,
  normalizeCooldown,
  sources: {
    chatCommand: 'overlive_chat_command',
    redemption: 'overlive_redemption',
    namedTrigger: 'on_trigger',
    sendChat: 'overlive_send_chat',
  },
} as const;
