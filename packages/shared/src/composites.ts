/**
 * Composites — built-in templates packaged as one object with its own
 * settings (see dev-notes/plans/composites.md).
 *
 * A composite is an ordinary parent (a compose layer or a scene node) whose
 * root carries a marker: its type and which entity plays which part
 * (`parts: role → id`). The parts are its children, its owned logic graph and
 * its owned track clips.
 *
 * Settings are a *live link* (decided, user 2026-11-08): a setting has no
 * stored value of its own. It points at fields of the parts and writes straight
 * into them, so the parts stay the single source of truth and nothing is ever
 * regenerated. A setting is either a list of links (a document field, or a CSS
 * custom property inside a CSS string field), or code-defined `get` / `set`
 * for settings that touch several things at once (the alert's trigger, its
 * display time, its badge type).
 *
 * This module is pure: it reads documents through a lookup the caller
 * supplies and returns the field writes to make. The editor issues them in one
 * mesh batch (one undo step); the backend uses the protection helpers.
 */
import { edgeKey, toGraphDescriptor } from './signal.js';
import type { GraphEdgeDescriptor, GraphNodeDescriptor } from './signal.js';
import { itemsOf, type IdMap } from './idMap.js';
import type { FieldExtras, FormField } from './actionCore.js';
import { pluginKey, qualifyForm } from './actionCore.js';
import {
  AD_LOOKS,
  GOAL_LOOKS,
  LATEST_LOOKS,
  LIST_VARS,
  RECENT_LOOKS,
  TOP_LOOKS,
  TOP_ONE_LOOKS,
  chatLooks,
  timerLooks,
} from './compositeLooks.js';

export * from './compositeLooks.js';

/** Entities that can be a composite's root. */
export type CompositeRootRtype = 'compose_layer' | 'scene_node';
/** Documents a part can be. */
export type PartRtype = CompositeRootRtype | 'logic' | 'track_clip';

type Doc = Record<string, unknown>;

export interface CompositeMarker {
  type: string;
  /** role → id of the entity playing it. */
  parts: Record<string, string>;
  /** Demo data on: the editor preview fills the feed with the type's `demo`
   *  data (the viewer / stream output never shows it). */
  demo?: boolean;
}

/** Where the marker lives on a root: a layer's free-form `config`, a node's
 *  free-form `properties` (not `components`, whose entries are typed ECS
 *  components). */
export const MARKER_PATH: Record<CompositeRootRtype, string> = {
  compose_layer: 'config.composite',
  scene_node: 'properties.composite',
};

const isObj = (v: unknown): v is Doc =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Read a dotted path out of a document. */
export function getPath(doc: unknown, path: string): unknown {
  let cur: unknown = doc;
  for (const key of path.split('.')) {
    if (!isObj(cur)) return undefined;
    cur = cur[key];
  }
  return cur;
}

/** The composite marker on a root document, or null when it isn't one. */
export function compositeMarkerOf(
  rtype: string,
  doc: unknown
): CompositeMarker | null {
  if (rtype !== 'compose_layer' && rtype !== 'scene_node') return null;
  const m = getPath(doc, MARKER_PATH[rtype]);
  if (!isObj(m) || typeof m.type !== 'string' || !isObj(m.parts)) return null;
  const parts: Record<string, string> = {};
  for (const [role, id] of Object.entries(m.parts))
    if (typeof id === 'string' && id !== '') parts[role] = id;
  return m.demo === true
    ? { type: m.type, parts, demo: true }
    : { type: m.type, parts };
}

/** The write switching a composite's demo data on or off. */
export function demoWrite(
  rtype: CompositeRootRtype,
  rootId: string,
  on: boolean
): { rtype: CompositeRootRtype; id: string; path: string; value: true | null } {
  return {
    rtype,
    id: rootId,
    path: `${MARKER_PATH[rtype]}.demo`,
    value: on ? true : null,
  };
}

/** The data fields a feed shows: the live ones, with the type's demo fields
 *  over them when demo data is on (`demo` gets the live fields, so it can keep
 *  the user's own texts and fill only what events would bring). */
export function feedFieldsWithDemo(
  def: CompositeTypeDef | undefined,
  marker: CompositeMarker | null,
  live: Record<string, unknown>
): Record<string, unknown> {
  if (!def?.demo || !marker?.demo) return live;
  return { ...live, ...def.demo(live) };
}

// ── Part protection ─────────────────────────────────────────────────────────
//
// Decided (user, 2026-11-08): a part's container and depth must not change and
// a part can't be deleted, because the composite's logic may address it.
// Reordering among siblings is allowed. Dissolving lifts it.

/** The composite root that lists `id` as one of its parts, searching up from
 *  the entity's parent. `parentOf` answers the parent id of an entity of the
 *  same rtype; `markerOf` the marker on one (null when not a composite). */
export function owningComposite(
  id: string,
  parentId: string | null | undefined,
  parentOf: (id: string) => string | null | undefined,
  markerOf: (id: string) => CompositeMarker | null
): string | null {
  const seen = new Set<string>();
  let cur = parentId ?? null;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const m = markerOf(cur);
    if (m && Object.values(m.parts).includes(id)) return cur;
    cur = parentOf(cur) ?? null;
  }
  return null;
}

/** Thrown (backend) / shown (editor) when a write would move a part. */
export const PART_MOVE_REFUSED =
  'This is part of a composite and stays where it is. Dissolve the composite to move it.';
export const PART_DELETE_REFUSED =
  'This is part of a composite and can’t be deleted on its own. Dissolve the composite first, or delete the whole composite.';

// ── Settings ────────────────────────────────────────────────────────────────

export type SettingControl =
  | 'text'
  | 'number'
  | 'slider'
  | 'select'
  | 'color'
  | 'asset'
  | 'account'
  /** On / off. */
  | 'toggle'
  /** Seconds, edited as H:MM:SS. */
  | 'duration'
  /** A list of `{ at, value }` steps (seconds → factor), with planning help:
   *  the end time each threshold corresponds to. See `plan`. */
  | 'stages'
  /** Not a value: Start / Pause / Resume / Reset buttons and the time left
   *  of a `deadline` node's timer (see `timer`). */
  | 'timer'
  /** A number kept in a project variable (see `variable`), e.g. a goal's
   *  current count set by hand. */
  | 'variable'
  /** A feed's look as code: a select of `presets` (+ Custom) and the
   *  template / CSS. `links[0]` is the template field, `links[1]` the CSS;
   *  the value is a `TemplateValue`. */
  | 'template'
  /** A list of entries edited with `fields` (as the form control of that
   *  name, see `FormField`). The value is an array of objects. */
  | 'records';

/** A field of a part document (dotted path), e.g. the caption's
 *  `config.content` or `descriptor.nodes.ev.defaultConfig.account` on the
 *  queue graph. With `cssVar`, the field is a CSS string and the link is the
 *  custom property of that name declared in it. */
export interface SettingLink {
  part: string;
  path: string;
  cssVar?: string;
  /** For a `cssVar` link added after widgets were placed: the value read when
   *  the CSS does not declare the property yet (instead of "unavailable").
   *  Writing then brings a widget still on a built-in look up to that look's
   *  current code (which declares it), or adds the declaration. */
  cssDefault?: string;
  /** For a `cssVar` link: the theme value this property follows in the
   *  widget's built-in looks (`accent`, `font`, …; see looks.ts). */
  themeVar?: string;
}

/** One field write: a dotted path on a document, `null` deletes a keyed
 *  element (idMap semantics). */
export interface FieldWrite {
  rtype: PartRtype;
  id: string;
  path: string;
  value: unknown;
}

/** What a setting sees: the marker plus a document lookup. */
export interface CompositeView {
  rtype: CompositeRootRtype;
  rootId: string;
  marker: CompositeMarker;
  get(rtype: PartRtype, id: string): Doc | undefined;
}

/** One look a `template` setting offers (label:
 *  `composites:option.<key>.<id>`). Its CSS declares the custom properties
 *  the type's other settings link, so they keep working after a switch. */
export interface TemplatePreset {
  id: string;
  template: string;
  css: string;
}

/** A `template` setting's value. */
export interface TemplateValue {
  template: string;
  css: string;
}

export interface CompositeSetting extends FieldExtras {
  key: string;
  control: SettingControl;
  /** Section heading key (`composites:group.<group>`). */
  group: string;
  /** Select options (labels: `composites:option.<key>.<option>`). */
  options?: string[];
  assetKind?: 'image' | 'video' | 'audio';
  min?: number;
  max?: number;
  step?: number;
  /** Slider shown as 0–100 %. */
  percent?: boolean;
  /** `number`: the unit shown after the value (e.g. `px` or `%`), read from
   *  the parts — a caption's font size is in px or in % of its height. */
  unit?: (v: CompositeView) => string | undefined;
  /** `text` holding a CSS length (or several, like a padding): a plain
   *  number is written with `px` added (`withPx`), since CSS ignores a
   *  unitless size. */
  cssLength?: boolean;
  links?: SettingLink[];
  /** `account`: whose accounts to list — `overlive` (default) or a plugin
   *  provider `<pluginId>:<provider>`. */
  provider?: string;
  get?: (v: CompositeView) => unknown;
  set?: (v: CompositeView, value: unknown) => FieldWrite[];
  /** Shown only when this holds (e.g. the account only for platform
   *  triggers). Receives the other settings' current values. */
  when?: (read: (key: string) => unknown) => boolean;
  /** `timer` / `variable`: the graph part and the node (a `deadline`, or a
   *  `variable` reader) whose `name` / `scope` / `persistent` name the
   *  variable. A scope wired from a `logic_id` node is the graph's own id. */
  node?: { part: string; id: string };
  /** `stages`: the planning inputs — the setting keys giving the initial
   *  length (seconds) and the planned start (date/time text). */
  plan?: { initial: string; start: string };
  /** A text setting naming something the project may already use: the
   *  editor suggests existing names (any new one is still taken). `variable`
   *  is a name in the shared scope; `triggerBase` the common start of a set of
   *  triggers (`<base> start`, `<base> pause`, …). */
  /** `font`: font names (common web-safe ones and the installed fonts). */
  suggest?: 'trigger' | 'triggerBase' | 'variable' | 'font';
  /** `template`: the looks to choose from; the first is the placed one. */
  presets?: TemplatePreset[];
  /** `records`: an entry's fields, new-entry values and labels (as on
   *  `FormField`; a plugin's keys are qualified on registration). */
  fields?: readonly FormField[];
  newItem?: () => Record<string, unknown>;
  itemLabel?: string;
  addLabel?: string;
}

export type FeedFields = Record<string, unknown>;

/** See CompositeTypeDef.states. */
export interface WidgetStates {
  idle?: (fields: FeedFields) => boolean;
  changed?: (now: FeedFields, before: FeedFields) => boolean;
}

/** Whether `key` reads differently in `now` than in `before` (by value). */
export function fieldChanged(
  now: FeedFields,
  before: FeedFields,
  read: (f: FeedFields) => unknown
): boolean {
  return (
    JSON.stringify(read(now) ?? null) !== JSON.stringify(read(before) ?? null)
  );
}

const first = (v: unknown): unknown => (Array.isArray(v) ? v[0] : undefined);
const last = (v: unknown): unknown =>
  Array.isArray(v) ? v[v.length - 1] : undefined;

/** Seconds left on a published countdown state, by the publisher's clock. */
function timerLeft(t: unknown): number | null {
  if (!t || typeof t !== 'object') return null;
  const s = t as {
    endsAt?: number | null;
    remaining?: number;
    running?: boolean;
    now?: number;
  };
  if (s.running && typeof s.endsAt === 'number')
    return s.endsAt - (typeof s.now === 'number' ? s.now : Date.now() / 1000);
  return typeof s.remaining === 'number' ? s.remaining : null;
}

export interface CompositeTypeDef {
  type: string;
  rootRtype: CompositeRootRtype;
  /** role → document type of the part. */
  parts: Record<string, PartRtype>;
  settings: CompositeSetting[];
  /** Sample data for setting the composite up without real events: the feed
   *  fields to show over the live ones (`live`) while demo data is on. Only
   *  the editor preview uses it. */
  demo?: (live: Record<string, unknown>) => Record<string, unknown>;
  /** What the type's feed fields say about its state, for the element's
   *  Visibility (user decision 2026-12-21): `idle` (e.g. no song playing),
   *  `changed` (comparing the fields now with the ones before: a new song,
   *  a new follower). Every look of the type gets it; a look's own
   *  `<${State} …/>` replaces it. */
  states?: WidgetStates;
  /** The picture the type's feed fields show (a song's cover, a follower's
   *  avatar): its address, or null / undefined for none. The theme's
   *  colours can follow it (colour-sources plan step 4). */
  picture?: (fields: FeedFields) => string | null | undefined;
  /** A shared-scope variable its graph names: renamed on placement to the
   *  first free `<name>`, `<name> 2`, … so two of them don't share a value
   *  (applied by placementDefaults, @vspark/shared/placement). */
  uniqueVariable?: string;
  /** The base of its control triggers (`<base> start|pause|resume|reset`):
   *  renamed on placement to the first free `<base>`, `<base> 2`, … so a
   *  trigger meant for one timer doesn't start another. */
  uniqueTriggerBase?: string;
  /** Set on registration: the plugin that contributed this type. Its labels
   *  (type, groups, settings, options) live in the plugin's namespace. */
  plugin?: string;
  /** Writes that bring an instance to the structure extensions build on (an
   *  instance placed by an older build), applied before an extension is
   *  enabled. Absent: the type cannot be extended. */
  prepareExtensions?: (v: CompositeView) => FieldWrite[];
}

/** The document playing `role`, or undefined when it is gone. */
export function partDoc(
  v: CompositeView,
  def: CompositeTypeDef,
  role: string
): { rtype: PartRtype; id: string; doc: Doc } | undefined {
  const rtype = def.parts[role];
  const id = v.marker.parts[role];
  if (!rtype || !id) return undefined;
  const doc = v.get(rtype, id);
  return doc ? { rtype, id, doc } : undefined;
}

// CSS custom properties: `--name: value;` inside a CSS string. Only plain
// declarations are matched; the value runs to the next `;` or `}`.
const cssVarPattern = (name: string) =>
  new RegExp(`(${name.replace(/[-]/g, '\\-')}\\s*:\\s*)([^;}]*)`);

export function readCssVar(css: unknown, name: string): string | undefined {
  if (typeof css !== 'string') return undefined;
  const m = cssVarPattern(name).exec(css);
  return m ? m[2].trim() : undefined;
}

/** `css` with the custom property `name` set to `value`; unchanged when the
 *  property isn't declared (the composite's CSS declares every one it links). */
export function writeCssVar(css: string, name: string, value: string): string {
  const safe = value.replace(/[;{}]/g, '');
  return css.replace(cssVarPattern(name), (_m, head: string) => head + safe);
}

function readLink(v: CompositeView, def: CompositeTypeDef, l: SettingLink) {
  const p = partDoc(v, def, l.part);
  if (!p) return undefined;
  const raw = getPath(p.doc, l.path);
  // A CSS link needs its declaration to write into; a plain field that is
  // merely unset (a caption with no font yet) reads as null, not as gone.
  if (!l.cssVar) return raw ?? null;
  const cur = readCssVar(raw, l.cssVar);
  return cur === undefined &&
    typeof raw === 'string' &&
    l.cssDefault !== undefined
    ? l.cssDefault
    : cur;
}

/** `css` declaring `name` so a link can write it: the template setting's
 *  current built-in look (re-applied, keeping every value) when the widget is
 *  still on one, else the declaration added to the first rule. */
function declareCssVar(
  v: CompositeView,
  def: CompositeTypeDef,
  l: SettingLink,
  css: string
): string {
  const tpl = def.settings.find(
    (o) =>
      o.control === 'template' &&
      o.links?.[1]?.part === l.part &&
      o.links?.[1]?.path === l.path
  );
  const tplLink = tpl?.links?.[0];
  const template = tplLink ? readLink(v, def, tplLink) : undefined;
  if (tpl?.presets && typeof template === 'string') {
    const preset = matchTemplatePreset(tpl.presets, { template, css });
    if (preset && readCssVar(preset.css, l.cssVar!) !== undefined)
      return applyTemplatePreset(preset, css).css;
  }
  return css.replace('{', `{ ${l.cssVar}: ${l.cssDefault ?? ''};`);
}

/** A setting's current value: read through its first link. Undefined when
 *  what it points at is gone (the editor shows it as unavailable); null when
 *  the part is there but the field is unset. */
export function readSetting(
  v: CompositeView,
  def: CompositeTypeDef,
  s: CompositeSetting
): unknown {
  if (s.get) return s.get(v);
  if (s.control === 'template') {
    const [tl, cl] = s.links ?? [];
    const template = tl ? readLink(v, def, tl) : undefined;
    const css = cl ? readLink(v, def, cl) : undefined;
    if (template === undefined || css === undefined) return undefined;
    return {
      template: typeof template === 'string' ? template : '',
      css: typeof css === 'string' ? css : '',
    } satisfies TemplateValue;
  }
  const first = s.links?.[0];
  return first ? readLink(v, def, first) : undefined;
}

/** `value` with `px` added to each plain number (`30` → `30px`,
 *  `6 10` → `6px 10px`); numbers with a unit and other words stay. */
export function withPx(value: string): string {
  return value.replace(/(^|\s)(-?(?:\d+\.?\d*|\.\d+))(?=\s|$)/g, '$1$2px');
}

/** The writes that set a setting: every link that still exists. */
export function writeSetting(
  v: CompositeView,
  def: CompositeTypeDef,
  s: CompositeSetting,
  value: unknown
): FieldWrite[] {
  if (s.set) return s.set(v, value);
  if (s.cssLength && typeof value === 'string') value = withPx(value);
  if (s.control === 'template') {
    const val = value as TemplateValue;
    const out: FieldWrite[] = [];
    (s.links ?? []).slice(0, 2).forEach((l, i) => {
      const p = partDoc(v, def, l.part);
      if (p)
        out.push({
          rtype: p.rtype,
          id: p.id,
          path: l.path,
          value: i === 0 ? val.template : val.css,
        });
    });
    return out;
  }
  const out: FieldWrite[] = [];
  for (const l of s.links ?? []) {
    const p = partDoc(v, def, l.part);
    if (!p) continue;
    if (l.cssVar) {
      const raw = getPath(p.doc, l.path);
      if (typeof raw !== 'string') continue;
      let css: string = raw;
      if (readCssVar(css, l.cssVar) === undefined) {
        if (l.cssDefault === undefined) continue;
        css = declareCssVar(v, def, l, css);
      }
      out.push({
        rtype: p.rtype,
        id: p.id,
        path: l.path,
        value: writeCssVar(css, l.cssVar, String(value)),
      });
    } else out.push({ rtype: p.rtype, id: p.id, path: l.path, value });
  }
  return out;
}

// ── Template presets ────────────────────────────────────────────────────────

const CSS_VAR_DEL = /--[\w-]+\s*:[^;}]*;?/g;
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

/** The preset a template value is (compared with whitespace collapsed and
 *  the CSS custom properties' values ignored — those are the other look
 *  settings), or null: custom code. */
export function matchTemplatePreset(
  presets: readonly TemplatePreset[],
  value: TemplateValue
): TemplatePreset | null {
  // Declarations are dropped whole, not just their values: a look that gained
  // a property since a widget was placed still matches that widget.
  const strip = (c: string) => squash(c.replace(CSS_VAR_DEL, ''));
  const tpl = squash(value.template);
  const css = strip(value.css);
  return (
    presets.find((p) => squash(p.template) === tpl && strip(p.css) === css) ??
    null
  );
}

/** Switching to `preset`: its code, with every custom property it declares
 *  that `currentCss` also declares keeping the current value (the colours,
 *  fonts, … set through the other settings). */
export function applyTemplatePreset(
  preset: TemplatePreset,
  currentCss: string
): TemplateValue {
  let css = preset.css;
  for (const m of preset.css.matchAll(/(--[\w-]+)\s*:/g)) {
    const cur = readCssVar(currentCss, m[1]);
    if (cur !== undefined) css = writeCssVar(css, m[1], cur);
  }
  return { template: preset.template, css };
}

/** Whether a setting is shown, given the others' current values. */
export function settingVisible(
  v: CompositeView,
  def: CompositeTypeDef,
  s: CompositeSetting
): boolean {
  if (!s.when) return true;
  return s.when((key) => {
    const other = def.settings.find((o) => o.key === key);
    return other ? readSetting(v, def, other) : undefined;
  });
}

// ── Helpers for code-defined settings ──────────────────────────────────────

function graphNode(
  v: CompositeView,
  def: CompositeTypeDef,
  role: string,
  nodeId: string
): GraphNodeDescriptor | undefined {
  const p = partDoc(v, def, role);
  if (!p) return undefined;
  return toGraphDescriptor(
    p.doc.descriptor as Parameters<typeof toGraphDescriptor>[0]
  ).nodes.find((n) => n.id === nodeId);
}

interface KeyframeDoc {
  id: string;
  t: number;
}
interface LaneDoc {
  id: string;
  keyframes?: IdMap<KeyframeDoc>;
}
interface ClipEventDoc {
  id: string;
  t: number;
  action: string;
  targetKind: string;
  targetId: string;
  payload?: unknown;
}

/** The single lane's keyframes in time order. */
function clipKeyframes(
  clip: Doc
): { laneId: string; keys: KeyframeDoc[] } | undefined {
  const lanes = itemsOf(clip.lanes as IdMap<LaneDoc> | undefined);
  const lane = lanes[0];
  if (!lane) return undefined;
  const keys = itemsOf(lane.keyframes).sort((a, b) => a.t - b.t);
  return { laneId: lane.id, keys };
}

const num = (v: unknown, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

const graphOf = (doc: Doc) =>
  toGraphDescriptor(doc.descriptor as Parameters<typeof toGraphDescriptor>[0]);

/**
 * The writes that replace graph node `nodeId` with a node of another kind (or
 * remove it, `next` null) together with its edges: every edge touching it
 * that isn't in `edges` is removed, `edges` are added. The account carries
 * over between platform nodes.
 */
export function swapNodeWrites(
  graphId: string,
  graphDoc: Doc,
  nodeId: string,
  next: { kind: string; defaultConfig: Doc } | null,
  edges: GraphEdgeDescriptor[]
): FieldWrite[] {
  const g = graphOf(graphDoc);
  const prev = g.nodes.find((n) => n.id === nodeId);
  const w = (path: string, value: unknown): FieldWrite => ({
    rtype: 'logic',
    id: graphId,
    path,
    value,
  });
  const out: FieldWrite[] = [];
  const keep = new Set(edges.map(edgeKey));
  for (const e of g.edges)
    if (
      (e.fromNodeId === nodeId || e.toNodeId === nodeId) &&
      !keep.has(edgeKey(e))
    )
      out.push(w(`descriptor.edges.${edgeKey(e)}`, null));
  if (!next) {
    if (prev) out.push(w(`descriptor.nodes.${nodeId}`, null));
    return out;
  }
  const prevCfg = (prev?.defaultConfig ?? {}) as Doc;
  const cfg: Doc = { ...next.defaultConfig };
  if ('account' in cfg && typeof prevCfg.account === 'string')
    cfg.account = prevCfg.account;
  out.push(
    w(`descriptor.nodes.${nodeId}`, {
      id: nodeId,
      kind: next.kind,
      position: prev?.position ?? { x: 0, y: 0 },
      defaultConfig: cfg,
    })
  );
  for (const e of edges) out.push(w(`descriptor.edges.${edgeKey(e)}`, e));
  return out;
}

/** The writes that make the given edges present (`on`) or absent. */
export function edgeToggleWrites(
  graphId: string,
  graphDoc: Doc,
  edges: GraphEdgeDescriptor[],
  on: boolean
): FieldWrite[] {
  const have = new Set(graphOf(graphDoc).edges.map(edgeKey));
  const out: FieldWrite[] = [];
  for (const e of edges) {
    const k = edgeKey(e);
    if (on && !have.has(k))
      out.push({
        rtype: 'logic',
        id: graphId,
        path: `descriptor.edges.${k}`,
        value: e,
      });
    if (!on && have.has(k))
      out.push({
        rtype: 'logic',
        id: graphId,
        path: `descriptor.edges.${k}`,
        value: null,
      });
  }
  return out;
}

/** Whether every one of the edges is present. */
function hasEdges(graphDoc: Doc, edges: GraphEdgeDescriptor[]): boolean {
  const have = new Set(graphOf(graphDoc).edges.map(edgeKey));
  return edges.every((e) => have.has(edgeKey(e)));
}

/** A graph edge (shorthand for the definitions below). */
export const gEdge = (
  fromNodeId: string,
  fromPort: string,
  toNodeId: string,
  toPort: string,
  kind: 'event' | 'value' = 'value'
): GraphEdgeDescriptor =>
  ({ fromNodeId, fromPort, toNodeId, toPort, kind }) as GraphEdgeDescriptor;

// ── Alert ───────────────────────────────────────────────────────────────────
//
// One alert type for every trigger (decided, user 2026-11-08). The trigger is
// the head node `ev` of the queue graph; switching it replaces that node and
// its edges into the graph. Every trigger hands its event record to the
// Message template (`text_format`, node `fmt`) as values, so `${displayName}`
// works for a sub and any payload field for a named trigger; a named
// trigger's raw payload is also `${payload}`.

export const ALERT_TRIGGERS = [
  'donation',
  'tip',
  'bits',
  'sub',
  'gift',
  'follow',
  'raid',
  'named',
] as const;
export type AlertTrigger = (typeof ALERT_TRIGGERS)[number];

interface TriggerSpec {
  kind: string;
  defaultConfig: Record<string, unknown>;
  /** Output port carrying the event record. */
  dataPort: string;
}

export const ALERT_TRIGGER_SPECS: Record<AlertTrigger, TriggerSpec> = {
  donation: {
    kind: 'overlive_redemption',
    defaultConfig: { account: '', currencyKind: '', rewardId: '' },
    dataPort: 'data',
  },
  tip: {
    kind: 'overlive_redemption',
    defaultConfig: { account: '', currencyKind: 'tip', rewardId: '' },
    dataPort: 'data',
  },
  bits: {
    kind: 'overlive_redemption',
    defaultConfig: { account: '', currencyKind: 'bits', rewardId: '' },
    dataPort: 'data',
  },
  // Gifted subs have their own (gift) event — Twitch also sends one sub per
  // recipient, so a Sub alert that took gifted subs fired once per recipient on
  // top of the gift alert (decided, user 2026-12-10: gifts don't trigger subs).
  sub: {
    kind: 'overlive_subscription',
    defaultConfig: { account: '', tier: '', isGift: 'false', resub: '' },
    dataPort: 'data',
  },
  // A new Gift alert shows gift bombs; single gifted subs get their own alert
  // via the Gift size setting (decided, user 2026-12-11).
  gift: {
    kind: 'overlive_gift_bomb',
    defaultConfig: { account: '', size: 'multiple', minCount: 0, tier: '' },
    dataPort: 'data',
  },
  follow: {
    kind: 'overlive_follow',
    defaultConfig: { account: '' },
    dataPort: 'data',
  },
  raid: {
    kind: 'overlive_raid',
    defaultConfig: { account: '' },
    dataPort: 'data',
  },
  named: {
    kind: 'on_trigger',
    defaultConfig: { name: 'alert' },
    dataPort: 'payload',
  },
};

/** The trigger node's edges into the alert's queue graph. */
export function alertTriggerEdges(
  trigger: AlertTrigger,
  /** Also carry the trigger's data through the queue (`pack.data`) — alerts
   *  placed since extensions exist do; older ones until they are prepared. */
  withData = false
): GraphEdgeDescriptor[] {
  const port = ALERT_TRIGGER_SPECS[trigger].dataPort;
  const e = (
    fromPort: string,
    toNodeId: string,
    toPort: string,
    kind: 'event' | 'value'
  ) =>
    ({
      fromNodeId: 'ev',
      fromPort,
      toNodeId,
      toPort,
      kind,
    }) as GraphEdgeDescriptor;
  return [
    e('event', 'pack', 'fire', 'event'),
    e(port, 'fmt', 'values', 'value'),
    ...(withData ? [e(port, 'pack', 'data', 'value')] : []),
    ...(trigger === 'named' ? [e('payload', 'fmt', 'payload', 'value')] : []),
  ];
}

function readTrigger(
  node: GraphNodeDescriptor | undefined
): AlertTrigger | undefined {
  if (!node) return undefined;
  const cfg = (node.defaultConfig ?? {}) as Doc;
  switch (node.kind) {
    case 'overlive_redemption':
      return cfg.currencyKind === 'tip'
        ? 'tip'
        : cfg.currencyKind === 'bits'
          ? 'bits'
          : 'donation';
    case 'overlive_subscription':
      return 'sub';
    case 'overlive_gift_bomb':
      return 'gift';
    case 'overlive_follow':
      return 'follow';
    case 'overlive_raid':
      return 'raid';
    case 'on_trigger':
      return 'named';
    default:
      return undefined;
  }
}

const isPlatform = (read: (k: string) => unknown) =>
  read('trigger') !== undefined && read('trigger') !== 'named';

const evPath = (port: string) => `descriptor.nodes.ev.defaultConfig.${port}`;

/** Graph node ids a composite extension adds start with this (`x_<extension
 *  id>`), so the host can tell them from the composite's own nodes. */
export const EXTENSION_NODE_PREFIX = 'x_';

/** Whether the alert's queue packs the trigger's data (`pack.data`). */
function packCarriesData(v: CompositeView): boolean {
  const pack = graphNode(v, ALERT_COMPOSITE, 'queue', 'pack');
  const fields = (pack?.defaultConfig as Doc | undefined)?.fields;
  return Array.isArray(fields) && fields.includes('data');
}

/** The alert's show sequencer (absent in alerts placed before extensions). */
const sequencerOf = (v: CompositeView) =>
  graphNode(v, ALERT_COMPOSITE, 'queue', 'seq');

/** Whether any composite extension has nodes in the alert's queue graph. */
function hasExtensionNodes(v: CompositeView): boolean {
  const p = partDoc(v, ALERT_COMPOSITE, 'queue');
  return (
    !!p &&
    graphOf(p.doc).nodes.some((n) => n.id.startsWith(EXTENSION_NODE_PREFIX))
  );
}

/** The alert sequencer's edges into the queue graph (see `show_sequencer`). */
export const ALERT_SEQUENCER_EDGES: GraphEdgeDescriptor[] = [
  gEdgeOf('pack', 'event', 'seq', 'kick', 'event'),
  gEdgeOf('queue', 'size', 'seq', 'pending', 'value'),
  gEdgeOf('queue', 'popped', 'seq', 'item', 'event'),
  gEdgeOf('seq', 'next', 'queue', 'pop', 'event'),
  gEdgeOf('seq', 'show', 'unpack', 'event', 'event'),
];

function gEdgeOf(
  fromNodeId: string,
  fromPort: string,
  toNodeId: string,
  toPort: string,
  kind: 'event' | 'value'
): GraphEdgeDescriptor {
  return {
    fromNodeId,
    fromPort,
    toNodeId,
    toPort,
    kind,
  } as GraphEdgeDescriptor;
}

/** The fade clip's hold end (its 3rd keyframe) and length. */
function alertClipTiming(
  v: CompositeView
): { hold: number; duration: number } | undefined {
  const clip = partDoc(v, ALERT_COMPOSITE, 'fade');
  if (!clip) return undefined;
  const duration = num(clip.doc.duration, 0);
  const k = clipKeyframes(clip.doc);
  const hold = k && k.keys.length === 4 ? k.keys[2].t : duration;
  return { hold, duration };
}

/**
 * Bring an alert placed before composite extensions to the structure they
 * build on: the queue packs the trigger's data, and a show sequencer releases
 * the alerts instead of a fixed clock (gap = clock period − clip length, so
 * the pacing stays the same).
 */
function prepareAlertExtensions(v: CompositeView): FieldWrite[] {
  const p = partDoc(v, ALERT_COMPOSITE, 'queue');
  if (!p || sequencerOf(v)) return [];
  const g = graphOf(p.doc);
  const node = (id: string) => g.nodes.find((n) => n.id === id);
  if (!node('pack') || !node('queue') || !node('unpack')) return [];
  const w = (path: string, value: unknown): FieldWrite => ({
    rtype: 'logic',
    id: p.id,
    path,
    value,
  });
  const out: FieldWrite[] = [];

  const trigger = readTrigger(node('ev'));
  if (!packCarriesData(v)) {
    const fields = (node('pack')!.defaultConfig as Doc | undefined)?.fields;
    out.push(
      w('descriptor.nodes.pack.defaultConfig.fields', [
        ...(Array.isArray(fields) ? fields : []),
        'data',
      ])
    );
    if (trigger)
      for (const e of alertTriggerEdges(trigger, true))
        if (e.toNodeId === 'pack' && e.toPort === 'data')
          out.push(w(`descriptor.edges.${edgeKey(e)}`, e));
  }

  const timing = alertClipTiming(v);
  const clock = node('clock');
  const hz = num((clock?.defaultConfig as Doc | undefined)?.hz, 0.2);
  const period = hz > 0 ? 1 / hz : 5;
  const gap = Math.max(
    0,
    Math.round((period - (timing?.duration ?? 0)) * 100) / 100
  );
  if (clock) out.push(...swapNodeWrites(p.id, p.doc, 'clock', null, []));
  out.push(
    ...edgeToggleWrites(
      p.id,
      p.doc,
      [gEdgeOf('queue', 'popped', 'unpack', 'event', 'event')],
      false
    )
  );
  const clipId =
    (node('play')?.defaultConfig as Doc | undefined)?.clipId ??
    v.marker.parts.fade;
  out.push(
    w('descriptor.nodes.seq', {
      id: 'seq',
      kind: 'show_sequencer',
      position: clock?.position ?? { x: 3, y: 1 },
      defaultConfig: {
        clipId,
        holdAt: timing?.hold ?? 0,
        gap,
        readyTimeout: 20,
        overrun: 'outlive',
      },
    })
  );
  for (const e of ALERT_SEQUENCER_EDGES)
    out.push(w(`descriptor.edges.${edgeKey(e)}`, e));
  return out;
}

export const ALERT_COMPOSITE: CompositeTypeDef = {
  type: 'alert',
  rootRtype: 'compose_layer',
  parts: {
    badgeImage: 'compose_layer',
    badgeVideo: 'compose_layer',
    caption: 'compose_layer',
    sound: 'compose_layer',
    fade: 'track_clip',
    queue: 'logic',
  },
  settings: [
    // ── Trigger ──
    {
      key: 'trigger',
      control: 'select',
      group: 'trigger',
      options: [...ALERT_TRIGGERS],
      get(v) {
        return readTrigger(graphNode(v, ALERT_COMPOSITE, 'queue', 'ev'));
      },
      set(v, value) {
        const next = value as AlertTrigger;
        const spec = ALERT_TRIGGER_SPECS[next];
        const p = partDoc(v, ALERT_COMPOSITE, 'queue');
        if (!spec || !p) return [];
        const prev = graphNode(v, ALERT_COMPOSITE, 'queue', 'ev');
        if (readTrigger(prev) === next) return [];
        return swapNodeWrites(
          p.id,
          p.doc,
          'ev',
          spec,
          alertTriggerEdges(next, packCarriesData(v))
        );
      },
    },
    {
      key: 'triggerName',
      control: 'text',
      group: 'trigger',
      suggest: 'trigger',
      links: [{ part: 'queue', path: evPath('name') }],
      when: (read) => read('trigger') === 'named',
    },
    {
      key: 'account',
      control: 'account',
      group: 'trigger',
      links: [{ part: 'queue', path: evPath('account') }],
      when: isPlatform,
    },
    {
      key: 'currency',
      control: 'select',
      group: 'trigger',
      options: ['', 'channel_points', 'superchat'],
      links: [{ part: 'queue', path: evPath('currencyKind') }],
      when: (read) => read('trigger') === 'donation',
    },
    {
      key: 'rewardId',
      control: 'text',
      group: 'trigger',
      links: [{ part: 'queue', path: evPath('rewardId') }],
      when: (read) =>
        read('trigger') === 'donation' || read('trigger') === 'tip',
    },
    {
      key: 'tier',
      control: 'select',
      group: 'trigger',
      options: ['', 'tier1', 'tier2', 'tier3', 'prime'],
      links: [{ part: 'queue', path: evPath('tier') }],
      when: (read) => read('trigger') === 'sub',
    },
    {
      key: 'gift',
      control: 'select',
      group: 'trigger',
      options: ['', 'true', 'false'],
      links: [{ part: 'queue', path: evPath('isGift') }],
      when: (read) => read('trigger') === 'sub',
    },
    {
      key: 'resub',
      control: 'select',
      group: 'trigger',
      options: ['', 'new', 'resub'],
      links: [{ part: 'queue', path: evPath('resub') }],
      when: (read) => read('trigger') === 'sub',
    },
    {
      key: 'minMonths',
      control: 'number',
      group: 'trigger',
      min: 0,
      step: 1,
      links: [{ part: 'queue', path: evPath('minMonths') }],
      when: (read) => read('trigger') === 'sub',
    },
    {
      key: 'giftSize',
      control: 'select',
      group: 'trigger',
      options: ['', 'single', 'multiple'],
      links: [{ part: 'queue', path: evPath('size') }],
      when: (read) => read('trigger') === 'gift',
    },
    {
      key: 'minCount',
      control: 'number',
      group: 'trigger',
      min: 0,
      step: 1,
      links: [{ part: 'queue', path: evPath('minCount') }],
      when: (read) => read('trigger') === 'gift',
    },
    {
      key: 'giftTier',
      control: 'select',
      group: 'trigger',
      options: ['', 'tier1', 'tier2', 'tier3'],
      links: [{ part: 'queue', path: evPath('tier') }],
      when: (read) => read('trigger') === 'gift',
    },
    // ── Text ──
    {
      key: 'message',
      control: 'text',
      group: 'text',
      links: [
        { part: 'queue', path: 'descriptor.nodes.fmt.defaultConfig.template' },
        { part: 'caption', path: 'config.content' },
      ],
    },
    {
      key: 'fontFamily',
      control: 'text',
      suggest: 'font',
      group: 'text',
      links: [{ part: 'caption', path: 'config.fontFamily' }],
    },
    {
      key: 'fontSize',
      control: 'number',
      group: 'text',
      min: 1,
      step: 1,
      links: [{ part: 'caption', path: 'config.fontSize' }],
      unit: (v) => {
        const cap = partDoc(v, ALERT_COMPOSITE, 'caption');
        if (!cap) return undefined;
        const cfg = cap.doc.config as Doc | undefined;
        return cfg?.fontSizeUnit === '%' ? '%' : 'px';
      },
    },
    {
      key: 'textColor',
      control: 'color',
      alpha: true,
      group: 'text',
      links: [{ part: 'caption', path: 'config.color' }],
    },
    // ── Badge ──
    {
      key: 'badgeType',
      control: 'select',
      group: 'badge',
      options: ['image', 'video'],
      get(v) {
        const video = partDoc(v, ALERT_COMPOSITE, 'badgeVideo');
        const image = partDoc(v, ALERT_COMPOSITE, 'badgeImage');
        if (!video && !image) return undefined;
        return video?.doc.visible === true ? 'video' : 'image';
      },
      set(v, value) {
        const video = value === 'video';
        const out: FieldWrite[] = [];
        const img = partDoc(v, ALERT_COMPOSITE, 'badgeImage');
        const vid = partDoc(v, ALERT_COMPOSITE, 'badgeVideo');
        if (img)
          out.push({
            rtype: img.rtype,
            id: img.id,
            path: 'visible',
            value: !video,
          });
        if (vid)
          out.push({
            rtype: vid.rtype,
            id: vid.id,
            path: 'visible',
            value: video,
          });
        // The fade clip restarts the video only while it is the badge: a
        // hidden video would otherwise keep decoding on every alert.
        const clip = partDoc(v, ALERT_COMPOSITE, 'fade');
        if (clip && vid) {
          const events = itemsOf(
            clip.doc.events as IdMap<ClipEventDoc> | undefined
          );
          const marker = events.find(
            (e) => e.targetId === vid.id && e.action === 'restart'
          );
          if (video && !marker) {
            const id = `${vid.id}-restart`;
            out.push({
              rtype: 'track_clip',
              id: clip.id,
              path: `events.${id}`,
              value: {
                id,
                t: 0,
                action: 'restart',
                targetKind: 'compose_layer',
                targetId: vid.id,
                payload: null,
              },
            });
          } else if (!video && marker)
            out.push({
              rtype: 'track_clip',
              id: clip.id,
              path: `events.${marker.id}`,
              value: null,
            });
        }
        return out;
      },
    },
    {
      key: 'image',
      control: 'asset',
      assetKind: 'image',
      group: 'badge',
      links: [{ part: 'badgeImage', path: 'assetId' }],
      when: (read) => read('badgeType') !== 'video',
    },
    {
      key: 'video',
      control: 'asset',
      assetKind: 'video',
      group: 'badge',
      links: [{ part: 'badgeVideo', path: 'assetId' }],
      when: (read) => read('badgeType') === 'video',
    },
    // ── Sound ──
    {
      key: 'sound',
      control: 'asset',
      assetKind: 'audio',
      group: 'sound',
      links: [{ part: 'sound', path: 'assetId' }],
    },
    {
      key: 'volume',
      control: 'slider',
      group: 'sound',
      min: 0,
      max: 1,
      step: 0.05,
      percent: true,
      links: [{ part: 'sound', path: 'config.volume' }],
    },
    // ── Timing ──
    {
      key: 'showFor',
      control: 'number',
      group: 'timing',
      min: 0.5,
      step: 0.5,
      // The fade clip is in → hold → out: keyframes at 0, fadeIn, D − fadeOut,
      // D. "Show for" is D; the fades keep their length.
      get(v) {
        const clip = partDoc(v, ALERT_COMPOSITE, 'fade');
        const d = clip?.doc.duration;
        return typeof d === 'number' && Number.isFinite(d) ? d : undefined;
      },
      set(v, value) {
        const clip = partDoc(v, ALERT_COMPOSITE, 'fade');
        const d = Number(value);
        if (!clip || !Number.isFinite(d) || d <= 0) return [];
        const out: FieldWrite[] = [
          { rtype: 'track_clip', id: clip.id, path: 'duration', value: d },
        ];
        const k = clipKeyframes(clip.doc);
        if (k && k.keys.length === 4) {
          const [, inEnd, outStart, end] = k.keys;
          const fadeOut = Math.max(0, end.t - outStart.t);
          const hold = Math.max(inEnd.t, d - fadeOut);
          const kfPath = (id: string) => `lanes.${k.laneId}.keyframes.${id}.t`;
          out.push(
            {
              rtype: 'track_clip',
              id: clip.id,
              path: kfPath(outStart.id),
              value: hold,
            },
            { rtype: 'track_clip', id: clip.id, path: kfPath(end.id), value: d }
          );
          const q = partDoc(v, ALERT_COMPOSITE, 'queue');
          if (q && sequencerOf(v))
            out.push({
              rtype: 'logic',
              id: q.id,
              path: 'descriptor.nodes.seq.defaultConfig.holdAt',
              value: hold,
            });
        }
        return out;
      },
    },
    {
      key: 'gap',
      control: 'number',
      group: 'timing',
      min: 0,
      step: 0.5,
      // With a sequencer: the pause after each alert. In alerts placed before
      // extensions, the queue releases one alert per clock tick: gap = 1 / hz.
      get(v) {
        const seq = sequencerOf(v);
        if (seq) return num((seq.defaultConfig as Doc | undefined)?.gap, 0);
        const clock = graphNode(v, ALERT_COMPOSITE, 'queue', 'clock');
        if (!clock) return undefined;
        const hz = num((clock.defaultConfig as Doc | undefined)?.hz, 0.2);
        return hz > 0 ? Math.round((1 / hz) * 100) / 100 : undefined;
      },
      set(v, value) {
        const p = partDoc(v, ALERT_COMPOSITE, 'queue');
        const gap = Number(value);
        if (p && sequencerOf(v) && Number.isFinite(gap) && gap >= 0)
          return [
            {
              rtype: 'logic',
              id: p.id,
              path: 'descriptor.nodes.seq.defaultConfig.gap',
              value: gap,
            },
          ];
        if (!p || !Number.isFinite(gap) || gap <= 0) return [];
        return [
          {
            rtype: 'logic',
            id: p.id,
            path: 'descriptor.nodes.clock.defaultConfig.hz',
            value: 1 / gap,
          },
        ];
      },
    },
    // ── Extensions (plugins adding to the alert, e.g. text-to-speech) ──
    // Shown once an extension is on: how long the alert waits for them to be
    // ready, and what happens when one runs longer than the alert.
    {
      key: 'readyTimeout',
      control: 'number',
      group: 'extensions',
      min: 0,
      step: 1,
      get(v) {
        const seq = sequencerOf(v);
        if (!seq || !hasExtensionNodes(v)) return undefined;
        return num((seq.defaultConfig as Doc | undefined)?.readyTimeout, 20);
      },
      set(v, value) {
        const p = partDoc(v, ALERT_COMPOSITE, 'queue');
        const n = Number(value);
        if (!p || !sequencerOf(v) || !Number.isFinite(n) || n < 0) return [];
        return [
          {
            rtype: 'logic',
            id: p.id,
            path: 'descriptor.nodes.seq.defaultConfig.readyTimeout',
            value: n,
          },
        ];
      },
      when: (read) => read('readyTimeout') !== undefined,
    },
    {
      key: 'overrun',
      control: 'select',
      group: 'extensions',
      options: ['outlive', 'extend', 'cut'],
      get(v) {
        const seq = sequencerOf(v);
        if (!seq || !hasExtensionNodes(v)) return undefined;
        const o = (seq.defaultConfig as Doc | undefined)?.overrun;
        return o === 'extend' || o === 'cut' ? o : 'outlive';
      },
      set(v, value) {
        const p = partDoc(v, ALERT_COMPOSITE, 'queue');
        if (
          !p ||
          !sequencerOf(v) ||
          !['outlive', 'extend', 'cut'].includes(String(value))
        )
          return [];
        return [
          {
            rtype: 'logic',
            id: p.id,
            path: 'descriptor.nodes.seq.defaultConfig.overrun',
            value: String(value),
          },
        ];
      },
      when: (read) => read('overrun') !== undefined,
    },
  ],
  prepareExtensions: prepareAlertExtensions,
};

// ── Demo data (the `demo` of the widget types) ────────────────────────────────

/** A running timer for demo data (about 20 minutes left). */
const demoTimer = () => {
  const now = Date.now() / 1000;
  return {
    endsAt: now + 1234,
    remaining: 1234,
    total: 3600,
    running: true,
    finished: false,
  };
};
const has = (v: unknown) => v !== undefined && v !== null && v !== '';

export const DEMO_CHAT = [
  {
    id: 'demo-1',
    displayName: 'PixelPanda',
    color: '#ff7f50',
    html: 'hello everyone! 👋',
  },
  {
    id: 'demo-2',
    displayName: 'nightowl_88',
    color: '#7fd4ff',
    html: 'that was a great play, can we see it again?',
  },
  { id: 'demo-3', displayName: 'Moonbeam', color: '#b388ff', html: 'GG' },
  {
    id: 'demo-4',
    displayName: 'captain_cozy',
    color: '#8bd17c',
    html: 'just got here, what did I miss?',
  },
];

/** A feed's Template setting: its preset looks (`compositeLooks.ts`) or
 *  custom code, on the template + CSS fields under `prefix`. */
const templateSetting = (
  presets: TemplatePreset[],
  prefix = 'config'
): CompositeSetting => ({
  key: 'template',
  control: 'template',
  group: 'look',
  presets,
  links: [
    { part: 'panel', path: `${prefix}.template` },
    { part: 'panel', path: `${prefix}.css` },
  ],
});

// ── Chat overlays ───────────────────────────────────────────────────────────
//
// The look lives in the feed's CSS, which the composite version declares as
// custom properties on `.chat` so settings can address them.

const chatLookSettings = (
  cssPart: string,
  cssPath: string
): CompositeSetting[] => [
  {
    key: 'fontFamily',
    control: 'text',
    suggest: 'font',
    group: 'look',
    links: [{ part: cssPart, path: cssPath, cssVar: '--chat-font' }],
  },
  {
    key: 'fontSize',
    control: 'text',
    cssLength: true,
    group: 'look',
    links: [{ part: cssPart, path: cssPath, cssVar: '--chat-size' }],
  },
  {
    key: 'textColor',
    control: 'color',
    alpha: true,
    group: 'look',
    links: [{ part: cssPart, path: cssPath, cssVar: '--chat-color' }],
  },
  {
    key: 'bubbleColor',
    control: 'color',
    alpha: true,
    group: 'look',
    links: [{ part: cssPart, path: cssPath, cssVar: '--chat-bubble' }],
  },
];

const chatFeedSettings: CompositeSetting[] = [
  {
    key: 'account',
    control: 'account',
    group: 'chat',
    links: [
      { part: 'feed', path: 'descriptor.nodes.feed.defaultConfig.account' },
    ],
  },
  {
    key: 'maxMessages',
    control: 'number',
    group: 'chat',
    min: 1,
    step: 1,
    links: [
      { part: 'feed', path: 'descriptor.nodes.feed.defaultConfig.maxLength' },
    ],
  },
];

export const CHAT_OVERLAY_COMPOSITE: CompositeTypeDef = {
  type: 'chat_overlay',
  rootRtype: 'compose_layer',
  parts: { panel: 'compose_layer', feed: 'logic' },
  demo: () => ({ chat: DEMO_CHAT }),
  // A new message.
  states: {
    changed: (now, before) =>
      fieldChanged(now, before, (f) => (last(f.chat) as { id?: unknown })?.id),
  },
  settings: [
    ...chatFeedSettings,
    templateSetting(chatLooks('16px')),
    ...chatLookSettings('panel', 'config.css'),
  ],
};

export const CHAT_OVERLAY_3D_COMPOSITE: CompositeTypeDef = {
  type: 'chat_overlay_3d',
  rootRtype: 'scene_node',
  parts: { panel: 'scene_node', feed: 'logic' },
  demo: () => ({ chat: DEMO_CHAT }),
  settings: [
    ...chatFeedSettings,
    templateSetting(chatLooks('28px'), 'components.feed'),
    ...chatLookSettings('panel', 'components.feed.css'),
  ],
};

export const SCROLLING_CHAT_COMPOSITE: CompositeTypeDef = {
  type: 'scrolling_chat',
  rootRtype: 'scene_node',
  parts: { message: 'scene_node', scroll: 'track_clip', flow: 'logic' },
  settings: [
    {
      key: 'account',
      control: 'account',
      group: 'chat',
      links: [
        { part: 'flow', path: 'descriptor.nodes.chat.defaultConfig.account' },
      ],
    },
    {
      key: 'fontSize',
      control: 'number',
      group: 'look',
      min: 1,
      step: 1,
      links: [{ part: 'message', path: 'components.text.fontSize' }],
    },
    {
      key: 'textColor',
      control: 'color',
      group: 'look',
      links: [{ part: 'message', path: 'components.text.color' }],
    },
    {
      key: 'crossTime',
      control: 'number',
      group: 'motion',
      min: 0.5,
      step: 0.5,
      // The sweep is one lane from the right edge to the left over the whole
      // clip: crossing time is the clip length, and the last keyframe moves
      // with it.
      get(v) {
        const clip = partDoc(v, SCROLLING_CHAT_COMPOSITE, 'scroll');
        return clip ? (clip.doc.duration as number | undefined) : undefined;
      },
      set(v, value) {
        const clip = partDoc(v, SCROLLING_CHAT_COMPOSITE, 'scroll');
        const d = Number(value);
        if (!clip || !Number.isFinite(d) || d <= 0) return [];
        const out: FieldWrite[] = [
          { rtype: 'track_clip', id: clip.id, path: 'duration', value: d },
        ];
        const k = clipKeyframes(clip.doc);
        const last = k?.keys[k.keys.length - 1];
        if (k && last && k.keys.length > 1)
          out.push({
            rtype: 'track_clip',
            id: clip.id,
            path: `lanes.${k.laneId}.keyframes.${last.id}.t`,
            value: d,
          });
        return out;
      },
    },
    {
      key: 'heightMin',
      control: 'number',
      group: 'motion',
      step: 0.1,
      links: [{ part: 'flow', path: 'descriptor.nodes.ry.defaultConfig.min' }],
    },
    {
      key: 'heightMax',
      control: 'number',
      group: 'motion',
      step: 0.1,
      links: [{ part: 'flow', path: 'descriptor.nodes.ry.defaultConfig.max' }],
    },
    {
      key: 'depthMin',
      control: 'number',
      group: 'motion',
      step: 0.1,
      links: [{ part: 'flow', path: 'descriptor.nodes.rz.defaultConfig.min' }],
    },
    {
      key: 'depthMax',
      control: 'number',
      group: 'motion',
      step: 0.1,
      links: [{ part: 'flow', path: 'descriptor.nodes.rz.defaultConfig.max' }],
    },
  ],
};

// ── Stream widgets (batch 2) ────────────────────────────────────────────────
//
// See dev-notes/plans/stream-widgets.md. Each is a feed layer (template + CSS
// with custom properties for the look) driven by a small graph that publishes
// with `set_data`. Timers keep their state in a `deadline` node's variable and
// are counted down on the page (`<Countdown>`); nothing is published per
// second (decided, user 2026-11-09).

/** Events a widget can count or list. */
export const EVENT_SOURCES = [
  'follow',
  'sub',
  'gift',
  'bits',
  'tip',
  'raid',
  'named',
] as const;
export type EventSource = (typeof EVENT_SOURCES)[number];

export interface SourceSpec {
  kind: string;
  defaultConfig: Doc;
  /** Output with the viewer's display name. */
  user?: string;
  /** Output with the amount (count, bits, money, viewers); none → 1. */
  amount?: string;
}

/** Subs count without gifted ones: a gift bomb is its own event (and Twitch
 *  also sends one sub per recipient, which would count it twice). */
export const EVENT_SOURCE_SPECS: Record<EventSource, SourceSpec> = {
  follow: {
    kind: 'overlive_follow',
    defaultConfig: { account: '' },
    user: 'displayName',
  },
  sub: {
    kind: 'overlive_subscription',
    defaultConfig: { account: '', tier: '', isGift: 'false' },
    user: 'displayName',
  },
  gift: {
    kind: 'overlive_gift_bomb',
    defaultConfig: { account: '' },
    user: 'gifterDisplayName',
    amount: 'count',
  },
  bits: {
    kind: 'overlive_redemption',
    defaultConfig: { account: '', currencyKind: 'bits', rewardId: '' },
    user: 'displayName',
    amount: 'amount',
  },
  tip: {
    kind: 'overlive_redemption',
    defaultConfig: { account: '', currencyKind: 'tip', rewardId: '' },
    user: 'displayName',
    amount: 'amount',
  },
  raid: {
    kind: 'overlive_raid',
    defaultConfig: { account: '' },
    user: 'fromDisplayName',
    amount: 'viewerCount',
  },
  named: {
    kind: 'on_trigger',
    defaultConfig: { name: 'goal' },
    amount: 'payload',
  },
};

/** Which event source a graph node is. */
export function readSource(
  node: GraphNodeDescriptor | undefined
): EventSource | undefined {
  if (!node) return undefined;
  const cfg = (node.defaultConfig ?? {}) as Doc;
  if (node.kind === 'overlive_redemption')
    return cfg.currencyKind === 'tip'
      ? 'tip'
      : cfg.currencyKind === 'bits'
        ? 'bits'
        : undefined;
  return (Object.keys(EVENT_SOURCE_SPECS) as EventSource[]).find(
    (k) => EVENT_SOURCE_SPECS[k].kind === node.kind
  );
}

/** Edges from a source node into the inputs `to` maps its outputs onto. */
function sourceEdges(
  srcId: string,
  src: EventSource,
  to: {
    fire: [string, string];
    user?: [string, string];
    amount?: [string, string];
  }
): GraphEdgeDescriptor[] {
  const spec = EVENT_SOURCE_SPECS[src];
  const out = [gEdge(srcId, 'event', to.fire[0], to.fire[1], 'event')];
  if (to.user && spec.user) out.push(gEdge(srcId, spec.user, ...to.user));
  if (to.amount && spec.amount)
    out.push(gEdge(srcId, spec.amount, ...to.amount));
  return out;
}

/** The node ids of a graph part that exist. */
function existingNodes(
  v: CompositeView,
  def: CompositeTypeDef,
  role: string,
  ids: string[]
): string[] {
  const p = partDoc(v, def, role);
  if (!p) return [];
  const have = new Set(graphOf(p.doc).nodes.map((n) => n.id));
  return ids.filter((id) => have.has(id));
}

/** One account setting for every platform node of a graph that exists (a
 *  removed source has nothing to write into). */
function accountSetting(
  getDef: () => CompositeTypeDef,
  role: string,
  nodeIds: string[],
  group: string
): CompositeSetting {
  return {
    key: 'account',
    control: 'account',
    group,
    get(v) {
      const def = getDef();
      const [first] = existingNodes(v, def, role, nodeIds);
      if (!first) return undefined;
      const cfg = graphNode(v, def, role, first)?.defaultConfig as
        | Doc
        | undefined;
      return typeof cfg?.account === 'string' ? cfg.account : '';
    },
    set(v, value) {
      const def = getDef();
      const p = partDoc(v, def, role);
      if (!p) return [];
      return existingNodes(v, def, role, nodeIds).map((id) => ({
        rtype: 'logic' as const,
        id: p.id,
        path: `descriptor.nodes.${id}.defaultConfig.account`,
        value,
      }));
    },
  };
}

/** A two-way setting that is "on" when the edges are present. */
function edgeSetting(
  getDef: () => CompositeTypeDef,
  role: string,
  key: string,
  group: string,
  edges: GraphEdgeDescriptor[],
  values: [on: string | boolean, off: string | boolean],
  extra: Partial<CompositeSetting> = {}
): CompositeSetting {
  const toggle = typeof values[0] === 'boolean';
  return {
    key,
    control: toggle ? 'toggle' : 'select',
    group,
    ...(toggle ? {} : { options: [values[0] as string, values[1] as string] }),
    get(v) {
      const p = partDoc(v, getDef(), role);
      if (!p) return undefined;
      return hasEdges(p.doc, edges) ? values[0] : values[1];
    },
    set(v, value) {
      const p = partDoc(v, getDef(), role);
      if (!p) return [];
      return edgeToggleWrites(p.id, p.doc, edges, value === values[0]);
    },
    ...extra,
  };
}

/** Feed-layer look: custom properties every widget's CSS declares. */
const widgetLook = (
  withAccent: boolean,
  withTrack = false
): CompositeSetting[] => [
  {
    key: 'fontFamily',
    control: 'text',
    suggest: 'font',
    group: 'look',
    links: [{ part: 'panel', path: 'config.css', cssVar: '--w-font' }],
  },
  {
    key: 'fontSize',
    control: 'text',
    cssLength: true,
    group: 'look',
    links: [{ part: 'panel', path: 'config.css', cssVar: '--w-size' }],
  },
  {
    key: 'textColor',
    control: 'color',
    alpha: true,
    group: 'look',
    links: [{ part: 'panel', path: 'config.css', cssVar: '--w-color' }],
  },
  ...(withAccent
    ? [
        {
          key: 'accentColor',
          control: 'color' as const,
          alpha: true,
          group: 'look',
          links: [{ part: 'panel', path: 'config.css', cssVar: '--w-accent' }],
        },
      ]
    : []),
  ...(withTrack
    ? [
        {
          key: 'trackColor',
          control: 'color' as const,
          alpha: true,
          group: 'look',
          links: [{ part: 'panel', path: 'config.css', cssVar: '--w-track' }],
        },
      ]
    : []),
];

/** Row look of the list widgets (recent events): custom properties their
 *  looks declare. Added after widgets were placed, so each carries its
 *  default (`cssDefault`) — see `LIST_VARS` in compositeLooks. */
/** A look setting on one of the list widgets' custom properties. */
const listVar = (
  key: string,
  cssVar: keyof typeof LIST_VARS,
  control: CompositeSetting['control'],
  extra: Partial<CompositeSetting> = {}
): CompositeSetting => ({
  key,
  control,
  group: 'look',
  links: [
    {
      part: 'panel',
      path: 'config.css',
      cssVar,
      cssDefault: LIST_VARS[cssVar],
    },
  ],
  ...extra,
});

const NAME_WEIGHTS = ['400', '600', '700', '800', '900'];

const listLook = (): CompositeSetting[] => [
  listVar('rowColor', '--w-row', 'color', { alpha: true }),
  listVar('rowRadius', '--w-radius', 'text', { cssLength: true }),
  listVar('rowGap', '--w-gap', 'text', { cssLength: true }),
  listVar('rowPadding', '--w-pad', 'text', { cssLength: true }),
  listVar('nameWeight', '--w-weight', 'select', { options: NAME_WEIGHTS }),
  listVar('shadowColor', '--w-shadow', 'color', { alpha: true }),
];

/** The one-entry widgets (latest event, top supporter): the same custom
 *  properties, named for a single box. */
const singleLook = (): CompositeSetting[] => [
  listVar('boxColor', '--w-row', 'color', { alpha: true }),
  listVar('boxRadius', '--w-radius', 'text', { cssLength: true }),
  listVar('boxPadding', '--w-pad', 'text', { cssLength: true }),
  listVar('nameWeight', '--w-weight', 'select', { options: NAME_WEIGHTS }),
  listVar('shadowColor', '--w-shadow', 'color', { alpha: true }),
];

const cfgPath = (node: string, port: string) =>
  `descriptor.nodes.${node}.defaultConfig.${port}`;

/** Start / pause / resume / reset by named triggers `<base> start` etc. */
const TIMER_TRIGGERS = [
  ['tStart', 'start'],
  ['tPause', 'pause'],
  ['tResume', 'resume'],
  ['tReset', 'reset'],
] as const;

function controlNameSetting(
  getDef: () => CompositeTypeDef,
  role: string
): CompositeSetting {
  return {
    key: 'controlName',
    control: 'text',
    group: 'control',
    suggest: 'triggerBase',
    get(v) {
      const n = graphNode(v, getDef(), role, 'tStart');
      const name = (n?.defaultConfig as Doc | undefined)?.name;
      if (typeof name !== 'string') return n ? '' : undefined;
      return name.replace(/ start$/, '');
    },
    set(v, value) {
      const p = partDoc(v, getDef(), role);
      if (!p) return [];
      const base = String(value ?? '').trim();
      return existingNodes(
        v,
        getDef(),
        role,
        TIMER_TRIGGERS.map(([id]) => id)
      ).map((id) => ({
        rtype: 'logic' as const,
        id: p.id,
        path: cfgPath(id, 'name'),
        value: `${base} ${TIMER_TRIGGERS.find(([t]) => t === id)![1]}`,
      }));
    },
  };
}

const nodeExists =
  (getDef: () => CompositeTypeDef, role: string, id: string) =>
  (v: CompositeView) => (graphNode(v, getDef(), role, id) ? true : undefined);

/** Seconds settings stored elsewhere in another unit (e.g. per 100 bits). */
function scaledSetting(
  getDef: () => CompositeTypeDef,
  key: string,
  group: string,
  role: string,
  node: string,
  port: string,
  factor: number
): CompositeSetting {
  return {
    key,
    control: 'duration',
    group,
    get(v) {
      const n = graphNode(v, getDef(), role, node);
      if (!n) return undefined;
      return num((n.defaultConfig as Doc | undefined)?.[port], 0) * factor;
    },
    set(v, value) {
      const p = partDoc(v, getDef(), role);
      const x = Number(value);
      if (!p || !Number.isFinite(x)) return [];
      return [
        {
          rtype: 'logic',
          id: p.id,
          path: cfgPath(node, port),
          value: x / factor,
        },
      ];
    },
  };
}

// ── Goal ──
// Shows a goal as a bar: the channel's Twitch goal, or a goal of your own
// whose count is a project variable — counted from an event, set by hand in
// the settings, or changed by any other graph.

const GOAL_TWITCH_EDGES = [
  gEdge('goal', 'event', 'sd', 'fire', 'event'),
  gEdge('goal', 'current', 'sd', 'current'),
  gEdge('goal', 'target', 'sd', 'target'),
  gEdge('goal', 'description', 'sd', 'label'),
];
const GOAL_MANUAL_EDGES = [
  gEdge('get', 'changed', 'sd', 'fire', 'event'),
  gEdge('get', 'value', 'sd', 'current'),
];
export const GOAL_RESET_EDGES = [
  gEdge('online', 'event', 'zero', 'fire', 'event'),
];
export const goalCountEdges = (src: EventSource) =>
  sourceEdges('src', src, { fire: ['inc', 'fire'], amount: ['inc', 'by'] });

const isManual = (read: (k: string) => unknown) => read('source') === 'manual';

export const GOAL_COMPOSITE: CompositeTypeDef = {
  type: 'goal',
  rootRtype: 'compose_layer',
  parts: { panel: 'compose_layer', flow: 'logic' },
  uniqueVariable: 'goal',
  // The goal moved up.
  states: {
    changed: (now, before) =>
      Number(now.current) > Number(before.current ?? Infinity),
  },
  // Keeps your own label / target; fills what the goal's events bring.
  demo: (live) => {
    const target = Number(live.target) > 0 ? Number(live.target) : 50;
    return {
      label: has(live.label) ? live.label : 'Follower goal',
      target,
      current: Math.round(target * 0.74),
    };
  },
  settings: [
    {
      key: 'source',
      control: 'select',
      group: 'goal',
      options: ['twitch', 'manual'],
      get(v) {
        const p = partDoc(v, GOAL_COMPOSITE, 'flow');
        if (!p) return undefined;
        return hasEdges(p.doc, GOAL_TWITCH_EDGES) ? 'twitch' : 'manual';
      },
      set(v, value) {
        const p = partDoc(v, GOAL_COMPOSITE, 'flow');
        if (!p) return [];
        const twitch = value === 'twitch';
        return [
          ...edgeToggleWrites(p.id, p.doc, GOAL_MANUAL_EDGES, !twitch),
          ...edgeToggleWrites(p.id, p.doc, GOAL_TWITCH_EDGES, twitch),
        ];
      },
    },
    accountSetting(
      () => GOAL_COMPOSITE,
      'flow',
      ['goal', 'src', 'online'],
      'goal'
    ),
    {
      key: 'goalKind',
      control: 'select',
      group: 'goal',
      options: [
        '',
        'follow',
        'subscription',
        'subscription_count',
        'new_subscription',
        'new_subscription_count',
        'new_bit',
        'new_cheerer',
      ],
      links: [{ part: 'flow', path: cfgPath('goal', 'kind') }],
      when: (read) => read('source') === 'twitch',
    },
    {
      key: 'label',
      control: 'text',
      group: 'goal',
      links: [{ part: 'flow', path: cfgPath('sd', 'label') }],
      when: isManual,
    },
    {
      key: 'target',
      control: 'number',
      group: 'goal',
      min: 0,
      step: 1,
      links: [{ part: 'flow', path: cfgPath('sd', 'target') }],
      when: isManual,
    },
    {
      key: 'current',
      control: 'variable',
      group: 'goal',
      node: { part: 'flow', id: 'get' },
      get: nodeExists(() => GOAL_COMPOSITE, 'flow', 'get'),
      when: isManual,
    },
    {
      key: 'count',
      control: 'select',
      group: 'goal',
      options: ['none', ...EVENT_SOURCES],
      get(v) {
        if (!partDoc(v, GOAL_COMPOSITE, 'flow')) return undefined;
        return (
          readSource(graphNode(v, GOAL_COMPOSITE, 'flow', 'src')) ?? 'none'
        );
      },
      set(v, value) {
        const p = partDoc(v, GOAL_COMPOSITE, 'flow');
        if (!p) return [];
        const src = value as EventSource | 'none';
        if (src === 'none') return swapNodeWrites(p.id, p.doc, 'src', null, []);
        const spec = EVENT_SOURCE_SPECS[src];
        if (!spec) return [];
        if (readSource(graphNode(v, GOAL_COMPOSITE, 'flow', 'src')) === src)
          return [];
        return swapNodeWrites(p.id, p.doc, 'src', spec, goalCountEdges(src));
      },
      when: isManual,
    },
    {
      key: 'countTrigger',
      control: 'text',
      group: 'goal',
      suggest: 'trigger',
      links: [{ part: 'flow', path: cfgPath('src', 'name') }],
      when: (read) => isManual(read) && read('count') === 'named',
    },
    {
      key: 'variable',
      control: 'text',
      group: 'goal',
      suggest: 'variable',
      links: [
        { part: 'flow', path: cfgPath('get', 'name') },
        { part: 'flow', path: cfgPath('inc', 'name') },
        { part: 'flow', path: cfgPath('zero', 'name') },
      ],
      when: isManual,
    },
    edgeSetting(
      () => GOAL_COMPOSITE,
      'flow',
      'period',
      'goal',
      GOAL_RESET_EDGES,
      ['stream', 'always'],
      {
        when: isManual,
      }
    ),
    templateSetting(GOAL_LOOKS),
    ...widgetLook(true, true),
  ],
};

// ── Countdown ──

export const COUNTDOWN_UNTIL_EDGES = [gEdge('dt', 'fromNow', 'dl', 'duration')];

export const COUNTDOWN_COMPOSITE: CompositeTypeDef = {
  type: 'countdown',
  rootRtype: 'compose_layer',
  parts: { panel: 'compose_layer', timer: 'logic' },
  uniqueTriggerBase: 'countdown',
  demo: () => ({ timer: demoTimer() }),
  settings: [
    {
      key: 'controls',
      control: 'timer',
      group: 'control',
      node: { part: 'timer', id: 'dl' },
      get: nodeExists(() => COUNTDOWN_COMPOSITE, 'timer', 'dl'),
    },
    edgeSetting(
      () => COUNTDOWN_COMPOSITE,
      'timer',
      'mode',
      'timer',
      COUNTDOWN_UNTIL_EDGES,
      ['until', 'duration']
    ),
    {
      key: 'duration',
      control: 'duration',
      group: 'timer',
      links: [{ part: 'timer', path: cfgPath('dl', 'duration') }],
      when: (read) => read('mode') === 'duration',
    },
    {
      key: 'until',
      control: 'text',
      group: 'timer',
      links: [{ part: 'timer', path: cfgPath('dt', 'text') }],
      when: (read) => read('mode') === 'until',
    },
    {
      key: 'title',
      control: 'text',
      group: 'timer',
      links: [{ part: 'timer', path: cfgPath('sd', 'title') }],
    },
    {
      key: 'finishTrigger',
      control: 'text',
      group: 'control',
      suggest: 'trigger',
      links: [{ part: 'timer', path: cfgPath('done', 'name') }],
    },
    controlNameSetting(() => COUNTDOWN_COMPOSITE, 'timer'),
    templateSetting(timerLooks('countdown')),
    ...widgetLook(false),
  ],
};

// ── Subathon ──
// Support adds time: each source's amount × its rate, times the factor of the
// stage the total length has reached (soft limit), capped so the total never
// passes the hard limit. Subs count without gifted ones (gift bombs add per
// gifted sub).

/** Stored hard cap meaning "none" (≈ 31 years). */
export const NO_CAP = 1e9;

export const SUBATHON_SOURCES = [
  'sub',
  'gift',
  'bits',
  'tip',
  'follow',
] as const;

export const SUBATHON_COMPOSITE: CompositeTypeDef = {
  type: 'subathon',
  rootRtype: 'compose_layer',
  parts: { panel: 'compose_layer', flow: 'logic' },
  uniqueTriggerBase: 'subathon',
  // Time was added (a second's slack for the clocks).
  states: {
    changed: (now, before) => {
      const a = timerLeft(now.timer);
      const b = timerLeft(before.timer);
      return a !== null && b !== null && a > b + 1;
    },
  },
  demo: () => ({ timer: demoTimer() }),
  settings: [
    {
      key: 'controls',
      control: 'timer',
      group: 'control',
      node: { part: 'flow', id: 'dl' },
      get: nodeExists(() => SUBATHON_COMPOSITE, 'flow', 'dl'),
    },
    accountSetting(
      () => SUBATHON_COMPOSITE,
      'flow',
      ['sSub', 'sGift', 'sBits', 'sTip', 'sFollow'],
      'timer'
    ),
    {
      key: 'initial',
      control: 'duration',
      group: 'timer',
      links: [{ part: 'flow', path: cfgPath('dl', 'duration') }],
    },
    {
      key: 'title',
      control: 'text',
      group: 'timer',
      links: [{ part: 'flow', path: cfgPath('sd', 'title') }],
    },
    {
      key: 'perSub',
      control: 'duration',
      group: 'rates',
      links: [{ part: 'flow', path: cfgPath('mSub', 'b') }],
    },
    {
      key: 'perGift',
      control: 'duration',
      group: 'rates',
      links: [{ part: 'flow', path: cfgPath('mGift', 'b') }],
    },
    scaledSetting(
      () => SUBATHON_COMPOSITE,
      'per100Bits',
      'rates',
      'flow',
      'mBits',
      'b',
      100
    ),
    {
      key: 'perTip',
      control: 'duration',
      group: 'rates',
      links: [{ part: 'flow', path: cfgPath('mTip', 'b') }],
    },
    {
      key: 'perFollow',
      control: 'duration',
      group: 'rates',
      links: [{ part: 'flow', path: cfgPath('mFollow', 'b') }],
    },
    {
      key: 'hardCap',
      control: 'duration',
      group: 'limits',
      // 0 = no cap, stored as NO_CAP.
      get(v) {
        const n = graphNode(v, SUBATHON_COMPOSITE, 'flow', 'cap');
        if (!n) return undefined;
        const a = num((n.defaultConfig as Doc | undefined)?.a, NO_CAP);
        return a >= NO_CAP ? 0 : a;
      },
      set(v, value) {
        const p = partDoc(v, SUBATHON_COMPOSITE, 'flow');
        const x = Number(value);
        if (!p || !Number.isFinite(x) || x < 0) return [];
        return [
          {
            rtype: 'logic',
            id: p.id,
            path: cfgPath('cap', 'a'),
            value: x === 0 ? NO_CAP : x,
          },
        ];
      },
    },
    {
      key: 'plannedStart',
      control: 'text',
      group: 'limits',
      links: [{ part: 'flow', path: cfgPath('st', 'plannedStart') }],
    },
    {
      key: 'stages',
      control: 'stages',
      group: 'limits',
      links: [{ part: 'flow', path: cfgPath('st', 'steps') }],
      plan: { initial: 'initial', start: 'plannedStart' },
    },
    controlNameSetting(() => SUBATHON_COMPOSITE, 'flow'),
    templateSetting(timerLooks('subathon')),
    ...widgetLook(false),
  ],
};

// ── Recent events ──

export const RECENT_SOURCES = [
  'follow',
  'sub',
  'gift',
  'bits',
  'tip',
  'raid',
] as const;
export type RecentSource = (typeof RECENT_SOURCES)[number];
const cap1 = (s: string) => s[0].toUpperCase() + s.slice(1);
/** Graph node ids of one source of the recent-events list. */
export const recentIds = (src: RecentSource) => ({
  node: `s${cap1(src)}`,
  pack: `p${cap1(src)}`,
});
/** Default text after the name of each source's entry. */
export const RECENT_LABELS: Record<RecentSource, string> = {
  follow: 'followed',
  sub: 'subscribed',
  gift: 'gifted subs:',
  bits: 'cheered',
  tip: 'tipped',
  raid: 'raided with',
};
export const RECENT_RESET_EDGES = [
  gEdge('online', 'event', 'tl', 'reset', 'event'),
];

export const RECENT_EVENTS_COMPOSITE: CompositeTypeDef = {
  type: 'recent_events',
  rootRtype: 'compose_layer',
  parts: { panel: 'compose_layer', flow: 'logic' },
  // A new entry on top.
  states: {
    changed: (now, before) => fieldChanged(now, before, (f) => first(f.recent)),
  },
  demo: () => ({
    recent: [
      { at: 6, name: 'PixelPanda', label: RECENT_LABELS.bits, amount: 500 },
      { at: 5, name: 'nightowl_88', label: RECENT_LABELS.sub, amount: 1 },
      { at: 4, name: 'Moonbeam', label: RECENT_LABELS.gift, amount: 5 },
      { at: 3, name: 'captain_cozy', label: RECENT_LABELS.follow, amount: 1 },
      { at: 2, name: 'StreamerFriend', label: RECENT_LABELS.raid, amount: 42 },
    ],
  }),
  settings: [
    accountSetting(
      () => RECENT_EVENTS_COMPOSITE,
      'flow',
      [...RECENT_SOURCES.map((s) => recentIds(s).node), 'online'],
      'events'
    ),
    ...RECENT_SOURCES.flatMap((src): CompositeSetting[] => {
      const { node, pack } = recentIds(src);
      const show = `show${cap1(src)}`;
      return [
        edgeSetting(
          () => RECENT_EVENTS_COMPOSITE,
          'flow',
          show,
          'events',
          [gEdge(node, 'event', pack, 'fire', 'event')],
          [true, false]
        ),
        {
          key: `label${cap1(src)}`,
          control: 'text',
          group: 'events',
          links: [{ part: 'flow', path: cfgPath(pack, 'label') }],
          when: (read) => read(show) === true,
        },
      ];
    }),
    {
      key: 'maxEntries',
      control: 'number',
      group: 'list',
      min: 1,
      step: 1,
      links: [{ part: 'flow', path: cfgPath('tl', 'keep') }],
    },
    edgeSetting(
      () => RECENT_EVENTS_COMPOSITE,
      'flow',
      'period',
      'list',
      RECENT_RESET_EDGES,
      ['stream', 'always']
    ),
    templateSetting(RECENT_LOOKS),
    ...widgetLook(true),
    ...listLook(),
  ],
};

// ── Top supporters ──

export const TOP_METRICS = ['bits', 'tip', 'gift', 'sub', 'raid'] as const;
export type TopMetric = (typeof TOP_METRICS)[number];
export const topEdges = (src: EventSource) =>
  sourceEdges('src', src, {
    fire: ['tl', 'add'],
    user: ['tl', 'user'],
    amount: ['tl', 'amount'],
  });

export const TOP_SUPPORTERS_COMPOSITE: CompositeTypeDef = {
  type: 'top_supporters',
  rootRtype: 'compose_layer',
  parts: { panel: 'compose_layer', flow: 'logic' },
  // The list changed (names, order or totals).
  states: {
    changed: (now, before) => fieldChanged(now, before, (f) => f.top),
  },
  demo: (live) => ({
    title: has(live.title) ? live.title : 'Top supporters',
    top: [
      { name: 'PixelPanda', total: 2500 },
      { name: 'nightowl_88', total: 1200 },
      { name: 'Moonbeam', total: 800 },
      { name: 'captain_cozy', total: 300 },
      { name: 'StreamerFriend', total: 100 },
    ],
  }),
  settings: [
    {
      key: 'metric',
      control: 'select',
      group: 'list',
      options: [...TOP_METRICS],
      get(v) {
        if (!partDoc(v, TOP_SUPPORTERS_COMPOSITE, 'flow')) return undefined;
        return readSource(
          graphNode(v, TOP_SUPPORTERS_COMPOSITE, 'flow', 'src')
        );
      },
      set(v, value) {
        const p = partDoc(v, TOP_SUPPORTERS_COMPOSITE, 'flow');
        const src = value as TopMetric;
        const spec = EVENT_SOURCE_SPECS[src];
        if (!p || !spec) return [];
        if (
          readSource(graphNode(v, TOP_SUPPORTERS_COMPOSITE, 'flow', 'src')) ===
          src
        )
          return [];
        return swapNodeWrites(p.id, p.doc, 'src', spec, topEdges(src));
      },
    },
    accountSetting(
      () => TOP_SUPPORTERS_COMPOSITE,
      'flow',
      ['src', 'online'],
      'list'
    ),
    {
      key: 'title',
      control: 'text',
      group: 'list',
      links: [{ part: 'flow', path: cfgPath('sd', 'title') }],
    },
    {
      key: 'maxEntries',
      control: 'number',
      group: 'list',
      min: 1,
      step: 1,
      links: [{ part: 'flow', path: cfgPath('tl', 'topCount') }],
    },
    edgeSetting(
      () => TOP_SUPPORTERS_COMPOSITE,
      'flow',
      'period',
      'list',
      RECENT_RESET_EDGES,
      ['stream', 'always']
    ),
    templateSetting(TOP_LOOKS),
    ...widgetLook(true),
  ],
};

// ── Latest event / top supporter: one viewer each ──

/**
 * A select that swaps the widget's one source node (`src`, wired into the
 * tally by `edgesOf`). The title follows the source while it is still the
 * previous source's default ("Latest follower" → "Latest cheer"); a title of
 * your own stays.
 */
function singleSourceSetting<S extends EventSource>(
  getDef: () => CompositeTypeDef,
  key: string,
  options: readonly S[],
  titles: Record<S, string>,
  edgesOf: (src: S) => GraphEdgeDescriptor[]
): CompositeSetting {
  return {
    key,
    control: 'select',
    group: 'list',
    options: [...options],
    get(v) {
      if (!partDoc(v, getDef(), 'flow')) return undefined;
      const src = readSource(graphNode(v, getDef(), 'flow', 'src'));
      return src && (options as readonly string[]).includes(src)
        ? src
        : undefined;
    },
    set(v, value) {
      const def = getDef();
      const p = partDoc(v, def, 'flow');
      const src = value as S;
      if (!p || !options.includes(src)) return [];
      const prev = readSource(graphNode(v, def, 'flow', 'src')) as
        | S
        | undefined;
      if (prev === src) return [];
      const out = swapNodeWrites(
        p.id,
        p.doc,
        'src',
        EVENT_SOURCE_SPECS[src],
        edgesOf(src)
      );
      const title = (
        graphNode(v, def, 'flow', 'sd')?.defaultConfig as Doc | undefined
      )?.title;
      if (prev && title === titles[prev])
        out.push({
          rtype: 'logic',
          id: p.id,
          path: cfgPath('sd', 'title'),
          value: titles[src],
        });
      return out;
    },
  };
}

/** Kinds the latest-event widget can show. */
export const LATEST_SOURCES = RECENT_SOURCES;
export type LatestSource = RecentSource;
/** Each kind's default title, which follows the kind until edited. */
export const LATEST_TITLES: Record<LatestSource, string> = {
  follow: 'Latest follower',
  sub: 'Latest subscriber',
  gift: 'Latest gifter',
  bits: 'Latest cheer',
  tip: 'Latest tip',
  raid: 'Latest raid',
};
export const latestEdges = (src: EventSource) => topEdges(src);

export const LATEST_EVENT_COMPOSITE: CompositeTypeDef = {
  type: 'latest_event',
  rootRtype: 'compose_layer',
  parts: { panel: 'compose_layer', flow: 'logic' },
  // A new event.
  states: {
    changed: (now, before) => fieldChanged(now, before, (f) => f.last),
  },
  demo: (live) => ({
    title: has(live.title) ? live.title : LATEST_TITLES.follow,
    last: { at: 1, name: 'captain_cozy', label: '', amount: 1 },
  }),
  settings: [
    singleSourceSetting(
      () => LATEST_EVENT_COMPOSITE,
      'event',
      LATEST_SOURCES,
      LATEST_TITLES,
      latestEdges
    ),
    accountSetting(
      () => LATEST_EVENT_COMPOSITE,
      'flow',
      ['src', 'online'],
      'list'
    ),
    {
      key: 'title',
      control: 'text',
      group: 'list',
      links: [{ part: 'flow', path: cfgPath('sd', 'title') }],
    },
    edgeSetting(
      () => LATEST_EVENT_COMPOSITE,
      'flow',
      'period',
      'list',
      RECENT_RESET_EDGES,
      ['stream', 'always']
    ),
    templateSetting(LATEST_LOOKS),
    ...widgetLook(true),
    ...singleLook(),
  ],
};

/** Each metric's default title, which follows the metric until edited. */
export const TOP_ONE_TITLES: Record<TopMetric, string> = {
  bits: 'Top cheerer',
  tip: 'Top tipper',
  gift: 'Top gifter',
  sub: 'Top subscriber',
  raid: 'Top raider',
};

export const TOP_SUPPORTER_COMPOSITE: CompositeTypeDef = {
  type: 'top_supporter',
  rootRtype: 'compose_layer',
  parts: { panel: 'compose_layer', flow: 'logic' },
  // Someone new on top.
  states: {
    changed: (now, before) =>
      fieldChanged(
        now,
        before,
        (f) => (first(f.top) as { name?: unknown })?.name
      ),
  },
  demo: (live) => ({
    title: has(live.title) ? live.title : TOP_ONE_TITLES.bits,
    top: [{ name: 'PixelPanda', total: 2500 }],
  }),
  settings: [
    singleSourceSetting(
      () => TOP_SUPPORTER_COMPOSITE,
      'metric',
      TOP_METRICS,
      TOP_ONE_TITLES,
      topEdges
    ),
    accountSetting(
      () => TOP_SUPPORTER_COMPOSITE,
      'flow',
      ['src', 'online'],
      'list'
    ),
    {
      key: 'title',
      control: 'text',
      group: 'list',
      links: [{ part: 'flow', path: cfgPath('sd', 'title') }],
    },
    edgeSetting(
      () => TOP_SUPPORTER_COMPOSITE,
      'flow',
      'period',
      'list',
      RECENT_RESET_EDGES,
      ['stream', 'always']
    ),
    templateSetting(TOP_ONE_LOOKS),
    ...widgetLook(true),
    ...singleLook(),
  ],
};

// ── Ad break ──

export const AD_BREAK_COMPOSITE: CompositeTypeDef = {
  type: 'ad_break',
  rootRtype: 'compose_layer',
  parts: { panel: 'compose_layer', flow: 'logic' },
  demo: (live) => ({
    message: has(live.message) ? live.message : 'Ad break — back in',
    timer: demoTimer(),
  }),
  settings: [
    accountSetting(() => AD_BREAK_COMPOSITE, 'flow', ['ad', 'end'], 'ad'),
    {
      key: 'message',
      control: 'text',
      group: 'ad',
      links: [{ part: 'flow', path: cfgPath('sd', 'message') }],
    },
    templateSetting(AD_LOOKS),
    ...widgetLook(true),
  ],
};

export const COMPOSITE_TYPES: Record<string, CompositeTypeDef> = {
  [ALERT_COMPOSITE.type]: ALERT_COMPOSITE,
  [CHAT_OVERLAY_COMPOSITE.type]: CHAT_OVERLAY_COMPOSITE,
  [CHAT_OVERLAY_3D_COMPOSITE.type]: CHAT_OVERLAY_3D_COMPOSITE,
  [SCROLLING_CHAT_COMPOSITE.type]: SCROLLING_CHAT_COMPOSITE,
  [GOAL_COMPOSITE.type]: GOAL_COMPOSITE,
  [COUNTDOWN_COMPOSITE.type]: COUNTDOWN_COMPOSITE,
  [SUBATHON_COMPOSITE.type]: SUBATHON_COMPOSITE,
  [RECENT_EVENTS_COMPOSITE.type]: RECENT_EVENTS_COMPOSITE,
  [TOP_SUPPORTERS_COMPOSITE.type]: TOP_SUPPORTERS_COMPOSITE,
  [LATEST_EVENT_COMPOSITE.type]: LATEST_EVENT_COMPOSITE,
  [TOP_SUPPORTER_COMPOSITE.type]: TOP_SUPPORTER_COMPOSITE,
  [AD_BREAK_COMPOSITE.type]: AD_BREAK_COMPOSITE,
};

const PLUGIN_ID_RE = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;

type TypeListener = (change: 'add' | 'remove', def: CompositeTypeDef) => void;
const typeListeners: TypeListener[] = [];

/** Be told when a plugin adds or removes a composite type (looks.ts keeps
 *  the widget looks in step; it cannot be imported from here). */
export function onCompositeTypeChange(fn: TypeListener): void {
  typeListeners.push(fn);
}

/** Add a plugin's composite type (its id must start with `<pluginId>_`). The
 *  placeable payload is registered separately on the backend. */
export function registerCompositeType(
  pluginId: string,
  def: CompositeTypeDef
): void {
  if (!PLUGIN_ID_RE.test(pluginId))
    throw new Error(`invalid plugin id "${pluginId}"`);
  if (!def.type.startsWith(`${pluginId}_`))
    throw new Error(
      `composite type "${def.type}" of plugin "${pluginId}" must start with "${pluginId}_"`
    );
  if (COMPOSITE_TYPES[def.type])
    throw new Error(`composite type "${def.type}" already exists`);
  COMPOSITE_TYPES[def.type] = {
    ...def,
    settings: qualifySettings(pluginId, def.settings),
    plugin: pluginId,
  };
  for (const fn of typeListeners) fn('add', COMPOSITE_TYPES[def.type]);
}

// ── Picture sources (colour sets, user decision 2026-12-22) ────────────────
//
// A picture a plugin offers project-wide — the cover of the song playing —
// worked out from the project's feed fields like a widget type's `picture`,
// but without a placed element. A dynamic colour set can follow one.

export interface PictureSourceDef {
  /** `<pluginId>_<name>`, kept in colour sets (and theme files). */
  id: string;
  /** Its name in the plugin's locale files (namespace `plugin-<id>`). */
  name: string;
  /** The picture's address (its server has to allow cross-origin reads),
   *  or null while there is none. */
  picture: (fields: FeedFields) => string | null | undefined;
  /** Set on registration. */
  plugin?: string;
}

/** Registered picture sources by id. */
export const PICTURE_SOURCES: Record<string, PictureSourceDef> = {};

const pictureSourceListeners = new Set<() => void>();
let pictureSourcesVersion = 0;
const pictureSourcesChanged = () => {
  pictureSourcesVersion++;
  for (const fn of pictureSourceListeners) fn();
};
/** Be told when picture sources come or go (returns an unsubscribe). */
export function onPictureSourcesChange(fn: () => void): () => void {
  pictureSourceListeners.add(fn);
  return () => pictureSourceListeners.delete(fn);
}
/** Changes whenever picture sources come or go. */
export const pictureSourcesSnapshot = (): number => pictureSourcesVersion;

/** Add a plugin's picture source (its id must start with `<pluginId>_`). */
export function registerPictureSource(
  pluginId: string,
  def: PictureSourceDef
): void {
  if (!PLUGIN_ID_RE.test(pluginId))
    throw new Error(`invalid plugin id "${pluginId}"`);
  if (!def.id.startsWith(`${pluginId}_`))
    throw new Error(
      `picture source "${def.id}" of plugin "${pluginId}" must start with "${pluginId}_"`
    );
  if (PICTURE_SOURCES[def.id])
    throw new Error(`picture source "${def.id}" already exists`);
  PICTURE_SOURCES[def.id] = { ...def, plugin: pluginId };
  pictureSourcesChanged();
}

/** Remove a plugin's composite types. Placed instances then behave as plain
 *  parents (like a type from a newer build). */
export function unregisterCompositeContributions(pluginId: string): void {
  for (const [type, def] of Object.entries(COMPOSITE_TYPES))
    if (def.plugin === pluginId) {
      delete COMPOSITE_TYPES[type];
      for (const fn of typeListeners) fn('remove', def);
    }
  for (let i = COMPOSITE_EXTENSIONS.length - 1; i >= 0; i--)
    if (COMPOSITE_EXTENSIONS[i].plugin === pluginId)
      COMPOSITE_EXTENSIONS.splice(i, 1);
  let gone = false;
  for (const [id, def] of Object.entries(PICTURE_SOURCES))
    if (def.plugin === pluginId) {
      delete PICTURE_SOURCES[id];
      gone = true;
    }
  if (gone) pictureSourcesChanged();
}

/** The type definition behind a marker, or undefined for an unknown type (a
 *  newer save opened by an older build): the root then behaves as a plain
 *  parent. */
export const compositeTypeOf = (
  marker: CompositeMarker | null
): CompositeTypeDef | undefined =>
  marker ? COMPOSITE_TYPES[marker.type] : undefined;

/** The write that dissolves a composite: drop the marker. Its parts become
 *  ordinary children, unprotected. */
export function dissolveWrite(
  rtype: CompositeRootRtype,
  rootId: string
): {
  rtype: CompositeRootRtype;
  id: string;
  path: string;
  value: null;
} {
  return { rtype, id: rootId, path: MARKER_PATH[rtype], value: null };
}

// ── Composite extensions ─────────────────────────────────────────────────────
//
// A plugin can add a section to an existing composite type (e.g. text-to-
// speech on the built-in alert): an on/off switch plus settings, whose writes
// add / remove the extension's graph nodes (ids `x_<extension id>`) and link
// into their config. Nothing is stored besides the parts themselves, like
// every other setting. When the plugin is missing, its nodes are inert
// placeholders (the engine skips unknown kinds and their edges) and the
// composite keeps working without them.

export interface CompositeExtensionDef {
  /** `<pluginId>_<name>`; its graph nodes are `x_<id>` (or start with it). */
  id: string;
  /** The composite type it extends (e.g. `alert`). */
  type: string;
  /** Section heading: `group.<group>` in the plugin's namespace. */
  group: string;
  /** Whether it is on in this instance; undefined when it cannot be added. */
  enabled: (v: CompositeView) => boolean | undefined;
  /** Writes that turn it on (the view already has the type's
   *  `prepareExtensions` applied). */
  enable: (v: CompositeView) => FieldWrite[];
  /** Writes that turn it off (remove its nodes and edges). */
  disable: (v: CompositeView) => FieldWrite[];
  /** Shown while it is on; labels `setting.<key>` / `option.<key>.<o>` in the
   *  plugin's namespace. */
  settings: CompositeSetting[];
  /** Set on registration. */
  plugin?: string;
}

/** A plugin's `records` settings: their entry fields' and labels' i18n keys
 *  in the plugin's namespace. */
function qualifySettings<S extends CompositeSetting>(
  pluginId: string,
  settings: readonly S[]
): S[] {
  return settings.map((s) =>
    s.control === 'records'
      ? {
          ...s,
          ...(s.fields ? { fields: qualifyForm(pluginId, s.fields) } : {}),
          ...(s.itemLabel
            ? { itemLabel: pluginKey(pluginId, s.itemLabel) }
            : {}),
          ...(s.addLabel ? { addLabel: pluginKey(pluginId, s.addLabel) } : {}),
        }
      : s
  );
}

/** Registered extensions, in registration order. */
export const COMPOSITE_EXTENSIONS: CompositeExtensionDef[] = [];

/** Add a plugin's extension (id `<pluginId>_…`, unique). */
export function registerCompositeExtension(
  pluginId: string,
  def: CompositeExtensionDef
): void {
  if (!PLUGIN_ID_RE.test(pluginId))
    throw new Error(`invalid plugin id "${pluginId}"`);
  if (!def.id.startsWith(`${pluginId}_`))
    throw new Error(
      `composite extension "${def.id}" of plugin "${pluginId}" must start with "${pluginId}_"`
    );
  if (COMPOSITE_EXTENSIONS.some((e) => e.id === def.id))
    throw new Error(`composite extension "${def.id}" already exists`);
  COMPOSITE_EXTENSIONS.push({
    ...def,
    settings: qualifySettings(pluginId, def.settings),
    plugin: pluginId,
  });
}

/** The extensions of a composite type. */
export const extensionsOf = (type: string): CompositeExtensionDef[] =>
  COMPOSITE_EXTENSIONS.filter((e) => e.type === type);

/** Whether a type can take extensions at all. */
export const extensible = (def: CompositeTypeDef): boolean =>
  typeof def.prepareExtensions === 'function';

/** Set a dotted path in a plain object copy (`null` deletes, like the mesh). */
function setPath(doc: Doc, path: string, value: unknown): Doc {
  const keys = path === '' ? [] : path.split('.');
  if (keys.length === 0) return (value ?? {}) as Doc;
  const root: Doc = { ...doc };
  let cur: Doc = root;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i];
    const next = cur[k];
    cur[k] =
      next && typeof next === 'object' && !Array.isArray(next)
        ? { ...(next as Doc) }
        : {};
    cur = cur[k] as Doc;
  }
  const last = keys[keys.length - 1];
  if (value === null) delete cur[last];
  else cur[last] = value;
  return root;
}

/** `v` with `writes` applied on top — to compute writes that follow others. */
export function viewWithWrites(
  v: CompositeView,
  writes: FieldWrite[]
): CompositeView {
  if (writes.length === 0) return v;
  const patched = new Map<string, Doc>();
  for (const w of writes) {
    const key = `${w.rtype}\n${w.id}`;
    const base = patched.get(key) ?? v.get(w.rtype, w.id);
    if (!base) continue;
    patched.set(key, setPath(base, w.path, w.value));
  }
  return {
    ...v,
    get: (rtype, id) => patched.get(`${rtype}\n${id}`) ?? v.get(rtype, id),
  };
}

/** The writes that turn an extension on (preparing the instance first) or off. */
export function extensionToggleWrites(
  v: CompositeView,
  def: CompositeTypeDef,
  ext: CompositeExtensionDef,
  on: boolean
): FieldWrite[] {
  if (!on) return ext.disable(v);
  const prep = def.prepareExtensions?.(v) ?? [];
  return [...prep, ...ext.enable(viewWithWrites(v, prep))];
}

/** The node id of an extension's (first) graph node. */
export const extensionNodeId = (extensionId: string): string =>
  `${EXTENSION_NODE_PREFIX}${extensionId}`;

/** Helpers plugins use to write extensions (handed to them through the SDK,
 *  since plugins must not bundle `@vspark/shared`). */
export const COMPOSITE_EXTENSION_SDK = Object.freeze({
  /** The graph part `role` (a `logic` document) of the instance. */
  graphPart(
    v: CompositeView,
    role: string
  ): { id: string; doc: Doc } | undefined {
    const def = compositeTypeOf(v.marker);
    const p = def ? partDoc(v, def, role) : undefined;
    return p && p.rtype === 'logic' ? { id: p.id, doc: p.doc } : undefined;
  },
  /** A node of that graph. */
  graphNode(
    v: CompositeView,
    role: string,
    nodeId: string
  ): GraphNodeDescriptor | undefined {
    const p = COMPOSITE_EXTENSION_SDK.graphPart(v, role);
    return p ? graphOf(p.doc).nodes.find((n) => n.id === nodeId) : undefined;
  },
  /** Writes that put node `nodeId` (kind + config) with exactly `edges`
   *  touching it into the graph — or remove it with its edges (`node` null). */
  nodeWrites(
    v: CompositeView,
    role: string,
    nodeId: string,
    node: { kind: string; defaultConfig: Doc } | null,
    edges: GraphEdgeDescriptor[]
  ): FieldWrite[] {
    const p = COMPOSITE_EXTENSION_SDK.graphPart(v, role);
    return p ? swapNodeWrites(p.id, p.doc, nodeId, node, edges) : [];
  },
  /** A graph edge. */
  edge: (
    fromNodeId: string,
    fromPort: string,
    toNodeId: string,
    toPort: string,
    kind: 'event' | 'value' = 'value'
  ): GraphEdgeDescriptor =>
    gEdgeOf(fromNodeId, fromPort, toNodeId, toPort, kind),
  /** The path of a node's config key, for setting links. */
  nodeConfigPath: (nodeId: string, key: string): string =>
    `descriptor.nodes.${nodeId}.defaultConfig.${key}`,
  extensionNodeId,
  EXTENSION_NODE_PREFIX,
});
