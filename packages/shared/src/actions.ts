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
  commandNames,
  commandPattern,
  isObj,
  normalizeCooldown,
  rankOf,
  rewardPattern,
  escapeRegExp,
  type ActionKindDef,
  type ActionSettings,
} from './actionCore.js';

export * from './actionCore.js';
export * from './actionModel.js';
import { ACTION_KIND, composedActionKind, missingTypes, sinkStep, unregisterModelContributions } from './actionModel.js';

// ── registry ─────────────────────────────────────────────────────────────────

/** Every kind. Since the trigger → steps model (plugin API 2) the composed
 *  `action` kind is the only one; actions stored with a former kind convert
 *  at boot ({@link convertLegacyAction}) or stay as unknown kinds. */
export const ACTION_KINDS: readonly ActionKindDef[] = [composedActionKind];

const BY_KIND = new Map(ACTION_KINDS.map((k) => [k.kind, k]));

export function actionKind(kind: string): ActionKindDef | undefined {
  return BY_KIND.get(kind);
}

/** Remove everything a plugin registered here (a failed activation, tests). */
export function unregisterActionContributions(pluginId: string): void {
  unregisterModelContributions(pluginId);
}

/** The shape projection of `settings` after normalization: what `build`
 *  receives, and what the template fingerprint covers. */
export function shapeOf(kind: string, settings: unknown): ActionSettings {
  const def = actionKind(kind);
  return def?.shape ? def.shape(def.normalize(settings)) : {};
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
 *  alike): helpers for plugin trigger and step types. Part of the plugin API
 *  (`apiVersion` 2; the whole-graph helpers of API 1 — `Tpl`, `addRankGate`,
 *  `addCooldown` — are gone with the Action kinds). */
export const PLUGIN_ACTIONS_SDK = {
  sinkStep,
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
