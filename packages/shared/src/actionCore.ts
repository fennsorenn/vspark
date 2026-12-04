/**
 * Action building blocks shared by the action model and its kinds: types, the
 * template builder ({@link Tpl}), settings nodes, response sinks, chat
 * matchers, cooldown / counter / rank helpers and plugin id checks.
 * Re-exported by `actions.ts` (`@vspark/shared/actions`).
 */
import type { GraphEdgeDescriptor, GraphNodeDescriptor } from './signal.js';

export type { GraphEdgeDescriptor, GraphNodeDescriptor };

/** The shared settings node kind (formerly `behavior_config`). */
export const SETTINGS_NODE_KIND = 'settings';

export type ActionSettings = Record<string, unknown>;

/** `value`: read live through a settings node. `shape`: rebuilds the graph. */
export type SettingClass = 'value' | 'shape';

/** One settings field. `path` is dotted; a `*` segment matches every key of a
 *  keyed map (e.g. `responses.*.type`). */
export interface ActionSettingField {
  path: string;
  class: SettingClass;
}

/** A piece of a row preview. Shared code knows no language and no names, so it
 *  hands the editor i18n keys (`msg`, in the `actions` namespace) and entity
 *  references (`ref`) to resolve, next to literal text. */
export type PreviewToken =
  | { t: 'text'; text: string }
  | { t: 'msg'; key: string; params?: Record<string, string | number> }
  | { t: 'ref'; ref: ResponseRefKind; id: string };

export interface ActionPreview {
  /** The most important setting (a Hotkey's key combo). */
  headline: PreviewToken[];
  /** One line per secondary item (a Hotkey's response per position). */
  lines: PreviewToken[][];
}

/** A graph template's output: the nodes and edges, without the graph's own
 *  id / label (those belong to the stored row). */
export interface TemplateGraph {
  nodes: GraphNodeDescriptor[];
  edges: GraphEdgeDescriptor[];
}

/** How a declarative form field is edited (plugin Action kinds and response
 *  types; the editor renders them with its generic form). */
export type FormControl =
  | 'text'
  | 'textarea'
  | 'number'
  | 'slider'
  | 'select'
  | 'toggle'
  | 'color'
  | 'duration'
  | 'account'
  | 'rank'
  | 'cooldown'
  | 'list';

/** One declarative form field. Labels / hints are i18n keys; a registered
 *  plugin's keys are qualified with its namespace (`plugin-<id>:<key>`). */
export interface FormField {
  /** Dotted settings path (relative to the response slot for responses). */
  path: string;
  control: FormControl;
  label: string;
  hint?: string;
  /** `select` options; labels `<label>.options.<option>` are not required —
   *  the option value is shown when no translation exists. */
  options?: readonly string[];
  min?: number;
  max?: number;
  step?: number;
  /** `account`: which accounts to list (`overlive` or `<pluginId>:<provider>`). */
  provider?: string;
  /** Placeholders a template field accepts (shown as a hint). */
  placeholders?: readonly string[];
  /** Shown only when this holds; receives a reader of the other settings. */
  when?: (read: (path: string) => unknown) => boolean;
}

export interface ActionKindDef {
  kind: string;
  /** English label; the editor shows `actions:kinds.<kind>.label`. */
  label: string;
  /** A glyph for the panel's group header. */
  icon: string;
  /** Shape fields, plus value fields for documentation. A path matched by no
   *  shape field is a value. */
  fields: readonly ActionSettingField[];
  /** Fresh default settings. */
  defaults(): ActionSettings;
  /** Coerce stored/incoming settings into a well-formed object (defaults
   *  filled in, enums and ranges enforced). Idempotent. */
  normalize(raw: unknown): ActionSettings;
  /** The shape projection of normalized settings, when it depends on the
   *  settings themselves (the composed trigger → steps kind); otherwise the
   *  `shape` fields are picked. */
  shape?(normalized: ActionSettings): ActionSettings;
  /** The template. Receives ONLY the shape projection of the settings. */
  build(shape: ActionSettings): TemplateGraph;
  /** What the panel row shows. */
  preview(settings: ActionSettings): ActionPreview;
  /** Declarative form (plugin kinds). Built-in kinds have hand-written forms. */
  form?: readonly FormField[];
  /** Set on registration: the plugin that contributed this kind. */
  plugin?: string;
}

// ── helpers ──────────────────────────────────────────────────────────────────

export const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** A settings node reading one dotted field of the owner's settings. */
export function settingsNode(
  id: string,
  field: string,
  x: number,
  y: number
): GraphNodeDescriptor {
  return {
    id,
    kind: SETTINGS_NODE_KIND,
    position: { x, y },
    defaultConfig: { field },
  };
}

export function valueEdge(
  fromNodeId: string,
  toNodeId: string,
  toPort: string
): GraphEdgeDescriptor {
  return { fromNodeId, fromPort: 'value', toNodeId, toPort };
}

// ── responses ───────────────────────────────────────────────────────────────

/** Entity kinds a response field can reference (resolved to names by the UI). */
export type ResponseRefKind =
  | 'clip'
  | 'sceneNode'
  | 'composeLayer'
  | 'sceneEntity'
  | 'asset';

export interface ResponseTypeDef {
  /** The sink node kind. */
  nodeKind: string;
  /** Event-input port the trigger wires into. */
  entryPort: string;
  /** Value fields. Each is a value-input PORT of the sink with the same name,
   *  fed from `responses.<i>.<field>` by a settings node. */
  fields: readonly string[];
  /** Declarative editor fields (plugin response types; built-ins are
   *  described in the frontend's `actions/responseFields.ts`). */
  form?: readonly FormField[];
  /** i18n key of the label (plugin response types; built-ins use
   *  `actions:responses.<id>`). */
  label?: string;
  /** Set on registration: the plugin that contributed this type. */
  plugin?: string;
}

/** The response set, by id. The editor's field controls for each built-in type
 *  are in the frontend's `actions/responseFields.ts` (same ids and fields).
 *  Plugins add types with {@link registerResponseType}; read the ids through
 *  {@link responseTypeIds} so registrations are seen. */
export const RESPONSE_TYPES: Readonly<Record<string, ResponseTypeDef>> = {
  play_clip: { nodeKind: 'start_clip', entryPort: 'fire', fields: ['clipId'] },
  spawn_clip: { nodeKind: 'spawn_clip', entryPort: 'fire', fields: ['clipId'] },
  // A sound from the collection, played without an entity in the scene.
  play_sound: {
    nodeKind: 'play_sound',
    entryPort: 'fire',
    fields: ['assetId', 'volume'],
  },
  // A collection video on an existing video node or layer, temporarily: the
  // media command carries the asset (Media Control's action defaults to play).
  play_video: {
    nodeKind: 'media_control',
    entryPort: 'fire',
    fields: ['target', 'assetId'],
  },
  set_expression: {
    nodeKind: 'set_expression',
    entryPort: 'fire',
    fields: ['nodeId', 'expression', 'weight'],
  },
  set_property: {
    nodeKind: 'set_scene_node_param',
    entryPort: 'fire',
    fields: ['targetId', 'paramPath', 'value'],
  },
  set_layer_property: {
    nodeKind: 'set_compose_layer_param',
    entryPort: 'fire',
    fields: ['targetId', 'paramPath', 'value'],
  },
  control_media: {
    nodeKind: 'media_control',
    entryPort: 'fire',
    fields: ['target', 'action'],
  },
};

/** Built-in response type ids (a snapshot taken at load: plugin types are not
 *  in it — use {@link responseTypeIds}). */
export const RESPONSE_TYPE_IDS = Object.keys(RESPONSE_TYPES);

/** Every response type id, plugin types included, in registration order. */
export function responseTypeIds(): string[] {
  return Object.keys(RESPONSE_TYPES);
}

/**
 * Add one response sink (by the slot's `type`) fired from `from`, its value
 * fields fed by settings nodes reading `<fieldPrefix><field>`. Nothing is
 * added when the slot has no known type. Returns whether a sink was added.
 */
export function addResponse(
  nodes: GraphNodeDescriptor[],
  edges: GraphEdgeDescriptor[],
  o: {
    slot: unknown;
    sinkId: string;
    cfgPrefix: string;
    fieldPrefix: string;
    from: { nodeId: string; port: string };
    x: number;
    y: number;
  }
): boolean {
  const type =
    isObj(o.slot) && typeof o.slot.type === 'string' ? o.slot.type : '';
  const def = RESPONSE_TYPES[type];
  if (!def) return false;
  nodes.push({ id: o.sinkId, kind: def.nodeKind, position: { x: o.x, y: o.y } });
  edges.push({
    fromNodeId: o.from.nodeId,
    fromPort: o.from.port,
    toNodeId: o.sinkId,
    toPort: def.entryPort,
  });
  def.fields.forEach((f, j) => {
    const id = `${o.cfgPrefix}${f}`;
    nodes.push(settingsNode(id, `${o.fieldPrefix}${f}`, o.x - 280, o.y + j * 70));
    edges.push(valueEdge(id, o.sinkId, f));
  });
  return true;
}

/** A response slot with a known `type` kept, an unknown one dropped. */
export function normalizeResponse(v: unknown): Record<string, unknown> {
  if (!isObj(v)) return {};
  const r = { ...v };
  if (typeof r.type !== 'string' || !RESPONSE_TYPES[r.type]) delete r.type;
  return r;
}

/** Preview tokens for one configured response. */
export function responsePreview(resp: Record<string, unknown>): PreviewToken[] {
  const type = typeof resp.type === 'string' ? resp.type : '';
  const def = RESPONSE_TYPES[type];
  if (!def) return [{ t: 'msg', key: 'preview.noResponse' }];
  const out: PreviewToken[] = [
    { t: 'msg', key: def.label ?? `responses.${type}` },
  ];
  const str = (k: string) =>
    resp[k] === undefined || resp[k] === null ? '' : String(resp[k]);
  const ref = (kind: ResponseRefKind, k: string) => {
    if (str(k)) out.push({ t: 'ref', ref: kind, id: str(k) });
  };
  switch (type) {
    case 'play_clip':
    case 'spawn_clip':
      ref('clip', 'clipId');
      break;
    case 'set_expression':
      ref('sceneNode', 'nodeId');
      if (str('expression')) out.push({ t: 'text', text: str('expression') });
      break;
    case 'set_property':
    case 'set_layer_property':
      ref(type === 'set_property' ? 'sceneNode' : 'composeLayer', 'targetId');
      if (str('paramPath'))
        out.push({ t: 'text', text: `${str('paramPath')} = ${str('value')}` });
      break;
    case 'play_sound':
      ref('asset', 'assetId');
      break;
    case 'play_video':
      ref('asset', 'assetId');
      ref('sceneEntity', 'target');
      break;
    case 'control_media':
      ref('sceneEntity', 'target');
      if (str('action'))
        out.push({ t: 'msg', key: `mediaAction.${str('action')}` });
      break;
  }
  return out;
}

// ── Hotkey ───────────────────────────────────────────────────────────────────

export interface HotkeyComboSettings {
  key: string;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
}

export type HotkeyMode = 'single' | 'toggle' | 'cycle';
export const HOTKEY_MODES: readonly HotkeyMode[] = ['single', 'toggle', 'cycle'];
export const MIN_CYCLE_POSITIONS = 2;
export const MAX_CYCLE_POSITIONS = 8;

/** Keyword combo modes. `threshold`: the response runs as soon as the count
 *  reaches the threshold. `timeout`: it runs when the combo ends (no hit for
 *  the window), if the count reached the threshold. */
export type ComboMode = 'threshold' | 'timeout';
export const COMBO_MODES: readonly ComboMode[] = ['threshold', 'timeout'];

/** Human-readable shortcut, e.g. "Ctrl + Shift + F8" (same format as the
 *  shortcut recorder). Empty string for no key. */
export function formatHotkeyCombo(c: Partial<HotkeyComboSettings>): string {
  const key = typeof c.key === 'string' ? c.key.trim() : '';
  if (!key) return '';
  const parts: string[] = [];
  if (c.ctrl) parts.push('Ctrl');
  if (c.alt) parts.push('Alt');
  if (c.shift) parts.push('Shift');
  if (c.meta) parts.push('Meta');
  parts.push(
    key
      .split(' ')
      .map((w) => (w.length <= 1 ? w : w[0] + w.slice(1).toLowerCase()))
      .join(' ')
  );
  return parts.join(' + ');
}

/** How many response positions a hotkey mode uses. */
export function hotkeyPositionCount(settings: ActionSettings): number {
  const mode = settings.mode as HotkeyMode;
  if (mode === 'toggle') return 2;
  if (mode === 'cycle') return clampPositions(settings.positions);
  return 1;
}

export function clampPositions(v: unknown): number {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return 3;
  return Math.min(MAX_CYCLE_POSITIONS, Math.max(MIN_CYCLE_POSITIONS, n));
}

export const COMBO_KEYS = ['key', 'ctrl', 'shift', 'alt', 'meta'] as const;

// ── chat / redemption building blocks ───────────────────────────────────────
//
// The chat and redemption kinds share their settings shapes (account, minimum
// rank, cooldown, counter, reply) and the template pieces that read them. Every
// optional part (args pattern, counter, reply, trigger, marking a redemption
// complete) sits in a FIXED structure, switched by a value setting through an
// `if_else` (or by being empty — an empty reply sends nothing, an empty trigger
// name sends no trigger), so typing never rebuilds the graph. Only a response
// TYPE is a shape setting.
//
// Some values the graph needs are functions of what the form edits — a regex
// built from a command and its aliases, a counter's scope that depends on
// whether it is named. `normalize` computes them into `settings.derived`, where
// `settings` nodes read them like any other value. They are recomputed on
// every normalized write (the backend normalizes every action write), never
// edited by the form.

/** Chat ranks, lowest first (the `chat_rank` node's ranks). */
export const CHAT_RANKS = ['everyone', 'sub', 'mod', 'broadcaster'] as const;
export type ChatRank = (typeof CHAT_RANKS)[number];

export const strOf = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
export const boolOf = (v: unknown, d: boolean): boolean =>
  typeof v === 'boolean' ? v : d;
export function numOf(v: unknown, d: number, min = -Infinity, max = Infinity): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return d;
  return Math.min(max, Math.max(min, n));
}

/** Escape text for literal use inside a regular expression (also valid
 *  with the `u` flag: only syntax characters are escaped). */
export function escapeRegExp(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
}

/** A command and its aliases as bare names: prefix `!` stripped, empty and
 *  duplicate (case-insensitive) names dropped. Aliases are separated by
 *  spaces or commas — a command name cannot contain a space. */
export function commandNames(command: unknown, aliases: unknown): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const all = [strOf(command), ...strOf(aliases).split(/[\s,]+/)];
  for (const raw of all) {
    const name = raw.trim().replace(/^!+/, '').trim();
    if (!name || /\s/.test(name) || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out;
}

/** Keywords / emote names from a comma- or newline-separated list. A keyword
 *  may be a phrase (spaces are kept). */
export function keywordList(keywords: unknown): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of strOf(keywords).split(/[,\n]/)) {
    const k = raw.trim().replace(/\s+/g, ' ');
    if (!k || seen.has(k.toLowerCase())) continue;
    seen.add(k.toLowerCase());
    out.push(k);
  }
  return out;
}

/** Regex (flags `i`) matching exactly one of the command names, or '' (which
 *  the regex node treats as "never matches") when there are none. */
export function commandPattern(names: string[]): string {
  return names.length
    ? `^(?:${names.map(escapeRegExp).join('|')})$`
    : '';
}

/** Regex (flags `iu`) finding any keyword as a whole word: not preceded or
 *  followed by a letter, digit or underscore, so emotes such as `:)` work
 *  too. '' when there are none. */
export function keywordPattern(words: string[]): string {
  if (!words.length) return '';
  const alts = words
    .map((w) => w.split(' ').map(escapeRegExp).join('\\s+'))
    .join('|');
  return `(?<![\\p{L}\\p{N}_])(?:${alts})(?![\\p{L}\\p{N}_])`;
}

/** The regex flags the keyword templates use with {@link keywordPattern}. */
export const KEYWORD_FLAGS = 'iu';

/** A user's pattern anchored to the whole text ('' stays ''). */
export function fullTextPattern(pattern: unknown): string {
  const p = strOf(pattern);
  return p ? `^(?:${p})$` : '';
}

export interface CooldownSettings {
  seconds: number;
  group: string;
}
export function normalizeCooldown(v: unknown, seconds: number): CooldownSettings {
  const c = isObj(v) ? v : {};
  return {
    seconds: numOf(c.seconds, seconds, 0),
    group: strOf(c.group).trim(),
  };
}

export interface CounterSettings {
  enabled: boolean;
  /** Empty: the action's own counter (scope = its graph id, name `count`).
   *  Named: a shared variable (scope ''), readable by any graph. */
  name: string;
  step: number;
  persistent: boolean;
}
export function normalizeCounter(v: unknown): CounterSettings {
  const c = isObj(v) ? v : {};
  return {
    enabled: boolOf(c.enabled, false),
    name: strOf(c.name).trim(),
    step: numOf(c.step, 1),
    persistent: boolOf(c.persistent, true),
  };
}
/** The counter's variable name and scope template (see the builder). */
export function counterDerived(c: CounterSettings) {
  return {
    counterName: c.name || 'count',
    // Rendered by a `text_format` whose `id` field is the graph's id
    // (`logic_id`): an unnamed counter is graph-local, a named one shared.
    counterScope: c.name ? '' : '${id}',
  };
}

export const rankOf = (v: unknown): ChatRank =>
  CHAT_RANKS.includes(v as ChatRank) ? (v as ChatRank) : 'everyone';

/** Builder for the chat / redemption templates: one settings node per field,
 *  shared by every port that reads it (ids `cfg_<field with _ for .>`). */
/** Template builder the built-in kinds use; exported for plugin kinds (the
 *  plugin SDK exposes it as `sdk.actions.Tpl`). */
export class Tpl {
  readonly nodes: GraphNodeDescriptor[] = [];
  readonly edges: GraphEdgeDescriptor[] = [];
  private readonly cfg = new Map<string, string>();

  node(
    id: string,
    kind: string,
    x: number,
    y: number,
    defaultConfig?: Record<string, unknown>
  ): string {
    this.nodes.push(
      defaultConfig
        ? { id, kind, position: { x, y }, defaultConfig }
        : { id, kind, position: { x, y } }
    );
    return id;
  }

  wire(fromNodeId: string, fromPort: string, toNodeId: string, toPort: string) {
    this.edges.push({ fromNodeId, fromPort, toNodeId, toPort });
  }

  /** Feed settings field `field` into `to.toPort`. The settings node is
   *  created at (`x`, `y`) on first use. */
  setting(field: string, to: string, toPort: string, x: number, y: number) {
    const [id] = this.value(field, x, y);
    this.edges.push(valueEdge(id, to, toPort));
  }

  /** The settings node reading `field` (created on first use), as an output
   *  to wire later. */
  value(field: string, x: number, y: number): Out {
    let id = this.cfg.get(field);
    if (!id) {
      id = `cfg_${field.replace(/[.*]/g, '_')}`;
      this.cfg.set(field, id);
      this.nodes.push(settingsNode(id, field, x, y));
    }
    return [id, 'value'];
  }

  out(): TemplateGraph {
    return { nodes: this.nodes, edges: this.edges };
  }
}

export type Out = [nodeId: string, port: string];

/** Chat trigger → `chat_rank` gate (isSub / isMod / isBroadcaster of the
 *  trigger, `minRank` setting). */
export function addRankGate(b: Tpl, source: string, entry: Out, x: number): Out {
  b.node('rank', 'chat_rank', x, 420);
  for (const p of ['isSub', 'isMod', 'isBroadcaster']) b.wire(source, p, 'rank', p);
  b.setting('minRank', 'rank', 'minRank', x - 280, 560);
  b.node('rank_gate', 'if_else', x + 280, 200);
  b.wire(entry[0], entry[1], 'rank_gate', 'in');
  b.wire('rank', 'allowed', 'rank_gate', 'condition');
  return ['rank_gate', 'then'];
}

/** `cooldown` fed by every entry (seconds + optional shared group). */
export function addCooldown(b: Tpl, entries: Out[], x: number): Out {
  b.node('cooldown', 'cooldown', x, 200);
  for (const [n, p] of entries) b.wire(n, p, 'cooldown', 'in');
  b.setting('cooldown.seconds', 'cooldown', 'seconds', x - 280, 640);
  b.setting('cooldown.group', 'cooldown', 'group', x - 280, 710);
  return ['cooldown', 'out'];
}

/**
 * Optional counter + chat reply, from `entry`:
 *
 *   entry ─▶ if_else(counter.enabled) ─then▶ increment_variable ─done▶ send
 *                                     └else────────────────────────────▶ send
 *   text_format(reply; fields…, count ← variable, values ← `values`) ─▶ send.template
 *
 * The counter's variable is `derived.counterName` in the scope rendered from
 * `derived.counterScope` (graph-local or shared). An empty reply sends nothing.
 */
export function addCounterReply(
  b: Tpl,
  entry: Out,
  fields: Record<string, Out>,
  values: Out | null,
  x: number
): void {
  b.node('counter_gate', 'if_else', x, 200);
  b.wire(entry[0], entry[1], 'counter_gate', 'in');
  b.setting('counter.enabled', 'counter_gate', 'condition', x - 280, 780);
  b.node('this_logic', 'logic_id', x, 860);
  b.node('counter_scope', 'text_format', x + 280, 860, { fields: ['id'] });
  b.wire('this_logic', 'id', 'counter_scope', 'id');
  b.setting('derived.counterScope', 'counter_scope', 'template', x, 960);
  b.node('counter', 'increment_variable', x + 560, 420);
  b.wire('counter_gate', 'then', 'counter', 'fire');
  b.setting('derived.counterName', 'counter', 'name', x + 280, 560);
  b.wire('counter_scope', 'text', 'counter', 'scope');
  b.setting('counter.step', 'counter', 'by', x + 280, 640);
  b.setting('counter.persistent', 'counter', 'persistent', x + 280, 710);
  b.node('count', 'variable', x + 560, 760);
  b.setting('derived.counterName', 'count', 'name', 0, 0);
  b.wire('counter_scope', 'text', 'count', 'scope');
  b.node('reply', 'text_format', x + 840, 560, {
    fields: [...Object.keys(fields), 'count'],
  });
  b.setting('reply', 'reply', 'template', x + 560, 940);
  for (const [field, [n, p]] of Object.entries(fields)) b.wire(n, p, 'reply', field);
  b.wire('count', 'value', 'reply', 'count');
  if (values) b.wire(values[0], values[1], 'reply', 'values');
  b.node('send', 'overlive_send_chat', x + 1120, 200);
  b.wire('counter', 'done', 'send', 'fire');
  b.wire('counter_gate', 'else', 'send', 'fire');
  b.wire('reply', 'text', 'send', 'template');
  b.setting('account', 'send', 'account', 0, 0);
}

/** Preview tokens for rank / cooldown / counter, where they are set. */
export function chatMeta(s: ActionSettings): PreviewToken[] {
  const out: PreviewToken[] = [];
  const rank = rankOf(s.minRank);
  if (rank !== 'everyone') out.push({ t: 'msg', key: `preview.rank.${rank}` });
  const cd = normalizeCooldown(s.cooldown, 0);
  if (cd.seconds > 0)
    out.push(
      cd.group
        ? { t: 'msg', key: 'preview.cooldownGroup', params: { s: cd.seconds, group: cd.group } }
        : { t: 'msg', key: 'preview.cooldown', params: { s: cd.seconds } }
    );
  out.push(...counterMeta(s));
  return out;
}

export function counterMeta(s: ActionSettings): PreviewToken[] {
  const c = normalizeCounter(s.counter);
  if (!c.enabled) return [];
  return [
    c.name
      ? { t: 'msg', key: 'preview.counter', params: { name: c.name } }
      : { t: 'msg', key: 'preview.counterOwn' },
  ];
}

/** The reply as a quoted line, or "no reply". */
export function replyLine(reply: unknown): PreviewToken[] {
  const r = strOf(reply).trim();
  return r
    ? [{ t: 'text', text: `“${r}”` }]
    : [{ t: 'msg', key: 'preview.noReply' }];
}

export function triggerLine(s: ActionSettings): PreviewToken[][] {
  const name = strOf(s.trigger).trim();
  return name ? [[{ t: 'msg', key: 'preview.trigger', params: { name } }]] : [];
}

/** Fields every chat-reply kind shares, normalized. */
export function chatBase(src: Record<string, unknown>, cooldownSeconds: number) {
  const counter = normalizeCounter(src.counter);
  return {
    account: strOf(src.account),
    minRank: rankOf(src.minRank),
    cooldown: normalizeCooldown(src.cooldown, cooldownSeconds),
    reply: strOf(src.reply),
    counter,
  };
}

export const VALUE_FIELDS_CHAT: ActionSettingField[] = [
  { path: 'account', class: 'value' },
  { path: 'minRank', class: 'value' },
  { path: 'cooldown', class: 'value' },
  { path: 'reply', class: 'value' },
  { path: 'counter', class: 'value' },
  { path: 'derived', class: 'value' },
];

export const DEFAULT_CHAT_COOLDOWN = 10;

/** Regex (flags `i`) matching a reward title exactly (surrounding spaces
 *  ignored), or '' for none. */
export function rewardPattern(reward: unknown): string {
  const r = strOf(reward).trim();
  return r ? `^\\s*${escapeRegExp(r)}\\s*$` : '';
}

// ── plugin registration ──────────────────────────────────────────────────────

/** A plugin contribution that cannot be registered (bad id, duplicate). */
export class RegistrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RegistrationError';
  }
}

export const PLUGIN_ID_RE = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;

/** Plugin ids are lowercase snake case; every id a plugin contributes starts
 *  with `<pluginId>_`, so plugins cannot collide with vspark or each other. */
export function checkContributionId(
  pluginId: string,
  id: string,
  what: string
): void {
  if (!PLUGIN_ID_RE.test(pluginId))
    throw new RegistrationError(`invalid plugin id "${pluginId}"`);
  if (!id.startsWith(`${pluginId}_`) || id.length <= pluginId.length + 1)
    throw new RegistrationError(
      `${what} "${id}" of plugin "${pluginId}" must start with "${pluginId}_"`
    );
}

/** `key` in the plugin's i18n namespace, unless already qualified. */
export function pluginKey(pluginId: string, key: string): string {
  return key.includes(':') ? key : `plugin-${pluginId}:${key}`;
}

export function qualifyForm(
  pluginId: string,
  form: readonly FormField[] | undefined
): FormField[] | undefined {
  return form?.map((f) => ({
    ...f,
    label: pluginKey(pluginId, f.label),
    ...(f.hint ? { hint: pluginKey(pluginId, f.hint) } : {}),
  }));
}

