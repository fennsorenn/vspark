/**
 * Composites in the create palette (see @vspark/shared/composites and
 * dev-notes/plans/composites.md): which ones there are and placing one. The
 * document side — markers, part protection, dissolving, setting writes —
 * lives in mesh/composites.ts, next to the write helpers that enforce it.
 */
import {
  Bell,
  BellRing,
  Crown,
  History,
  Hourglass,
  Megaphone,
  MessageSquare,
  MessagesSquare,
  MessageSquareText,
  Puzzle,
  Target,
  Timer,
  Trophy,
  type LucideIcon,
} from 'lucide-react';
import {
  COMPOSITE_TYPES,
  MARKER_PATH,
  getPath,
  type CompositeRootRtype,
} from '@vspark/shared/composites';
import {
  defaultLookFor,
  defaultWidgetFrameFor,
  TEXT_FIELD_VARS,
  widgetLookSite,
  type Theme,
} from '@vspark/shared/looks';
import { themesNow } from '../../../mesh/looks';
import { getBuiltinPreset, instantiatePreset } from '../../../api/client';
import {
  currentProjectDocs,
  triggerBases,
  triggerNames,
  uniqueName,
  TRIGGER_NODE_KINDS,
  VARIABLE_NODE_KINDS,
  variableNames,
} from '../../../mesh/names';

export {
  commitSettingWrites,
  previewSettingWrites,
  compositeOf,
  compositeView,
  dissolveComposite,
  setCompositeDemo,
  owningCompositeId,
} from '../../../mesh/composites';

// ── Palette ─────────────────────────────────────────────────────────────────

export interface CompositeDef {
  type: string;
  /** Built-in payload served by GET /api/presets/builtin/:id. */
  presetId: string;
  rootRtype: CompositeRootRtype;
  icon: LucideIcon;
  /** English fallback; the label is `composites:type.<type>`. */
  label: string;
  /** A shared-scope variable its graph names: renamed on placement to the
   *  first free `<name>`, `<name> 2`, … so two of them don't share a value. */
  uniqueVariable?: string;
  /** The base of its control triggers (`<base> start|pause|resume|reset`):
   *  renamed on placement to the first free `<base>`, `<base> 2`, … so a
   *  trigger meant for one timer doesn't start another. */
  uniqueTriggerBase?: string;
  /** Set for composites a plugin registered. */
  plugin?: string;
}

export const COMPOSITE_DEFS: CompositeDef[] = [
  {
    type: 'alert',
    presetId: 'builtin:composite-alert',
    rootRtype: 'compose_layer',
    icon: Bell,
    label: 'Alert',
  },
  {
    type: 'chat_overlay',
    presetId: 'builtin:composite-chat-overlay',
    rootRtype: 'compose_layer',
    icon: MessageSquare,
    label: 'Chat Overlay',
  },
  {
    type: 'goal',
    presetId: 'builtin:composite-goal',
    rootRtype: 'compose_layer',
    icon: Target,
    label: 'Goal',
    uniqueVariable: 'goal',
  },
  {
    type: 'countdown',
    presetId: 'builtin:composite-countdown',
    rootRtype: 'compose_layer',
    icon: Timer,
    label: 'Countdown',
    uniqueTriggerBase: 'countdown',
  },
  {
    type: 'subathon',
    presetId: 'builtin:composite-subathon',
    rootRtype: 'compose_layer',
    icon: Hourglass,
    label: 'Subathon Timer',
    uniqueTriggerBase: 'subathon',
  },
  {
    type: 'recent_events',
    presetId: 'builtin:composite-recent-events',
    rootRtype: 'compose_layer',
    icon: History,
    label: 'Recent Events',
  },
  {
    type: 'top_supporters',
    presetId: 'builtin:composite-top-supporters',
    rootRtype: 'compose_layer',
    icon: Trophy,
    label: 'Top Supporters',
  },
  {
    type: 'latest_event',
    presetId: 'builtin:composite-latest-event',
    rootRtype: 'compose_layer',
    icon: BellRing,
    label: 'Latest Event',
  },
  {
    type: 'top_supporter',
    presetId: 'builtin:composite-top-supporter',
    rootRtype: 'compose_layer',
    icon: Crown,
    label: 'Top Supporter',
  },
  {
    type: 'ad_break',
    presetId: 'builtin:composite-ad-break',
    rootRtype: 'compose_layer',
    icon: Megaphone,
    label: 'Ad Break',
  },
  {
    type: 'chat_overlay_3d',
    presetId: 'builtin:composite-chat-overlay-3d',
    rootRtype: 'scene_node',
    icon: MessagesSquare,
    label: 'Chat Overlay (3D)',
  },
  {
    type: 'scrolling_chat',
    presetId: 'builtin:composite-scrolling-chat',
    rootRtype: 'scene_node',
    icon: MessageSquareText,
    label: 'Scrolling Chat (3D)',
  },
];

/** Place a composite at the top of a scene (compose scene for layer
 *  composites). Resolves to the new root's id. Its documents arrive through
 *  the mesh, like any preset. */
export async function placeComposite(
  def: CompositeDef,
  target: {
    projectId: string;
    sceneId: string | null;
    composeSceneId: string | null;
  }
): Promise<string> {
  const preset = await getBuiltinPreset(def.presetId);
  const compose = def.rootRtype === 'compose_layer';
  let payload = preset.payload;
  if (def.uniqueVariable) {
    const taken = variableNames(target.projectId, '', currentProjectDocs());
    payload = renameVariable(
      payload,
      def.uniqueVariable,
      uniqueName(def.uniqueVariable, taken)
    );
  }
  if (def.uniqueTriggerBase) {
    const taken = triggerBases(
      triggerNames(target.projectId, currentProjectDocs())
    );
    payload = renameTriggerBase(
      payload,
      def.uniqueTriggerBase,
      uniqueName(def.uniqueTriggerBase, taken)
    );
  }
  // Widgets start with the look the project's themes name for their type.
  payload = withThemeDefaults(payload, themesNow());
  const res = await instantiatePreset(
    payload,
    target.projectId,
    // The route needs a 3D scene id; it is unused for layer roots.
    compose ? (target.sceneId ?? '') : target.sceneId!,
    compose ? target.composeSceneId : null,
    null
  );
  return res.rootId;
}

type PayloadEntry = {
  presetId: string;
  config?: Record<string, unknown>;
  properties?: Record<string, unknown>;
  componentsBag?: Record<string, unknown>;
};

/** A built-in widget preset with each widget's look switched to the
 *  default its type gets from `themes` (themes plan phase 4; none named:
 *  unchanged). */
export function withThemeDefaults<P>(payload: P, themes: readonly Theme[]): P {
  const p = payload as {
    composeLayers?: PayloadEntry[];
    sceneNodes?: PayloadEntry[];
  };
  const docs = new Map<string, Record<string, unknown>>();
  const all: { rtype: CompositeRootRtype; doc: Record<string, unknown> }[] = [];
  const next = structuredClone(p);
  for (const l of next.composeLayers ?? []) {
    const doc = l as unknown as Record<string, unknown>;
    docs.set(l.presetId, doc);
    all.push({ rtype: 'compose_layer', doc });
  }
  for (const n of next.sceneNodes ?? []) {
    // A node's ECS bag is its `components` document field.
    const doc = {
      properties: n.properties ?? {},
      components: (n.componentsBag ??= {}),
    };
    docs.set(n.presetId, doc);
    all.push({ rtype: 'scene_node', doc });
  }
  let changed = false;
  // Text layers (an alert's caption) take the theme's text look; the
  // preset's own font, colour and weight would hide it, so they go.
  const textId = defaultLookFor('text', themes, null);
  if (textId)
    for (const l of next.composeLayers ?? []) {
      const entry = l as PayloadEntry & { kind?: string };
      if (entry.kind !== 'text' || entry.config?.look) continue;
      const config: Record<string, unknown> = { ...(entry.config ?? {}) };
      for (const field of Object.values(TEXT_FIELD_VARS)) delete config[field];
      config.look = { id: textId, vars: {} };
      entry.config = config;
      changed = true;
    }
  for (const { rtype, doc } of all) {
    const marker = getPath(doc, MARKER_PATH[rtype]) as
      | { type?: string; parts?: Record<string, string> }
      | undefined;
    const def = marker?.type ? COMPOSITE_TYPES[marker.type] : undefined;
    const site = def ? widgetLookSite(def) : undefined;
    if (!def || !site) continue;
    const partRef = marker?.parts?.[site.part] ?? '';
    const part = docs.get(partRef.replace(/^__preset:/, ''));
    if (!part) continue;
    const id = defaultLookFor(def.type, themes, null);
    if (id) {
      const keys = site.lookPath.split('.');
      let cur = part;
      for (const k of keys.slice(0, -1)) {
        if (!cur[k] || typeof cur[k] !== 'object') cur[k] = {};
        cur = cur[k] as Record<string, unknown>;
      }
      cur[keys[keys.length - 1]] = { id, vars: {} };
      changed = true;
    }
    // …and the frame the themes name for the type (a compose widget's
    // panel layer; one the preset already frames keeps its frame).
    const frame = defaultWidgetFrameFor(def.type, themes);
    if (frame) {
      const config = ((part.config as Record<string, unknown>) ??= {});
      if (!config.frame) {
        config.frame = frame;
        changed = true;
      }
    }
  }
  return (changed ? next : payload) as P;
}

/** The graph nodes of a preset payload, whichever form they are in. */
function payloadNodes(copy: {
  logic?: { descriptor?: { nodes?: unknown } }[];
}): { kind?: string; defaultConfig?: Record<string, unknown> }[] {
  return (copy.logic ?? []).flatMap((g) => {
    const nodes = g.descriptor?.nodes;
    return (Array.isArray(nodes) ? nodes : Object.values(nodes ?? {})) as {
      kind?: string;
      defaultConfig?: Record<string, unknown>;
    }[];
  });
}

/** `payload` with its control triggers `<from> start|pause|resume|reset`
 *  (on / send trigger nodes) renamed to `<to> …`. */
export function renameTriggerBase<P>(payload: P, from: string, to: string): P {
  if (from === to) return payload;
  const copy = JSON.parse(JSON.stringify(payload)) as Parameters<
    typeof payloadNodes
  >[0];
  for (const n of payloadNodes(copy)) {
    const cfg = n.defaultConfig;
    if (
      !n.kind ||
      !TRIGGER_NODE_KINDS.has(n.kind) ||
      typeof cfg?.name !== 'string'
    )
      continue;
    const m = /^(.+) (start|pause|resume|reset)$/.exec(cfg.name);
    if (m && m[1] === from) cfg.name = `${to} ${m[2]}`;
  }
  return copy as P;
}

/** `payload` with every variable node naming `from` (in the shared scope:
 *  no scope set) renamed to `to`. */
export function renameVariable<P>(payload: P, from: string, to: string): P {
  if (from === to) return payload;
  const copy = JSON.parse(JSON.stringify(payload)) as {
    logic?: { descriptor?: { nodes?: unknown } }[];
  };
  for (const g of copy.logic ?? []) {
    const nodes = g.descriptor?.nodes;
    const list = (
      Array.isArray(nodes) ? nodes : Object.values(nodes ?? {})
    ) as { kind?: string; defaultConfig?: Record<string, unknown> }[];
    for (const n of list) {
      const cfg = n.defaultConfig;
      if (
        n.kind &&
        VARIABLE_NODE_KINDS.has(n.kind) &&
        cfg?.name === from &&
        !cfg.scope
      )
        cfg.name = to;
    }
  }
  return copy as P;
}

/** Add a plugin composite to the create palette. Its payload is served by the
 *  backend under `plugin:<pluginId>:<name>`; its label is
 *  `plugin-<pluginId>:type.<type>`. */
export function registerCompositeDef(
  pluginId: string,
  def: Omit<CompositeDef, 'icon'> & { icon?: LucideIcon }
): void {
  if (!def.type.startsWith(`${pluginId}_`))
    throw new Error(
      `composite type "${def.type}" of plugin "${pluginId}" must start with "${pluginId}_"`
    );
  if (COMPOSITE_DEFS.some((d) => d.type === def.type))
    throw new Error(`composite "${def.type}" already exists`);
  COMPOSITE_DEFS.push({ ...def, icon: def.icon ?? Puzzle, plugin: pluginId });
}

/** Remove a plugin's palette entries. */
export function unregisterCompositeDefs(pluginId: string): void {
  for (let i = COMPOSITE_DEFS.length - 1; i >= 0; i--)
    if (COMPOSITE_DEFS[i]!.plugin === pluginId) COMPOSITE_DEFS.splice(i, 1);
}

/** The palette label key of a composite. */
export const compositeLabelKey = (def: CompositeDef): string =>
  def.plugin
    ? `plugin-${def.plugin}:type.${def.type}`
    : `composites:type.${def.type}`;
