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
  | 'list'
  /** A list of entries, each an object edited with `fields` (see there). */
  | 'records';

/** A plugin status, shown as a small circle beside a field (`status` of a
 *  field): a `plugin_status` document the plugin's backend publishes
 *  (`ctx.status.set`). */
export interface PluginFieldStatus {
  /** `missing`: not there yet (e.g. not downloaded); `busy`: in progress;
   *  `ready`: done; `error`: failed (`message` says why). */
  state: 'missing' | 'busy' | 'ready' | 'error';
  /** 0..1 while busy; absent = progress unknown (the circle spins). */
  progress?: number;
  /** A command of the plugin the circle runs when clicked (e.g. download
   *  now); without one the circle only shows. */
  action?: string;
  /** i18n key in the plugin's namespace (or plain text): the tooltip. */
  message?: string;
}

/** Icons a field button may use. */
export type FieldButtonIcon = 'play' | 'download' | 'refresh';

/** A small button beside a field that runs one of the plugin's commands
 *  (`ctx.commands.handle`) with the form's current values. Audio the command
 *  returns plays in the clicking tab only, whatever the editor's sound
 *  switch says. */
export interface FieldButton {
  /** The command (`ctx.commands.handle(id, …)`). */
  id: string;
  icon: FieldButtonIcon;
  /** i18n key (tooltip); qualified with the plugin's namespace. */
  label: string;
  /** Shown only when this holds; receives a reader of the form's values. */
  when?: (read: (path: string) => unknown) => boolean;
}

/** What a plugin field may show beside its control (plugin forms only). */
export interface FieldExtras {
  /** The id of the plugin status to show as a circle, for the current
   *  values (e.g. the selected voice's download); none = no circle. */
  status?: (read: (path: string) => unknown) => string | undefined;
  buttons?: readonly FieldButton[];
  /** `color`: offer transparency — the value may then be `#rrggbbaa`. Only
   *  for fields whose consumer reads 8-digit hex (CSS); without it the
   *  picker writes `#rrggbb`. */
  alpha?: boolean;
}

/** One declarative form field. Labels / hints are i18n keys; a registered
 *  plugin's keys are qualified with its namespace (`plugin-<id>:<key>`). */
export interface FormField extends FieldExtras {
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
  /** `records`: the fields of one entry, their paths relative to the entry.
   *  Inside an entry, `when` / `status` / `buttons` read the entry's fields
   *  (other paths: the form's), and commands receive the form's values with
   *  the entry's on top. */
  fields?: readonly FormField[];
  /** `records`: a new entry's values (default `{}`). */
  newItem?: () => Record<string, unknown>;
  /** `records`: i18n key of an entry's heading (`{{n}}`: its number) when
   *  its first field is empty. */
  itemLabel?: string;
  /** `records`: i18n key of the add button (default: "Add"). */
  addLabel?: string;
  /** Set by the host on registration: the plugin the field belongs to (its
   *  `status` and `buttons` are that plugin's). */
  plugin?: string;
}

export interface ActionKindDef {
  kind: string;
  /** English label; the editor shows `actions:kinds.<kind>.label`. */
  label: string;
  /** A glyph for the panel's group header. */
  icon: string;
  /** Settings fields with their class, for documentation (the composed kind's
   *  shape comes from {@link ActionKindDef.shape}). */
  fields: readonly ActionSettingField[];
  /** Fresh default settings. */
  defaults(): ActionSettings;
  /** Coerce stored/incoming settings into a well-formed object (defaults
   *  filled in, enums and ranges enforced). Idempotent. */
  normalize(raw: unknown): ActionSettings;
  /** The shape projection of normalized settings (what `build` receives and
   *  the template fingerprint covers). Without it the projection is empty. */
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
  | 'asset'
  | 'behavior';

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
 *  Each is a built-in step of the same id; plugins contribute steps instead
 *  (`registerStepType`, plugin API 2). */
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
  // Saved, like the behavior's checkbox (decided by the user, 2026-12-09).
  set_behavior_enabled: {
    nodeKind: 'set_behavior_enabled',
    entryPort: 'fire',
    fields: ['behaviorId', 'mode'],
  },
};

/** Built-in response type ids (a snapshot taken at load: plugin types are not
 *  in it — use {@link responseTypeIds}). */
export const RESPONSE_TYPE_IDS = Object.keys(RESPONSE_TYPES);

/** Every response type id, plugin types included, in registration order. */
export function responseTypeIds(): string[] {
  return Object.keys(RESPONSE_TYPES);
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
    case 'set_behavior_enabled':
      ref('behavior', 'behaviorId');
      out.push({ t: 'msg', key: `behaviorMode.${str('mode') || 'toggle'}` });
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
/** Lowest first. A VIP outranks a sub, a mod outranks a VIP. */
export const CHAT_RANKS = [
  'everyone',
  'sub',
  'vip',
  'mod',
  'broadcaster',
] as const;
export type ChatRank = (typeof CHAT_RANKS)[number];

export const strOf = (v: unknown, d = ''): string =>
  typeof v === 'string' ? v : d;
export const boolOf = (v: unknown, d: boolean): boolean =>
  typeof v === 'boolean' ? v : d;
export function numOf(
  v: unknown,
  d: number,
  min = -Infinity,
  max = Infinity
): number {
  const n =
    typeof v === 'number'
      ? v
      : typeof v === 'string' && v.trim() !== ''
        ? Number(v)
        : NaN;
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
  return names.length ? `^(?:${names.map(escapeRegExp).join('|')})$` : '';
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
export function normalizeCooldown(
  v: unknown,
  seconds: number
): CooldownSettings {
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
  /** Count each chatter separately (triggers that know the chatter). */
  perUser: boolean;
}
export function normalizeCounter(v: unknown): CounterSettings {
  const c = isObj(v) ? v : {};
  return {
    enabled: boolOf(c.enabled, false),
    name: strOf(c.name).trim(),
    step: numOf(c.step, 1),
    persistent: boolOf(c.persistent, true),
    perUser: boolOf(c.perUser, false),
  };
}
/** The counter's variable name and scope template (see the builder). */
export function counterDerived(c: CounterSettings) {
  return {
    counterName: c.name || 'count',
    // Rendered by a `text_format` whose `id` field is the graph's id
    // (`logic_id`) and `user` the chatter: an unnamed counter is graph-local,
    // a named one shared; per user, each chatter gets their own count (a named
    // one under scope `user:<login>`, readable by any graph).
    counterScope: c.perUser
      ? c.name
        ? 'user:${user}'
        : '${id}:${user}'
      : c.name
        ? ''
        : '${id}',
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
    ...(f.buttons
      ? {
          buttons: f.buttons.map((b) => ({
            ...b,
            label: pluginKey(pluginId, b.label),
          })),
        }
      : {}),
    ...(f.fields ? { fields: qualifyForm(pluginId, f.fields) } : {}),
    ...(f.itemLabel ? { itemLabel: pluginKey(pluginId, f.itemLabel) } : {}),
    ...(f.addLabel ? { addLabel: pluginKey(pluginId, f.addLabel) } : {}),
    plugin: pluginId,
  }));
}
