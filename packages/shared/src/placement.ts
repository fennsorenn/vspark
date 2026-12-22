/**
 * Names in use in a project, and what placing a new widget from the library
 * does to its preset: unique variable / trigger names and the project themes'
 * looks and frames. Pure over documents, so the editor (name suggestions) and
 * the server (every placement, whoever asks — editor or assistant) share one
 * copy. Moved from the editor (frontend mesh/names.ts, composites/
 * compositeModel.ts) on 2026-12-22: the assistant's placements skipped it.
 *
 * A node's scope is its `scope` setting, or the graph's own id when a
 * `logic_id` node is wired in (see @vspark/shared/variables).
 */
import { toGraphDescriptor } from './signal';
import {
  COMPOSITE_TYPES,
  MARKER_PATH,
  getPath,
  type CompositeRootRtype,
} from './composites';
import {
  defaultLookFor,
  defaultWidgetFrameFor,
  TEXT_FIELD_VARS,
  widgetLookSite,
  type Theme,
} from './looks';

type Doc = Record<string, unknown>;

/** Node kinds whose `name` / `scope` address a project variable. */
export const VARIABLE_NODE_KINDS = new Set([
  'variable',
  'set_variable',
  'increment_variable',
  'deadline',
  'tally',
]);
/** Node kinds whose `name` is a named trigger. */
export const TRIGGER_NODE_KINDS = new Set(['send_trigger', 'on_trigger']);
/** The variable scope cooldown groups live in (signal/nodes/cooldown.ts). */
export const COOLDOWN_SCOPE = '__cooldown';

export interface ProjectDocs {
  variables: Doc[];
  logic: Doc[];
  actions: Doc[];
  /** A document by type and id (a graph's owner, to tell its project). */
  lookup: (rtype: string, id: string) => Doc | undefined;
}

/** The project a graph belongs to. A graph document has no project of its
 *  own: it belongs to its owner — the project itself, an action, a layer, a
 *  scene node, or a behavior (whose node has the project). */
export function graphProject(g: Doc, lookup: ProjectDocs['lookup']): string {
  const id = typeof g.ownerId === 'string' ? g.ownerId : '';
  const of = (rtype: string, docId: string) => {
    const p = lookup(rtype, docId)?.projectId;
    return typeof p === 'string' ? p : '';
  };
  switch (g.ownerKind) {
    case 'project':
      return id;
    case 'action':
      return of('action', id);
    case 'compose_layer':
      return of('compose_layer', id);
    case 'scene_node':
      return of('scene_node', id);
    case 'behavior': {
      const node = lookup('behavior', id)?.nodeId;
      return typeof node === 'string' ? of('scene_node', node) : '';
    }
    default:
      return typeof g.projectId === 'string' ? g.projectId : '';
  }
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const sorted = (s: Set<string>) =>
  [...s].filter((x) => x !== '').sort((a, b) => a.localeCompare(b));

/** Each node of each graph of the project, with the scope it addresses. */
function* projectNodes(projectId: string, docs: ProjectDocs) {
  for (const g of docs.logic) {
    if (!g.descriptor || graphProject(g, docs.lookup) !== projectId) continue;
    let d;
    try {
      d = toGraphDescriptor(
        g.descriptor as Parameters<typeof toGraphDescriptor>[0]
      );
    } catch {
      continue;
    }
    for (const n of d.nodes) {
      const cfg = (n.defaultConfig ?? {}) as Doc;
      const into = d.edges.find(
        (e) => e.toNodeId === n.id && e.toPort === 'scope'
      );
      const wiredGraph =
        into &&
        d.nodes.find((x) => x.id === into.fromNodeId)?.kind === 'logic_id';
      yield {
        kind: n.kind,
        cfg,
        scope: wiredGraph ? String(g.id) : str(cfg.scope),
        /** Whether the scope is wired from something other than the graph id
         *  (unknown until it runs). */
        scopeUnknown: !!into && !wiredGraph,
      };
    }
  }
}

const actionSettings = (projectId: string, actions: Doc[]) =>
  actions
    .filter((a) => a.projectId === projectId)
    .map((a) => (a.settings ?? {}) as Doc);

/** Variable names in use in `scope` ('' = the shared namespace). */
export function variableNames(
  projectId: string,
  scope: string,
  docs: ProjectDocs
): string[] {
  const out = new Set<string>();
  for (const v of docs.variables)
    if (v.projectId === projectId && v.scope === scope) out.add(str(v.name));
  for (const n of projectNodes(projectId, docs))
    if (VARIABLE_NODE_KINDS.has(n.kind) && !n.scopeUnknown && n.scope === scope)
      out.add(str(n.cfg.name));
  if (scope === '')
    for (const s of actionSettings(projectId, docs.actions))
      out.add(str((s.counter as Doc | undefined)?.name));
  if (scope === COOLDOWN_SCOPE) {
    for (const n of projectNodes(projectId, docs))
      if (n.kind === 'cooldown') out.add(str(n.cfg.group));
    for (const s of actionSettings(projectId, docs.actions))
      out.add(str((s.cooldown as Doc | undefined)?.group));
  }
  return sorted(out);
}

/** Named triggers in use (sent or listened for). */
export function triggerNames(projectId: string, docs: ProjectDocs): string[] {
  const out = new Set<string>();
  for (const n of projectNodes(projectId, docs))
    if (TRIGGER_NODE_KINDS.has(n.kind)) out.add(str(n.cfg.name));
  for (const s of actionSettings(projectId, docs.actions))
    out.add(str(s.trigger));
  return sorted(out);
}

export interface ScopeOption {
  value: string;
  label: string;
}

/** Scopes to pick from: the shared namespace, and each graph of the project
 *  (a graph's own scope is its id; the label is its name). */
export function scopeOptions(
  projectId: string,
  docs: ProjectDocs,
  sharedLabel: string
): ScopeOption[] {
  return [
    { value: '', label: sharedLabel },
    ...docs.logic
      .filter((g) => graphProject(g, docs.lookup) === projectId)
      .map((g) => ({ value: String(g.id), label: str(g.name) || String(g.id) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  ];
}

/** The first of `base`, `base 2`, `base 3`, … not in `taken`. */
export function uniqueName(base: string, taken: Iterable<string>): string {
  const have = new Set(taken);
  if (!have.has(base)) return base;
  for (let i = 2; ; i++) if (!have.has(`${base} ${i}`)) return `${base} ${i}`;
}

/** The bases of trigger sets named `<base> start|pause|resume|reset` (the
 *  timer widgets' control triggers). */
export function triggerBases(names: string[]): string[] {
  const out = new Set<string>();
  for (const n of names) {
    const m = /^(.+) (start|pause|resume|reset)$/.exec(n);
    if (m) out.add(m[1]);
  }
  return [...out].sort((a, b) => a.localeCompare(b));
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
  const next = JSON.parse(JSON.stringify(p)) as typeof p;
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

/**
 * A new widget's preset as placed into `projectId`: each composite whose type
 * names a unique variable or trigger base gets the first free `<name>`,
 * `<name> 2`, … (so two goals don't share a value, a trigger meant for one
 * timer doesn't start another), then the themes' defaults. Only for a fresh
 * placement from the library — a pasted or duplicated copy keeps what it has.
 */
export function placementDefaults<P>(
  payload: P,
  ctx: { projectId: string; themes: readonly Theme[]; docs: ProjectDocs }
): P {
  let out = payload;
  for (const type of payloadCompositeTypes(payload)) {
    const def = COMPOSITE_TYPES[type];
    if (def?.uniqueVariable) {
      const taken = variableNames(ctx.projectId, '', ctx.docs);
      out = renameVariable(
        out,
        def.uniqueVariable,
        uniqueName(def.uniqueVariable, taken)
      );
    }
    if (def?.uniqueTriggerBase) {
      const taken = triggerBases(triggerNames(ctx.projectId, ctx.docs));
      out = renameTriggerBase(
        out,
        def.uniqueTriggerBase,
        uniqueName(def.uniqueTriggerBase, taken)
      );
    }
  }
  return withThemeDefaults(out, ctx.themes);
}

/** The composite types a preset payload places (its roots' markers). */
function payloadCompositeTypes(payload: unknown): string[] {
  const p = payload as {
    composeLayers?: PayloadEntry[];
    sceneNodes?: PayloadEntry[];
  };
  const out = new Set<string>();
  const add = (doc: unknown, rtype: CompositeRootRtype) => {
    const t = (getPath(doc, MARKER_PATH[rtype]) as { type?: unknown })?.type;
    if (typeof t === 'string') out.add(t);
  };
  for (const l of p.composeLayers ?? []) add(l, 'compose_layer');
  for (const n of p.sceneNodes ?? [])
    add(
      { properties: n.properties ?? {}, components: n.componentsBag ?? {} },
      'scene_node'
    );
  return [...out];
}
