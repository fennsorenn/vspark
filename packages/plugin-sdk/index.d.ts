/**
 * @vspark/plugin-sdk — typings of the vspark plugin API (apiVersion 2).
 *
 * vspark INJECTS the SDK into each entry module's default-exported factory;
 * nothing in this package runs. Plugin code must only `import type` from it
 * (bundling vspark's modules would register nodes in a copy the engine never
 * sees). Kept in step with the host by hand: packages/backend/src/plugins/
 * (loader.ts BACKEND_SDK, context.ts, accounts/api.ts) and
 * @vspark/shared/actions (PLUGIN_ACTIONS_SDK, FormField, actionModel.ts).
 * See vspark dev-notes/modules/plugins.md.
 */

export type ApiVersion = 2;

// ─────────────────────────────────────────────────────────────────────────────
// Signal graph
// ─────────────────────────────────────────────────────────────────────────────

/** Port type tags. Subset of vspark's `SignalTypeName` relevant to plugins. */
export type SignalTypeName =
  | 'Float'
  | 'Bool'
  | 'Trigger'
  | 'String'
  | 'Any'
  | 'Account'
  | 'SceneNode'
  | 'ComposeLayer'
  | 'SceneEntity';

export interface SignalEvent<T> {
  readonly payload: T;
  readonly timestamp: number;
}

export interface Emitter<T> {
  emit(value: T): void;
}

export interface NodeDisplay {
  label: string;
  description?: string;
  /** Category tags — a node appears in every palette tab whose tag it carries. */
  tags: string[];
  /** Hex header colour. */
  color: string;
  internal?: boolean;
  /** Which account provider an `Account` input lists (`'<pluginId>:<provider>'`):
   *  one for all of them, or per input port name (the map: since SDK 0.2.2). */
  accountProvider?: string | Record<string, string>;
  /** Plain names for the node's ports on the logic canvas, by port name
   *  (since SDK 0.2.7): `{ minRank: 'Lowest rank' }`. A port not listed
   *  shows its name humanized (`minRank` → "Min rank"). */
  portLabels?: Record<string, string>;
  /** Plain names for the node's settings (config keys that are not ports),
   *  like `portLabels` (since SDK 0.2.7). */
  settingLabels?: Record<string, string>;
}

/** Base class of every signal node (the host's `Node`). */
export declare abstract class SignalNodeBase {
  /** The node's inline config; also carries host-injected `_projectId`. */
  protected get config(): Record<string, unknown>;
  protected get selfId(): string;
  protected get enabled(): boolean;
  protected getState<T = unknown>(): T;
  protected setState(state: unknown): void;
  protected input(portName: string): unknown;
  protected emitOn(portName: string, value: unknown): void;
  /** Called once the node's own ports exist, BEFORE edges are wired: a
   *  value input read here only sees its inline config value. */
  protected onBind(): void;
  /** Called once every edge is wired: read wired inputs here, e.g. to
   *  acquire something an input names (a socket on a port). */
  protected onGraphStart(): void;
  /** Something upstream may have changed (the owner's config was edited, or
   *  a source announced a change): re-read inputs, act only on a real
   *  difference. Pure nodes don't need it — they are pulled. */
  protected onInputsChanged(): void;
  /** A source whose outputs changed outside a pull: wakes downstream nodes. */
  protected announceChange(): void;
  protected onUnbind(): void;
}

export interface SignalNodeClass {
  /** Must start with `<pluginId>_`. */
  readonly kind: string;
  new (): SignalNodeBase;
}

type FieldDecorator = (
  value: undefined,
  ctx: ClassFieldDecoratorContext
) => void;
type MethodDecorator = (
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  value: (...args: any[]) => any,
  ctx: ClassMethodDecoratorContext
) => void;
type ClassDecorator = (
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  value: abstract new (...args: any[]) => unknown,
  ctx: ClassDecoratorContext
) => void;

export interface SignalSdk {
  Node: typeof SignalNodeBase;
  SignalNode(display: NodeDisplay): ClassDecorator;
  eventIn(name: string, type: SignalTypeName): MethodDecorator;
  valueIn(name: string, type: SignalTypeName): FieldDecorator;
  listIn(name: string, type: SignalTypeName): FieldDecorator;
  eventOut(name: string, type: SignalTypeName): FieldDecorator;
  valueOut(name: string, type: SignalTypeName): FieldDecorator;
  mkEvent<T>(payload: T): SignalEvent<T>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Graph descriptors (shared by Actions and composites)
// ─────────────────────────────────────────────────────────────────────────────

export interface GraphNodeDescriptor {
  id: string;
  kind: string;
  position: { x: number; y: number };
  defaultConfig?: Record<string, unknown>;
}

export interface GraphEdgeDescriptor {
  fromNodeId: string;
  fromPort: string;
  toNodeId: string;
  toPort: string;
}

export interface TemplateGraph {
  nodes: GraphNodeDescriptor[];
  edges: GraphEdgeDescriptor[];
}

// ─────────────────────────────────────────────────────────────────────────────
// Declarative form fields (host-rendered; no plugin React needed)
// ─────────────────────────────────────────────────────────────────────────────

export type FieldControl =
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
  /** A list of entries, each an object edited with `fields` (SDK 0.2.4). */
  | 'records';

/** A status shown as a small circle beside a field (`FieldExtras.status`),
 *  published by the backend with `ctx.status.set`. Since SDK 0.2.3 (vspark
 *  0.18.0). */
export interface PluginFieldStatus {
  /** `missing`: not there yet (e.g. not downloaded; a download icon);
   *  `busy`: in progress (a ring); `ready`: done (a check); `error`: failed. */
  state: 'missing' | 'busy' | 'ready' | 'error';
  /** 0..1 while busy; absent = unknown (the ring spins). */
  progress?: number;
  /** A command (`ctx.commands.handle`) the circle runs when clicked, e.g.
   *  "download now". Not offered while busy. */
  action?: string;
  /** Tooltip: an i18n key in your namespace, or plain text. Default: the
   *  state ("Ready", "Working … 42 %"). */
  message?: string;
}

/** Since SDK 0.2.3. */
export type FieldButtonIcon = 'play' | 'download' | 'refresh';

/** A small icon button beside a field. Clicking runs your command
 *  (`ctx.commands.handle(id, …)`) with the form's current values; audio the
 *  command returns plays in the clicking editor tab only (not in viewers or
 *  OBS sources), whatever the editor's sound switch says. Since SDK 0.2.3. */
export interface FieldButton {
  id: string;
  icon: FieldButtonIcon;
  /** i18n key in your namespace: the tooltip. */
  label: string;
  when?: (read: (path: string) => unknown) => boolean;
}

/** A status circle and buttons beside a field, in Action step forms and in
 *  composite extension sections. Hosts before vspark 0.18.0 ignore them.
 *  Since SDK 0.2.3. */
export interface FieldExtras {
  /** The id of the status to show (`ctx.status.set(id, …)`), for the form's
   *  current values; undefined = no circle. Nothing shows until the backend
   *  has published that status. */
  status?: (read: (path: string) => unknown) => string | undefined;
  buttons?: readonly FieldButton[];
}

export interface FormField extends FieldExtras {
  /** Dotted settings path. */
  path: string;
  control: FieldControl;
  /** i18n key in the plugin's namespace (`plugin-<id>`). */
  label: string;
  hint?: string;
  options?: readonly string[];
  min?: number;
  max?: number;
  step?: number;
  /** `select` option labels: `option.<path>.<value>` (the value is shown
   *  when there is no translation). `account`: provider id
   *  (`'overlive'` or `'<pluginId>:<provider>'`). */
  provider?: string;
  /** Placeholders a text field accepts (filled by your node): shown as
   *  buttons under it; any other `${…}` it uses is flagged in the editor. */
  placeholders?: readonly string[];
  when?: (read: (path: string) => unknown) => boolean;
  /** `records` (SDK 0.2.4): the fields of one entry, their paths relative
   *  to the entry. The value is an array of objects. Inside an entry,
   *  `when` / `status` / `buttons` read the entry's fields (other paths: the
   *  form's), and commands get the form's values with the entry's on top. */
  fields?: readonly FormField[];
  /** `records`: a new entry's values (default `{}`). */
  newItem?: () => Record<string, unknown>;
  /** `records`: i18n key of an entry's heading (`{{n}}`: its number), shown
   *  while its first field is empty. */
  itemLabel?: string;
  /** `records`: i18n key of the add button (default "Add"). */
  addLabel?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Actions
// ─────────────────────────────────────────────────────────────────────────────

export type ActionSettings = Record<string, unknown>;

/**
 * Plugin API 2: every action is a trigger → steps. A plugin contributes
 * trigger types (what starts an action), step types (what it does) and
 * presets (ready-made trigger + steps). vspark assembles the graph: trigger →
 * rank gate → cooldown → per-viewer cooldown → counter → steps; the options
 * (rank, cooldowns, counter) are the host's, not the plugin's.
 *
 * Labels: `triggers.<type>.label` / `.description`, `steps.<type>.label` /
 * `.description`, `presets.<id>.label` / `.description` in the plugin's
 * namespace. Ids must start with `<pluginId>_`.
 */
export type PreviewToken =
  | { t: 'text'; text: string }
  | { t: 'msg'; key: string; params?: Record<string, string | number> };

export type Out = [nodeId: string, port: string];

/** What a trigger field holds. */
export type TriggerFieldType = 'text' | 'number' | 'record';

/**
 * A named field a trigger provides: a placeholder steps use as `${name}`
 * (a record's keys as `${name.key}`). Every action also has `${count}` (its
 * counter). Built-in triggers use `user` (display name), `username` (login
 * name — also enables the per-viewer cooldown), `message`, `args`, `reward`,
 * `combo`, `groups` (a pattern's named groups) and `payload` (a record).
 */
export interface TriggerField {
  name: string;
  type: TriggerFieldType;
}

export interface RankOuts {
  isSub: Out;
  isMod: Out;
  isBroadcaster: Out;
}

/** What a step input produces: text (a template) or a number (an expression). */
export type StepInputType = 'text' | 'number';

/**
 * An input of a step. The user writes it as a template over the trigger's
 * placeholders (`${message}`, `Song: ${payload.song}`, plain text) — or, for
 * a number, as an expression (`${message} - 1`). The editor flags
 * placeholders the action's trigger does not provide.
 */
export interface StepInput {
  /** Key in `ctx.inputs` and in the step's `inputs.<name>` setting. */
  name: string;
  type: StepInputType;
  /** Shows "needs input" when it is empty or uses a placeholder the trigger lacks. */
  required?: boolean;
  /** i18n key (plugin namespace). */
  label: string;
  /** The template a new step starts with, e.g. `${message}`. */
  default?: string;
  /** `text` (SDK 0.2.4): characters vspark puts a backslash before in each
   *  placeholder's value (and before backslashes), e.g. `[]`. The step then
   *  tells the template's own text (`[`) from what viewers sent (`\[`). */
  escape?: string;
}

/**
 * The builder a trigger or step part gets. Node ids are local to the part
 * (vspark prefixes them); settings fields are relative to the part's own
 * settings. Outputs handed in from elsewhere (trigger fields, the fire
 * signal, inputs) are absolute and start with `@` — `wire` accepts both.
 */
export interface TemplateBuilder {
  node(
    id: string,
    kind: string,
    x: number,
    y: number,
    defaultConfig?: Record<string, unknown>
  ): string;
  wire(
    fromNodeId: string,
    fromPort: string,
    toNodeId: string,
    toPort: string
  ): void;
  /** Feed a settings field of this part into `to.toPort` (a `settings` node). */
  setting(
    field: string,
    to: string,
    toPort: string,
    x: number,
    y: number
  ): void;
  /** A settings field of this part as an output. */
  value(field: string, x: number, y: number): Out;
}

interface PartDef {
  type: string;
  /** English fallback label. */
  label: string;
  icon: string;
  /** Settings paths (relative, dotted) that change the graph structure; every
   *  other field is a value read live by the graph. */
  shapeFields?: readonly string[];
  defaults(): ActionSettings;
  normalize(raw: unknown): ActionSettings;
  /** Tokens for the action list row. `msg` keys are in the plugin namespace. */
  preview(settings: ActionSettings): PreviewToken[];
  /** The generated form (host `SchemaForm`). */
  form?: readonly FormField[];
  /** Where the drawer and the action list file it. One of vspark's
   *  categories (`chat`, `stream`, `input`, `automation`, `animation`,
   *  `avatar`, `media`, `scene`) joins that one; any other id is the
   *  plugin's own, labelled by its `categories.<id>` key. Default: one
   *  category named after the plugin. */
  category?: string;
}

export interface TriggerParts {
  /** Fires when the trigger matched (several outputs = any of them). */
  fire: Out | Out[];
  /** The output of each declared field, by name. */
  fields: Record<string, Out>;
  /** The chatter's rank, when the trigger declares `rank: true`. */
  rank?: RankOuts;
  /** Work done once the action runs (after the option gates). */
  afterRun?(b: TemplateBuilder, fired: Out[]): void;
}

export interface TriggerTypeDef extends PartDef {
  /** The placeholders `build` returns outputs for in `fields`. */
  fields: readonly TriggerField[];
  /** `build` returns the chatter's `rank`: enables the minimum-rank option. */
  rank?: boolean;
  /** The keys a record field is known to hold with these settings (the
   *  editor checks `${record.key}` against them); without an entry any key
   *  may be present. */
  recordKeys?(settings: ActionSettings): Record<string, readonly string[]>;
  /** Cooldown (seconds) a new action with this trigger starts with. */
  defaultCooldown?: number;
  /** Gets the shape projection of the trigger's settings. */
  build(b: TemplateBuilder, shape: ActionSettings): TriggerParts;
}

export interface StepContext {
  /** Fire signals (absolute): wire each into the step's entry. */
  fire: Out[];
  /** Each declared input, rendered from its template (text) or evaluated
   *  (number: no value when the result is not a number). */
  inputs: Record<string, Out>;
  /** The trigger's field outputs, by name (the ones it provides). */
  fields: Record<string, Out>;
  /** The action counter's value after this run's increment. */
  counter: Out;
  /**
   * A formatter over every placeholder, its template read live from the
   * step's setting `field`: `text` renders a template, `number` evaluates an
   * expression, `record` renders rows of `{ key, value }` templates.
   */
  format(
    field: string,
    as: 'text' | 'number' | 'record',
    x: number,
    y: number
  ): Out;
}

export interface StepTypeDef extends PartDef {
  inputs?: readonly StepInput[];
  /** The trigger a new action started from this step gets. */
  defaultTrigger?: string;
  /** Gets the shape projection of the step's settings. */
  build(b: TemplateBuilder, shape: ActionSettings, ctx: StepContext): void;
}

export type StepMode = 'all' | 'cycle';

export interface ActionPresetDef {
  id: string;
  /** i18n key (plugin namespace), e.g. `presets.<id>.label`. */
  label: string;
  icon: string;
  /** `{ type, ...settings }` or null (the user picks a trigger). */
  trigger: ActionSettings | null;
  /** `[{ type, ...settings }]`. */
  steps: ActionSettings[];
  stepMode?: StepMode;
  /** `{ minRank?, cooldown?: { seconds, group }, userCooldown?: { seconds }, counter? }`. */
  options?: ActionSettings;
  /** As a trigger's / step's; default: its first step's category. */
  category?: string;
}

/** Turns a stored action of a former (API 1) kind into trigger → steps
 *  settings (`{ trigger, steps: [...], stepMode?, options? }`). Return `null`
 *  to delete the action. Runs once when vspark starts. */
export type LegacyConverter = (
  settings: ActionSettings
) => ActionSettings | null;

export interface CooldownSettings {
  seconds: number;
  group: string;
}

export interface SinkStepDef {
  nodeKind: string;
  /** Event input fired by the action (default `fire`). */
  entryPort?: string;
  /** Value inputs of the sink, each fed from the step setting of the same name. */
  fields?: readonly string[];
  /** Template inputs, each fed into the sink's port of the same name. */
  inputs?: readonly StepInput[];
  form?: readonly FormField[];
  icon?: string;
  /** As a step's (see `StepTypeDef.category`). */
  category?: string;
  defaults?: () => ActionSettings;
  preview?: (settings: ActionSettings) => PreviewToken[];
  defaultTrigger?: string;
}

export interface ActionsSdk {
  /** A step that fires one node (the common case). */
  sinkStep(type: string, def: SinkStepDef): StepTypeDef;
  /** `!name` aliases → names (the Chat command trigger's matcher). */
  commandNames(command: unknown, aliases: unknown): string[];
  commandPattern(names: string[]): string;
  escapeRegExp(text: string): string;
  /** Anchored, case-insensitive match of a reward title. */
  rewardPattern(reward: unknown): string;
  normalizeRank(raw: unknown): 'everyone' | 'sub' | 'mod' | 'broadcaster';
  normalizeCooldown(raw: unknown, defaultSeconds: number): CooldownSettings;
  /** Node kinds of the chat / redemption / named-trigger sources. */
  readonly sources: {
    chatCommand: 'overlive_chat_command';
    redemption: 'overlive_redemption';
    namedTrigger: 'on_trigger';
    sendChat: 'overlive_send_chat';
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Composites (compound layers)
// ─────────────────────────────────────────────────────────────────────────────

export type PartRtype = 'compose_layer' | 'scene_node' | 'logic' | 'track_clip';

export interface SettingLink {
  part: string;
  path: string;
  cssVar?: string;
  /** For a `cssVar` link of a widget with a Template setting: the theme
   *  value this property follows in the widget's built-in looks — a colour
   *  slot (`backdrop`, `surface`, `row`, `frame`, `frame-text`, `line`,
   *  `text`, `muted`, `accent`, `accent-text`, `track`; vspark 0.23) or
   *  `font`, `radius`, `shadow`, `gap`, `padding` (SDK 0.2.5). Since vspark's looks, each preset of a
   *  Template setting is a built-in look of the type; its `cssVar` settings
   *  are the look's values (the code keeps using `var(--name)`). */
  themeVar?: string;
}

export interface CompositeSetting extends FieldExtras {
  key: string;
  control:
    | 'text'
    | 'number'
    | 'slider'
    | 'select'
    | 'color'
    | 'asset'
    | 'account'
    | 'toggle'
    | 'duration'
    /** A feed's look as code (host >= SDK 0.2.1): a select of `presets`
     *  plus Custom, and a template / CSS editor. `links[0]` is the template
     *  field (`config.template`), `links[1]` the CSS (`config.css`). The
     *  select shows the preset whose code matches, CSS custom-property values
     *  ignored; switching keeps those values. Preset labels:
     *  `option.<key>.<presetId>`. */
    | 'template'
    /** A list of entries edited with `fields`, as the form control of that
     *  name (SDK 0.2.4). */
    | 'records';
  group: string;
  options?: string[];
  min?: number;
  max?: number;
  step?: number;
  percent?: boolean;
  links?: SettingLink[];
  provider?: string;
  when?: (read: (key: string) => unknown) => boolean;
  /** `template`: the looks to choose from. Each one's CSS should declare
   *  the custom properties the type's other settings link. */
  presets?: TemplatePreset[];
  /** `records` (SDK 0.2.4): as on `FormField`. */
  fields?: readonly FormField[];
  newItem?: () => Record<string, unknown>;
  itemLabel?: string;
  addLabel?: string;
}

/** One look of a `template` setting. */
export interface TemplatePreset {
  id: string;
  template: string;
  css: string;
}

/** Labels live in the plugin's namespace under the host's composite keys:
 *  `type.<type>`, `group.<group>`, `setting.<key>`, `option.<key>.<option>`. */
export interface CompositeTypeDef {
  /** Must start with `<pluginId>_`. */
  type: string;
  rootRtype: 'compose_layer' | 'scene_node';
  parts: Record<string, PartRtype>;
  settings: CompositeSetting[];
  /** Sample data (0.2.1): with it, the settings get a "Demo data" switch that
   *  fills the editor preview with these feed fields, laid over the live ones
   *  (`live`), so users can set the overlay up without real events. The
   *  viewer / stream output never shows it. Called when switched on (and when
   *  the live fields change). */
  demo?: (live: Record<string, unknown>) => Record<string, unknown>;
  /** What the feed fields say about the widget's state (vspark 0.23), for
   *  the element's Visibility setting: `idle` (e.g. no song playing) and
   *  `changed` (comparing the fields now with the ones before: a new song).
   *  Every look of the type, a theme's included, gets it; a look's own
   *  `<${State} …/>` replaces it. Older hosts ignore it. */
  states?: {
    idle?: (fields: Record<string, unknown>) => boolean;
    changed?: (
      now: Record<string, unknown>,
      before: Record<string, unknown>
    ) => boolean;
  };
  /** The picture the feed fields show (vspark 0.23): its address, or
   *  null / undefined for none — e.g. `(f) => f.song?.coverUrl`. A colour
   *  set that follows "the element's picture" takes its colours from it on
   *  elements of this type. The picture's server has to allow cross-origin
   *  reads. Older hosts ignore it. */
  picture?: (fields: Record<string, unknown>) => string | null | undefined;
}

/** A placeable composite: one feed layer (plus optional logic). */
export interface FeedCompositePreset {
  /** Composite type it instantiates. */
  type: string;
  /** i18n keys (plugin namespace). */
  name: string;
  description: string;
  template: string;
  css: string;
  box: { x: number; y: number; width: number; height: number };
  /** Optional graph owned by the layer (role `flow`); declare the type's
   *  `parts.flow: 'logic'`. Edges name their transport. */
  flow?: {
    nodes: GraphNodeDescriptor[];
    edges: Array<GraphEdgeDescriptor & { kind: 'event' | 'value' | 'list' }>;
  };
}

// ── composite extensions (SDK 0.2.2, vspark 0.17.0) ──

/** A composite instance as settings see it. `get` returns a part's (or the
 *  root's) document by rtype and id. */
export interface CompositeView {
  rtype: 'compose_layer' | 'scene_node';
  rootId: string;
  marker: { type: string; parts: Record<string, string> };
  get(rtype: PartRtype, id: string): Record<string, unknown> | undefined;
}

/** One field write (`value: null` deletes a keyed element). A setting's /
 *  extension's writes are committed as one undo step. */
export interface FieldWrite {
  rtype: PartRtype;
  id: string;
  path: string;
  value: unknown;
}

/**
 * A section a plugin adds to an existing composite type — the built-in alert
 * (`type: 'alert'`) takes them. The settings show an on/off switch labelled
 * `group.<group>` in your namespace; `enable` / `disable` return the writes
 * that add / remove your graph nodes; `settings` (labels `setting.<key>`,
 * `option.<key>.<o>` in your namespace) show while it is on. Name your graph
 * nodes `x_<id>` (`composites.extensionNodeId(id)`) — the host recognises
 * extension nodes by that prefix. Without your plugin those nodes are inert
 * and the composite keeps working.
 *
 * **The alert's queue graph** (role `queue`) has a `show_sequencer` node `seq`
 * that releases one alert at a time. Its event outputs carry
 * `{ instance, item }`; `item` is the queued record, whose `data` field holds
 * the trigger's data (the same fields the message template uses) and `text`
 * the rendered message. Protocol:
 *  - `seq.prepare` { instance, item } → answer `seq.claim` { instance }
 *    **synchronously** to take part, then `seq.ready` { instance } when you
 *    can start (e.g. audio generated). The alert waits for every claimant (at
 *    most the alert's "wait for add-ons" seconds).
 *  - `seq.started` { instance, item } — the alert shows: start now.
 *  - send `seq.done` { instance } when you finish (always, also on errors).
 *  - `seq.stop` { instance } — the overrun policy is "cut": stop now.
 *  - `seq.finished` { instance } — the alert has ended.
 * Before your nodes go in, `enable` receives a view where the alert already
 * has its sequencer (older alerts are upgraded first).
 */
export interface CompositeExtensionDef {
  /** `<pluginId>_<name>`. */
  id: string;
  /** The composite type it extends. */
  type: string;
  group: string;
  /** On in this instance; undefined hides the switch (cannot be added). */
  enabled(v: CompositeView): boolean | undefined;
  enable(v: CompositeView): FieldWrite[];
  disable(v: CompositeView): FieldWrite[];
  /** Settings shown while on. Give them `get` / `set` (or `links`). */
  settings: Array<
    CompositeSetting & {
      get?: (v: CompositeView) => unknown;
      set?: (v: CompositeView, value: unknown) => FieldWrite[];
    }
  >;
}

/** Helpers for writing extensions (`sdk.composites`). */
export interface CompositesSdk {
  /** The instance's graph part `role` (a `logic` document). */
  graphPart(
    v: CompositeView,
    role: string
  ): { id: string; doc: Record<string, unknown> } | undefined;
  /** A node of that graph. */
  graphNode(
    v: CompositeView,
    role: string,
    nodeId: string
  ): GraphNodeDescriptor | undefined;
  /** Writes that put node `nodeId` (kind + config) with exactly `edges`
   *  touching it into the graph — or remove it and its edges (`node` null). */
  nodeWrites(
    v: CompositeView,
    role: string,
    nodeId: string,
    node: { kind: string; defaultConfig: Record<string, unknown> } | null,
    edges: GraphEdgeDescriptor[]
  ): FieldWrite[];
  edge(
    fromNodeId: string,
    fromPort: string,
    toNodeId: string,
    toPort: string,
    kind?: 'event' | 'value'
  ): GraphEdgeDescriptor;
  /** `descriptor.nodes.<nodeId>.defaultConfig.<key>` — for setting writes. */
  nodeConfigPath(nodeId: string, key: string): string;
  /** `x_<extensionId>`. */
  extensionNodeId(extensionId: string): string;
  readonly EXTENSION_NODE_PREFIX: 'x_';
}

// ─────────────────────────────────────────────────────────────────────────────
// Entry factories
// ─────────────────────────────────────────────────────────────────────────────

export interface SharedSdk {
  apiVersion: ApiVersion;
  actions: ActionsSdk;
  /** Composite extension helpers. Since SDK 0.2.2 (vspark 0.17.0). */
  composites: CompositesSdk;
}

export interface SharedPlugin {
  triggerTypes?: TriggerTypeDef[];
  stepTypes?: StepTypeDef[];
  actionPresets?: ActionPresetDef[];
  /** Former (API 1) action kind → converter. */
  legacyConverters?: Record<string, LegacyConverter>;
  compositeTypes?: CompositeTypeDef[];
  compositePresets?: FeedCompositePreset[];
  /** Sections on existing composite types. Since SDK 0.2.2. */
  compositeExtensions?: CompositeExtensionDef[];
  /** Pictures colour sets can follow. Since SDK 0.2.5 (vspark 0.23);
   *  older hosts ignore them. */
  pictureSources?: PictureSourceDef[];
}

/** A picture the plugin offers project-wide (SDK 0.2.5, vspark 0.23), e.g.
 *  the cover of the song playing: a dynamic colour set can follow it, so a
 *  whole scene takes the song's colours without your widget being placed. */
export interface PictureSourceDef {
  /** `<pluginId>_<name>`; colour sets (and theme files) keep it. */
  id: string;
  /** Its name: a key in your locale files (shown as "Follow: …"). */
  name: string;
  /** The picture's address from the project's feed fields (what your
   *  backend publishes), or null / undefined while there is none — the set
   *  then uses its fallback. The picture's server has to allow cross-origin
   *  reads. */
  picture: (fields: Record<string, unknown>) => string | null | undefined;
}

/** `shared.mjs` default export. Runs in the backend AND the browser. */
export type SharedFactory = (sdk: SharedSdk) => SharedPlugin;

// ── backend ──

export type AccountStatus =
  | 'connected'
  | 'connecting'
  | 'reconnecting'
  | 'disconnected'
  | 'error'
  | 'needs_reauth';

export interface OAuthTokens {
  accessToken: string;
  refreshToken?: string;
  /** Epoch ms. */
  expiresAt?: number;
  scopes?: string[];
}

export interface AccountRow<Identity = Record<string, unknown>> {
  id: string;
  projectId: string;
  provider: string;
  label: string;
  identity: Identity;
  status: AccountStatus;
  statusMessage: string | null;
  isDefault: boolean;
}

/** A field of an `api_key` account, typed in per account in the Accounts
 *  window. Since SDK 0.2.2. */
export interface AccountField {
  path: string;
  control: 'text';
  /** i18n key. */
  label: string;
  hint?: string;
  /** Literal placeholder text (e.g. a default URL). */
  placeholder?: string;
  /** Kept server-side only; the editor shows whether it is set, never the value. */
  secret?: boolean;
  /** Must be filled to save. Default: true for secret fields, false otherwise. */
  required?: boolean;
}

export interface OAuthPkceAuth {
  kind: 'oauth_pkce';
  authorizeUrl: string;
  tokenUrl: string;
  scopes: readonly string[];
  /** App credentials the user enters once per project (e.g. `clientId`). */
  /** `secret: true` (e.g. `clientSecret`): kept server-side only and sent to
   *  the token endpoint as `client_secret`; the editor shows only whether it
   *  is set. */
  appFields: readonly {
    path: string;
    control: 'text';
    label: string;
    hint?: string;
    secret?: boolean;
  }[];
  /** Extra authorize params. */
  extraParams?: Record<string, string>;
}

/** Accounts made of values the user types in (base URL, API key, …) — no
 *  sign-in. Read them with `ctx.accounts.credentials(accountId)`. Since SDK
 *  0.2.2. */
export interface ApiKeyAuth {
  kind: 'api_key';
  fields: readonly AccountField[];
}

export interface AccountProviderDef<Identity = Record<string, unknown>> {
  /** Unique within the plugin. Full id: `<pluginId>:<id>`. */
  id: string;
  /** i18n key. */
  label: string;
  icon?: string;
  auth: OAuthPkceAuth | ApiKeyAuth;
  /** `oauth_pkce` (required): called after a token exchange; returns the
   *  identity shown in the list. */
  fetchIdentity?(
    tokens: OAuthTokens
  ): Promise<{ label: string; identity: Identity & Record<string, unknown> }>;
  /** `api_key` (optional): check the values when an account is saved or
   *  checked again. Resolve to mark it connected (optionally with a label for
   *  an account the user did not name); reject to mark it `error` with the
   *  message. Runs at most 15 s. */
  verify?(values: Record<string, string>): Promise<{ label?: string } | void>;
  /** i18n key of a setup walkthrough shown in the add dialog (markdown). */
  setupHelp?: string;
}

export interface AccountsApi {
  defineProvider(def: AccountProviderDef): void;
  list(projectId: string, provider: string): AccountRow[];
  get(accountId: string): AccountRow | undefined;
  /** The project's default account of a provider (empty `account` ports resolve to it). */
  defaultFor(projectId: string, provider: string): AccountRow | undefined;
  /** Runs `fn` with a valid access token, refreshing (and persisting) when expired.
   *  On a revoked refresh token the account goes to `needs_reauth` and this rejects. */
  withToken<T>(
    accountId: string,
    fn: (accessToken: string) => Promise<T>
  ): Promise<T>;
  /** `api_key` accounts: the account's values, secret ones included
   *  (undefined for an unknown account or another kind). Since SDK 0.2.2. */
  credentials(accountId: string): Record<string, string> | undefined;
  /** Forces a refresh on the next `withToken` (e.g. after a 401). */
  invalidate(accountId: string): void;
  setStatus(accountId: string, status: AccountStatus, message?: string): void;
  /** Fires on create / delete / reconnect of an account of this plugin. */
  onChanged(fn: (projectId: string) => void): () => void;
}

export interface LogicApi {
  /** Fire `payload` into the `port` event input of every running node of `kind`
   *  in the project whose `account` input resolves to `accountId` (empty = default). */
  routeEvent(
    projectId: string,
    kind: string,
    port: string,
    payload: unknown,
    accountId?: string
  ): void;
  /** Whether a running graph in the project contains a node of one of `kinds`. */
  hasConsumers(projectId: string, kinds: readonly string[]): boolean;
}

export interface DataApi {
  /** Publish data fields the project's feed layers see by bare name (mesh
   *  `data_field` documents in the project's scope — other projects never see
   *  them). Field names must be JS identifiers prefixed with the plugin id
   *  (`spotifyNowPlaying`). */
  publish(projectId: string, fields: Record<string, unknown>): void;
  /** Whether a feed layer in the project references `field` in its template. */
  isReferenced(projectId: string, field: string): boolean;
}

export interface StorageApi {
  get<T>(key: string): T | undefined;
  set(key: string, value: unknown): void;
  delete(key: string): void;
  /** Same, namespaced per project (removed with the project). */
  project(projectId: string): Omit<StorageApi, 'project'>;
}

export interface MediaPlayOptions {
  /** The audio bytes (wav, mp3, ogg, …). */
  data: Uint8Array;
  /** Its MIME type, e.g. `audio/wav`. */
  mime: string;
  /** 0..1, default 1. */
  volume?: number;
}

/** Generated audio (not a collection asset), played once in every tab of the
 *  project that may play audio — viewers / OBS browser sources, and the
 *  editor with audio preview on. The host holds the bytes for a few minutes
 *  and the tabs fetch them; sounds still playing stop when the plugin is
 *  disposed. Since vspark 0.17.0 (SDK 0.2.2). */
export interface MediaApi {
  /** Returns the cue id (for `stop`), or null before the mesh is up. Throws
   *  on empty, oversized (> 50 MiB) or non-`audio/*` data. */
  play(projectId: string, opts: MediaPlayOptions): string | null;
  /** Stop a cue wherever it still plays. */
  stop(projectId: string, cueId: string): void;
}

/** What a field button's (or status circle's) command gets besides the
 *  form's values. Since SDK 0.2.3. */
export interface CommandContext {
  /** The project the form belongs to. */
  projectId: string;
  /** The editor's language (`en`, `de`). */
  locale?: string;
}

/** What a command returns. Since SDK 0.2.3. */
export interface CommandResult {
  /** Audio played in the clicking tab only (wav, mp3, ogg …; <= 50 MiB). */
  audio?: MediaPlayOptions;
  /** Why it failed: an i18n key in your namespace, or text (a toast). */
  error?: string;
}

/** Since SDK 0.2.3. */
export type CommandHandler = (
  /** The form's values: field path (composite setting key) → value. */
  values: Record<string, unknown>,
  ctx: CommandContext
) => CommandResult | void | Promise<CommandResult | void>;

export interface Logger {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

export interface BackendContext {
  readonly pluginId: string;
  readonly version: string;
  readonly nodes: { register(...classes: SignalNodeClass[]): void };
  readonly accounts: AccountsApi;
  readonly logic: LogicApi;
  readonly data: DataApi;
  readonly storage: StorageApi;
  readonly projects: {
    loaded(): string[];
    onLoaded(fn: (projectId: string) => void): () => void;
    onUnloaded(fn: (projectId: string) => void): () => void;
  };
  /** Express router mounted at `/api/plugin/<id>/` — for OUTSIDE callers
   *  (OAuth redirects, webhooks). Editor features must use mesh documents
   *  (data fields), never these routes. Typed loosely on purpose. */
  readonly http: { router(): unknown };
  /** Play generated audio in the project's tabs. Since SDK 0.2.2. */
  readonly media: MediaApi;
  /** The plugin's own data folder (`<plugins>/<id>/data`), kept across
   *  versions — for downloads, caches and models. Created on first access.
   *  Since SDK 0.2.2. */
  readonly dataDir: string;
  /** Statuses shown as circles beside your form fields (a field's `status`
   *  names one), visible to the editor tabs of this vspark. Removed when the
   *  plugin is disposed. Since SDK 0.2.3 (vspark 0.18.0): check that it
   *  exists to keep working on older hosts. */
  readonly status?: {
    set(id: string, status: PluginFieldStatus | undefined): void;
  };
  /** Commands your field buttons and status circles run. A command can take
   *  minutes (the editor waits up to 10). Returns the removal; removed when
   *  the plugin is disposed. Since SDK 0.2.3 (vspark 0.18.0). */
  readonly commands?: {
    handle(id: string, fn: CommandHandler): () => void;
  };
  readonly log: Logger;
  /** The plugin's section of config.json. */
  readonly config: Record<string, unknown>;
  /** The shared module's output, already registered with the host. */
  readonly shared: SharedPlugin;
  onDispose(fn: () => void | Promise<void>): void;
}

export interface BackendSdk extends SharedSdk {
  signal: SignalSdk;
  /** `fetch` routed through the host (proxy, User-Agent). */
  fetch: typeof fetch;
  /** Text helpers. Since SDK 0.2.2. */
  text: {
    /** Render a `${name}` template the way Format Text does: names (and
     *  `.key` paths into records) from `values`; unknown ones render empty. */
    render(template: string, values: Record<string, unknown>): string;
  };
}

export interface BackendPlugin {
  activate(ctx: BackendContext): void | Promise<void>;
}

/** `backend.mjs` default export. */
export type BackendFactory = (sdk: BackendSdk) => BackendPlugin;

// ── browser (optional ui.mjs) ──

export interface UiSdk extends SharedSdk {
  // Typed loosely so the preview does not depend on @types/react.
  React: unknown;
  useTranslation: (ns?: string) => {
    t: (key: string, opts?: Record<string, unknown>) => string;
  };
  components: Record<string, unknown>;
}

export interface UiPlugin {
  /** Custom forms per trigger / step type (instead of the generated `SchemaForm`). */
  actionForms?: Record<string, unknown>;
}

/** `ui.mjs` default export. Reserved: the editor does not load `ui.mjs` yet
 *  (forms are generated from `form`). */
export type UiFactory = (sdk: UiSdk) => UiPlugin;

// ─────────────────────────────────────────────────────────────────────────────
// plugin.json
// ─────────────────────────────────────────────────────────────────────────────

export interface PluginManifest {
  id: string;
  version: string;
  apiVersion: ApiVersion;
  /** Semver range of vspark versions. */
  vspark: string;
  name: Record<string, string>;
  description: Record<string, string>;
  author: string;
  homepage?: string;
  icon?: string;
  entries: { backend?: string; shared?: string; ui?: string };
  /** Hosts the plugin talks to (shown in the install dialog). */
  network?: string[];
}
