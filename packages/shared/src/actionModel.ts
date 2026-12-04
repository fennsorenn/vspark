/**
 * The action model: an Action is ONE swappable Trigger → a list of Steps
 * (plan: dev-notes/plans/action-triggers-steps.md; decided: user, 2026-12-04).
 *
 * Every action is stored with the composed kind {@link ACTION_KIND}; its
 * settings hold the trigger, the steps, the step mode and the options:
 *
 *   { trigger: { type, …trigger settings } | null,
 *     steps:   { "0": { type, …step settings, inputs: { <name>: { from, value } } }, "1": … },
 *     stepMode: 'all' | 'cycle',
 *     options: { minRank, cooldown, userCooldown, counter },
 *     derived: { … } }
 *
 * The graph is assembled from parts: the trigger part fires and exposes the
 * data it provides ({@link TriggerData}); option gates follow (rank and the
 * per-user cooldown only when the trigger provides a rank / a user); the
 * counter; then each step, fed with the inputs it declares — wired from the
 * trigger's data or, when the trigger has nothing to give, from a fixed value.
 *
 * Shape vs. value keeps its meaning: the trigger / step types, the step mode,
 * each input's source and the shape fields a type declares rebuild the graph;
 * everything else is read live through `settings` nodes.
 *
 * Steps are a keyed map ("0", "1", … in order), not an array: mesh paths treat
 * arrays as single values, and a value edit addresses `steps.<i>.<field>`.
 * Adding, removing or reordering steps changes the shape, which rewrites the
 * whole settings (and renumbers the keys). Trigger settings
 * live under `trigger.`, step settings under `steps.<i>.`, options under
 * `options.` — so a part's settings-node ids never collide.
 */
import {
  COMBO_MODES,
  KEYWORD_FLAGS,
  RESPONSE_TYPES,
  RegistrationError,
  Tpl,
  boolOf,
  checkContributionId,
  commandNames,
  commandPattern,
  counterDerived,
  formatHotkeyCombo,
  fullTextPattern,
  isObj,
  keywordList,
  keywordPattern,
  normalizeCooldown,
  normalizeCounter,
  numOf,
  pluginKey,
  qualifyForm,
  rankOf,
  responsePreview,
  rewardPattern,
  strOf,
  type ActionKindDef,
  type ActionPreview,
  type ActionSettings,
  type ComboMode,
  type ResponseTypeDef,
  type FormField,
  type HotkeyComboSettings,
  type Out,
  type PreviewToken,
  type TemplateGraph,
} from './actionCore.js';

/** The kind every action of the trigger → step model is stored with. */
export const ACTION_KIND = 'action';

// ── payload contract ─────────────────────────────────────────────────────────

/** What a trigger can provide to steps and option gates. */
export type PayloadField = 'user' | 'rank' | 'text' | 'groups' | 'reward' | 'count' | 'payload';
export const PAYLOAD_FIELDS: readonly PayloadField[] = ['user', 'rank', 'text', 'groups', 'reward', 'count', 'payload'];

/** A user: login name (stable key) and display name. */
export interface UserOuts {
  name: Out;
  display: Out;
}
export interface RankOuts {
  isSub: Out;
  isMod: Out;
  isBroadcaster: Out;
}
/** The trigger part's data outputs, by payload field. */
export interface TriggerData {
  user?: UserOuts;
  rank?: RankOuts;
  text?: Out;
  groups?: Out;
  reward?: Out;
  count?: Out;
  payload?: Out;
}

/** What a step input accepts. */
export type StepInputType = 'text' | 'number' | 'user' | 'record';

/** Which payload fields can feed an input of a type. */
export const INPUT_SOURCES: Readonly<Record<StepInputType, readonly PayloadField[]>> = {
  text: ['text', 'reward', 'user', 'count', 'payload'],
  number: ['text', 'count'],
  user: ['user'],
  record: ['payload', 'groups'],
};

export interface StepInput {
  name: string;
  type: StepInputType;
  /** The step cannot do its job without it (the editor flags a missing source). */
  required?: boolean;
  /** i18n key (plugin steps: in the plugin's namespace). */
  label: string;
  /** Preferred source when the trigger provides it. */
  from?: PayloadField;
}

/** A user input wired from a fixed value uses that value as name and display. */
export type InputOut = Out | UserOuts;

// ── builders ─────────────────────────────────────────────────────────────────

/**
 * The builder a trigger or step part gets. Node ids are local to the part
 * (prefixed in the graph); settings fields are relative to the part's
 * settings (`trigger.`, `steps.<i>.`). Outputs handed IN from elsewhere (the
 * trigger's data, the fire signal) are absolute and start with `@` — `wire`
 * accepts both.
 */
export interface TemplateBuilder {
  node(id: string, kind: string, x: number, y: number, defaultConfig?: Record<string, unknown>): string;
  wire(fromNodeId: string, fromPort: string, toNodeId: string, toPort: string): void;
  /** Feed a settings field of this part into `to.toPort`. */
  setting(field: string, to: string, toPort: string, x: number, y: number): void;
  /** A settings field of this part as an output. */
  value(field: string, x: number, y: number): Out;
}

class PartBuilder implements TemplateBuilder {
  private readonly local = new Set<string>();
  constructor(
    private readonly b: Tpl,
    private readonly idPrefix: string,
    private readonly fieldPrefix: string,
    private readonly dx: number,
    private readonly dy: number
  ) {}
  /** Absolute id of a local or `@`-absolute reference. */
  ref(id: string): string {
    if (id.startsWith('@')) return id.slice(1);
    return this.local.has(id) ? this.idPrefix + id : id;
  }
  /** An output of this part, made absolute for other parts. */
  export(o: Out): Out {
    return [`@${this.ref(o[0])}`, o[1]];
  }
  node(id: string, kind: string, x: number, y: number, defaultConfig?: Record<string, unknown>): string {
    this.local.add(id);
    this.b.node(this.idPrefix + id, kind, x + this.dx, y + this.dy, defaultConfig);
    return id;
  }
  wire(fromNodeId: string, fromPort: string, toNodeId: string, toPort: string): void {
    this.b.wire(this.ref(fromNodeId), fromPort, this.ref(toNodeId), toPort);
  }
  setting(field: string, to: string, toPort: string, x: number, y: number): void {
    this.b.setting(this.fieldPrefix + field, this.ref(to), toPort, x + this.dx, y + this.dy);
  }
  value(field: string, x: number, y: number): Out {
    const [id, port] = this.b.value(this.fieldPrefix + field, x + this.dx, y + this.dy);
    return [`@${id}`, port];
  }
}

const abs = (o: Out): Out => [o[0].startsWith('@') ? o[0].slice(1) : o[0], o[1]];

// ── type definitions ─────────────────────────────────────────────────────────

export interface TriggerParts {
  /** Fires when the trigger matched (several outputs = any of them). */
  fire: Out | Out[];
  data: TriggerData;
  /** Called with the gated fire (after options), for work the trigger does
   *  once the action runs (marking a redemption complete). */
  afterRun?(b: TemplateBuilder, fired: Out[]): void;
}

interface PartDef {
  type: string;
  /** English label; the editor shows `actions:triggers.<type>.label` /
   *  `actions:steps.<type>.label` (plugins: their namespace). */
  label: string;
  icon: string;
  /** i18n key of the label when it is not `triggers|steps.<type>.label`
   *  (response steps reuse `responses.<id>`). */
  labelKey?: string;
  /** Settings paths (relative, dotted) that change the graph structure. */
  shapeFields?: readonly string[];
  defaults(): ActionSettings;
  normalize(raw: unknown): ActionSettings;
  /** Headline / line tokens for the list row. */
  preview(settings: ActionSettings): PreviewToken[];
  /** Declarative form (plugin types; built-ins have hand-written forms). */
  form?: readonly FormField[];
  /** Set on registration. */
  plugin?: string;
}

export interface TriggerTypeDef extends PartDef {
  provides: readonly PayloadField[];
  /** Cooldown (seconds) a new action with this trigger starts with. */
  defaultCooldown?: number;
  build(b: TemplateBuilder, shape: ActionSettings): TriggerParts;
}

export interface StepContext {
  fire: Out[];
  data: TriggerData;
  inputs: Record<string, InputOut | undefined>;
  /** The action counter's current value (after this run's increment). */
  counter: Out;
}

export interface StepTypeDef extends PartDef {
  inputs?: readonly StepInput[];
  /** The trigger a new action with this step starts with (presets aside). */
  defaultTrigger?: string;
  build(b: TemplateBuilder, shape: ActionSettings, ctx: StepContext): void;
}

export interface ActionPresetDef {
  id: string;
  label: string;
  icon: string;
  trigger: ActionSettings | null;
  steps: ActionSettings[];
  stepMode?: StepMode;
  options?: ActionSettings;
  plugin?: string;
}

export type StepMode = 'all' | 'cycle';
export const STEP_MODES: readonly StepMode[] = ['all', 'cycle'];

// ── registries ───────────────────────────────────────────────────────────────

export const TRIGGER_TYPES: Readonly<Record<string, TriggerTypeDef>> = {};
export const STEP_TYPES: Readonly<Record<string, StepTypeDef>> = {};
export const ACTION_PRESETS: readonly ActionPresetDef[] = [];

export const triggerType = (type: unknown): TriggerTypeDef | undefined =>
  typeof type === 'string' ? TRIGGER_TYPES[type] : undefined;
export const stepType = (type: unknown): StepTypeDef | undefined =>
  typeof type === 'string' ? STEP_TYPES[type] : undefined;

function addTrigger(def: TriggerTypeDef) {
  (TRIGGER_TYPES as Record<string, TriggerTypeDef>)[def.type] = def;
}
function addStep(def: StepTypeDef) {
  (STEP_TYPES as Record<string, StepTypeDef>)[def.type] = def;
}

// ── built-in triggers ────────────────────────────────────────────────────────

const DEFAULT_CHAT_COOLDOWN = 10;
const HOTKEY_COMBO_KEYS = ['key', 'ctrl', 'shift', 'alt', 'meta'] as const;

function chatSource(b: TemplateBuilder, kind: string) {
  b.node('trigger', kind, 0, 200);
  b.setting('account', 'trigger', 'account', -280, 200);
}
const chatUser = (): UserOuts => ({ name: ['trigger', 'username'], display: ['trigger', 'displayName'] });
const chatRank = (): RankOuts => ({
  isSub: ['trigger', 'isSub'],
  isMod: ['trigger', 'isMod'],
  isBroadcaster: ['trigger', 'isBroadcaster'],
});
/** `regex(text ← from, pattern ← field)` → `if_else(in ← event)`; returns the gate's `then`. */
function matchGate(b: TemplateBuilder, id: string, from: Out, field: string, flags: string, x: number): Out {
  b.node(`${id}_match`, 'regex', x, 420, { flags });
  b.wire(from[0], from[1], `${id}_match`, 'text');
  b.setting(field, `${id}_match`, 'pattern', x - 280, 500);
  b.node(`${id}_gate`, 'if_else', x + 280, 200);
  b.wire('trigger', 'event', `${id}_gate`, 'in');
  b.wire(`${id}_match`, 'matched', `${id}_gate`, 'condition');
  return [`${id}_gate`, 'then'];
}
const noun = (key: string): PreviewToken => ({ t: 'msg', key });

addTrigger({
  type: 'hotkey',
  label: 'Hotkey',
  icon: '⌨',
  provides: [],
  defaults: () => ({ shortcut: { key: '', ctrl: false, shift: false, alt: false, meta: false } }),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    const sc = isObj(src.shortcut) ? src.shortcut : {};
    const shortcut: HotkeyComboSettings = {
      key: strOf(sc.key),
      ctrl: sc.ctrl === true,
      shift: sc.shift === true,
      alt: sc.alt === true,
      meta: sc.meta === true,
    };
    return { ...src, shortcut };
  },
  build(b) {
    b.node('hotkey', 'system_hotkey', 0, 140);
    HOTKEY_COMBO_KEYS.forEach((k, j) => b.setting(`shortcut.${k}`, 'hotkey', k, -300, j * 70));
    return { fire: ['hotkey', 'event'], data: {} };
  },
  preview(s) {
    const combo = formatHotkeyCombo((isObj(s.shortcut) ? s.shortcut : {}) as Partial<HotkeyComboSettings>);
    return [combo ? { t: 'text', text: combo } : noun('preview.noShortcut')];
  },
});

addTrigger({
  type: 'chat_command',
  label: 'Chat command',
  icon: '❗',
  provides: ['user', 'rank', 'text', 'groups'],
  defaultCooldown: DEFAULT_CHAT_COOLDOWN,
  defaults: () => ({ account: '', command: '', aliases: '', argsPattern: '' }),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    const command = strOf(src.command).trim();
    const aliases = strOf(src.aliases);
    return {
      ...src,
      account: strOf(src.account),
      command,
      aliases,
      argsPattern: strOf(src.argsPattern),
      derived: { commandPattern: commandPattern(commandNames(command, aliases)) },
    };
  },
  build(b) {
    chatSource(b, 'overlive_chat_command');
    const matched = matchGate(b, 'command', ['trigger', 'command'], 'derived.commandPattern', 'i', 280);
    // Optional args pattern: an empty pattern skips the check.
    b.node('args_match', 'regex', 840, 420, { flags: 'i' });
    b.wire('trigger', 'args', 'args_match', 'text');
    b.setting('argsPattern', 'args_match', 'pattern', 560, 640);
    b.node('args_optional', 'equals', 840, 600, { b: '' });
    b.setting('argsPattern', 'args_optional', 'a', 0, 0);
    b.node('args_skip', 'if_else', 1120, 200);
    b.wire(matched[0], matched[1], 'args_skip', 'in');
    b.wire('args_optional', 'equal', 'args_skip', 'condition');
    b.node('args_gate', 'if_else', 1400, 320);
    b.wire('args_skip', 'else', 'args_gate', 'in');
    b.wire('args_match', 'matched', 'args_gate', 'condition');
    return {
      fire: [
        ['args_skip', 'then'],
        ['args_gate', 'then'],
      ],
      data: { user: chatUser(), rank: chatRank(), text: ['trigger', 'args'], groups: ['args_match', 'groups'] },
    };
  },
  preview(s) {
    const names = commandNames(s.command, s.aliases);
    return names.length ? names.map((n) => ({ t: 'text' as const, text: `!${n}` })) : [noun('preview.noCommand')];
  },
});

addTrigger({
  type: 'chat_message',
  label: 'Chat message',
  icon: '✱',
  provides: ['user', 'rank', 'text', 'groups', 'payload'],
  defaultCooldown: DEFAULT_CHAT_COOLDOWN,
  defaults: () => ({ account: '', pattern: '' }),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    const pattern = strOf(src.pattern);
    return { ...src, account: strOf(src.account), pattern, derived: { fullPattern: fullTextPattern(pattern) } };
  },
  build(b) {
    chatSource(b, 'overlive_chat_message');
    const matched = matchGate(b, 'pattern', ['trigger', 'text'], 'derived.fullPattern', 'i', 280);
    return {
      fire: matched,
      data: {
        user: chatUser(),
        rank: chatRank(),
        text: ['trigger', 'text'],
        groups: ['pattern_match', 'groups'],
        payload: ['trigger', 'data'],
      },
    };
  },
  preview(s) {
    const p = strOf(s.pattern);
    return [p ? { t: 'text', text: `/${p}/` } : noun('preview.noPattern')];
  },
});

const keywordsPreview = (s: ActionSettings): PreviewToken[] => {
  const words = keywordList(s.keywords);
  return words.length ? [{ t: 'text', text: words.join(', ') }] : [noun('preview.noKeywords')];
};

addTrigger({
  type: 'chat_keyword',
  label: 'Chat keyword',
  icon: '💬',
  provides: ['user', 'rank', 'text', 'payload'],
  defaultCooldown: DEFAULT_CHAT_COOLDOWN,
  defaults: () => ({ account: '', keywords: '' }),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    const keywords = strOf(src.keywords);
    return { ...src, account: strOf(src.account), keywords, derived: { keywordPattern: keywordPattern(keywordList(keywords)) } };
  },
  build(b) {
    chatSource(b, 'overlive_chat_message');
    const matched = matchGate(b, 'keyword', ['trigger', 'text'], 'derived.keywordPattern', KEYWORD_FLAGS, 280);
    return {
      fire: matched,
      data: { user: chatUser(), rank: chatRank(), text: ['trigger', 'text'], payload: ['trigger', 'data'] },
    };
  },
  preview: keywordsPreview,
});

addTrigger({
  type: 'keyword_combo',
  label: 'Keyword combo',
  icon: '🔥',
  provides: ['count'],
  shapeFields: ['mode'],
  defaults: () => ({ mode: 'threshold', account: '', keywords: '', threshold: 5, window: 10, uniqueChatters: true, endMessage: '' }),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    const keywords = strOf(src.keywords);
    const uniqueChatters = boolOf(src.uniqueChatters, true);
    return {
      ...src,
      mode: COMBO_MODES.includes(src.mode as ComboMode) ? src.mode : 'threshold',
      account: strOf(src.account),
      keywords,
      threshold: Math.round(numOf(src.threshold, 5, 1)),
      window: numOf(src.window, 10, 0),
      uniqueChatters,
      endMessage: strOf(src.endMessage),
      derived: {
        keywordPattern: keywordPattern(keywordList(keywords)),
        comboKey: uniqueChatters ? '${user}' : '',
      },
    };
  },
  build(b, shape) {
    chatSource(b, 'overlive_chat_message');
    matchGate(b, 'keyword', ['trigger', 'text'], 'derived.keywordPattern', KEYWORD_FLAGS, 280);
    b.node('combo_key', 'text_format', 560, 600, { fields: ['user'] });
    b.wire('trigger', 'username', 'combo_key', 'user');
    b.setting('derived.comboKey', 'combo_key', 'template', 280, 680);
    b.node('threshold', 'combo_threshold', 840, 0);
    b.wire('keyword_gate', 'then', 'threshold', 'in');
    b.setting('threshold', 'threshold', 'threshold', 560, -100);
    b.setting('window', 'threshold', 'window', 560, -30);
    b.wire('combo_key', 'text', 'threshold', 'key');
    b.node('timeout', 'combo_timeout', 840, 400);
    b.wire('keyword_gate', 'then', 'timeout', 'in');
    b.setting('window', 'timeout', 'timeout', 0, 0);
    b.wire('combo_key', 'text', 'timeout', 'key');
    // "Reached" is remembered graph-locally so the end message goes out only
    // for combos that reached the threshold.
    b.node('this_logic', 'logic_id', 840, 760);
    b.node('reached_set', 'set_variable', 1120, 200, { name: 'comboReached', value: true, persistent: false });
    b.wire('threshold', 'reached', 'reached_set', 'fire');
    b.wire('this_logic', 'id', 'reached_set', 'scope');
    b.node('reached', 'variable', 1120, 700, { name: 'comboReached' });
    b.wire('this_logic', 'id', 'reached', 'scope');
    b.node('end_gate', 'if_else', 1400, 400);
    b.wire('timeout', 'ended', 'end_gate', 'in');
    b.wire('reached', 'value', 'end_gate', 'condition');
    b.node('reached_clear', 'set_variable', 1680, 560, { name: 'comboReached', value: false, persistent: false });
    b.wire('end_gate', 'then', 'reached_clear', 'fire');
    b.wire('this_logic', 'id', 'reached_clear', 'scope');
    b.node('end_text', 'text_format', 1400, 760, { fields: ['count'] });
    b.wire('timeout', 'count', 'end_text', 'count');
    b.setting('endMessage', 'end_text', 'template', 1120, 860);
    b.node('end_send', 'overlive_send_chat', 1680, 400);
    b.wire('end_gate', 'then', 'end_send', 'fire');
    b.wire('end_text', 'text', 'end_send', 'template');
    b.setting('account', 'end_send', 'account', 0, 0);
    const timeout = shape.mode === 'timeout';
    return {
      fire: timeout ? ['end_gate', 'then'] : ['threshold', 'reached'],
      data: { count: timeout ? ['timeout', 'count'] : ['threshold', 'count'] },
    };
  },
  preview(s) {
    const out = keywordsPreview(s);
    out.push({
      t: 'msg',
      key: s.mode === 'timeout' ? 'preview.comboTimeout' : 'preview.combo',
      params: { n: numOf(s.threshold, 5), s: numOf(s.window, 10) },
    });
    if (s.uniqueChatters !== false) out.push(noun('preview.unique'));
    return out;
  },
});

addTrigger({
  type: 'redemption',
  label: 'Redemption',
  icon: '🎁',
  provides: ['user', 'text', 'reward', 'payload'],
  defaults: () => ({ account: '', reward: '', markComplete: false }),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    const reward = strOf(src.reward);
    return {
      ...src,
      account: strOf(src.account),
      reward,
      markComplete: boolOf(src.markComplete, false),
      derived: { rewardPattern: rewardPattern(reward) },
    };
  },
  build(b) {
    chatSource(b, 'overlive_redemption');
    const matched = matchGate(b, 'reward', ['trigger', 'rewardTitle'], 'derived.rewardPattern', 'i', 280);
    return {
      fire: matched,
      data: {
        user: chatUser(),
        text: ['trigger', 'message'],
        reward: ['trigger', 'rewardTitle'],
        payload: ['trigger', 'data'],
      },
      afterRun(tb, fired) {
        // Optional: mark the channel-point redemption complete when the action runs.
        tb.node('complete_gate', 'if_else', 1120, 1300);
        for (const f of fired) tb.wire(f[0], f[1], 'complete_gate', 'in');
        tb.setting('markComplete', 'complete_gate', 'condition', 840, 1380);
        tb.node('complete', 'overlive_redemption_status', 1400, 1300, { status: 'FULFILLED' });
        tb.wire('complete_gate', 'then', 'complete', 'fire');
        tb.wire('trigger', 'rewardId', 'complete', 'rewardId');
        tb.wire('trigger', 'redemptionId', 'complete', 'redemptionId');
        tb.setting('account', 'complete', 'account', 0, 0);
      },
    };
  },
  preview(s) {
    const reward = strOf(s.reward).trim();
    const out: PreviewToken[] = [reward ? { t: 'text', text: reward } : noun('preview.noReward')];
    if (s.markComplete === true) out.push(noun('preview.markComplete'));
    return out;
  },
});

addTrigger({
  type: 'named_trigger',
  label: 'Named trigger',
  icon: '⚡',
  provides: ['text', 'payload'],
  defaults: () => ({ name: '' }),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    return { ...src, name: strOf(src.name).trim() };
  },
  build(b) {
    b.node('trigger', 'on_trigger', 0, 200);
    b.setting('name', 'trigger', 'name', -280, 200);
    return { fire: ['trigger', 'event'], data: { text: ['trigger', 'payload'], payload: ['trigger', 'payload'] } };
  },
  preview(s) {
    const name = strOf(s.name).trim();
    return [name ? { t: 'text', text: name } : noun('preview.noTriggerName')];
  },
});

// ── built-in steps ───────────────────────────────────────────────────────────

/** A response type as a step (same id, same flat settings): a sink fired
 *  by the action, its fields read from the step's settings. */
export function responseStep(type: string, def: ResponseTypeDef): StepTypeDef {
  return {
    type,
    label: type,
    labelKey: def.label ?? `responses.${type}`,
    icon: '▶',
    defaults: () => ({}),
    normalize: (raw) => ({ ...(isObj(raw) ? raw : {}) }),
    build(b, _shape, ctx) {
      b.node('sink', def.nodeKind, 560, 0);
      for (const f of ctx.fire) b.wire(f[0], f[1], 'sink', def.entryPort);
      def.fields.forEach((field, j) => b.setting(field, 'sink', field, 280, j * 70));
    },
    preview: (s) => responsePreview({ ...s, type }),
    form: def.form,
    plugin: def.plugin,
  };
}

/** Every built-in response type is a step. */
for (const [type, def] of Object.entries(RESPONSE_TYPES)) addStep(responseStep(type, def));

/**
 * A step that fires one sink node (plugin API 2): `fire` → `nodeKind.entryPort`,
 * each of `fields` fed from the step's setting of the same name. The label is
 * the plugin's `steps.<type>.label`.
 */
export function sinkStep(
  type: string,
  def: {
    nodeKind: string;
    entryPort?: string;
    fields?: readonly string[];
    form?: readonly FormField[];
    icon?: string;
    defaults?: () => ActionSettings;
    preview?: (settings: ActionSettings) => PreviewToken[];
    defaultTrigger?: string;
  }
): StepTypeDef {
  const fields = def.fields ?? [];
  return {
    type,
    label: type,
    icon: def.icon ?? '▶',
    defaultTrigger: def.defaultTrigger,
    defaults: def.defaults ?? (() => ({})),
    normalize: (raw) => ({ ...(def.defaults?.() ?? {}), ...(isObj(raw) ? raw : {}) }),
    build(b, _shape, ctx) {
      b.node('sink', def.nodeKind, 560, 0);
      for (const f of ctx.fire) b.wire(f[0], f[1], 'sink', def.entryPort ?? 'fire');
      fields.forEach((field, j) => b.setting(field, 'sink', field, 280, j * 70));
    },
    preview: def.preview ?? (() => []),
    form: def.form,
  };
}

/** Placeholders a reply can use, by what the trigger provides. */
export function replyPlaceholders(provides: readonly PayloadField[]): string[] {
  const out: string[] = [];
  if (provides.includes('user')) out.push('user');
  if (provides.includes('text')) out.push('message', 'args');
  if (provides.includes('reward')) out.push('reward');
  if (provides.includes('count')) out.push('combo');
  out.push('count');
  return out;
}

addStep({
  type: 'reply',
  label: 'Reply in chat',
  icon: '💬',
  defaults: () => ({ template: '', account: '' }),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    return { ...src, template: strOf(src.template), account: strOf(src.account) };
  },
  build(b, _shape, ctx) {
    const fields: Record<string, Out | undefined> = {
      user: ctx.data.user?.display,
      message: ctx.data.text,
      args: ctx.data.text,
      reward: ctx.data.reward,
      combo: ctx.data.count,
      count: ctx.counter,
    };
    const present = Object.entries(fields).filter((e): e is [string, Out] => !!e[1]);
    b.node('reply', 'text_format', 280, 140, { fields: present.map(([k]) => k) });
    b.setting('template', 'reply', 'template', 0, 280);
    for (const [k, o] of present) b.wire(o[0], o[1], 'reply', k);
    if (ctx.data.groups) b.wire(ctx.data.groups[0], ctx.data.groups[1], 'reply', 'values');
    // An empty reply sends nothing.
    b.node('send', 'overlive_send_chat', 560, 0);
    for (const f of ctx.fire) b.wire(f[0], f[1], 'send', 'fire');
    b.wire('reply', 'text', 'send', 'template');
    b.setting('account', 'send', 'account', 280, 360);
  },
  preview(s) {
    const r = strOf(s.template).trim();
    return r ? [{ t: 'text', text: `“${r}”` }] : [noun('preview.noReply')];
  },
});

addStep({
  type: 'send_trigger',
  label: 'Send named trigger',
  icon: '⚡',
  inputs: [{ name: 'payload', type: 'record', label: 'input.payload', from: 'payload' }],
  defaults: () => ({ name: '' }),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    return { ...src, name: strOf(src.name).trim() };
  },
  build(b, _shape, ctx) {
    // An empty name sends nothing.
    b.node('emit', 'send_trigger', 280, 0);
    for (const f of ctx.fire) b.wire(f[0], f[1], 'emit', 'fire');
    b.setting('name', 'emit', 'name', 0, 80);
    const p = ctx.inputs.payload;
    if (p && Array.isArray(p)) b.wire(p[0], p[1], 'emit', 'payload');
  },
  preview(s) {
    const name = strOf(s.name).trim();
    return [name ? { t: 'msg', key: 'preview.trigger', params: { name } } : noun('preview.noTriggerName')];
  },
});

// ── built-in presets ─────────────────────────────────────────────────────────

for (const p of [
  { id: 'chat_reply', label: 'Chat command reply', icon: '❗', trigger: { type: 'chat_command' }, steps: [{ type: 'reply' }] },
  { id: 'hotkey_clip', label: 'Hotkey clip', icon: '⌨', trigger: { type: 'hotkey' }, steps: [{ type: 'play_clip' }] },
  { id: 'redemption_sound', label: 'Redemption sound', icon: '🎁', trigger: { type: 'redemption' }, steps: [{ type: 'play_sound' }] },
  { id: 'keyword_clip', label: 'Keyword clip', icon: '💬', trigger: { type: 'chat_keyword' }, steps: [{ type: 'play_clip' }] },
  { id: 'combo_clip', label: 'Keyword combo clip', icon: '🔥', trigger: { type: 'keyword_combo' }, steps: [{ type: 'play_clip' }] },
  { id: 'pattern_reply', label: 'Chat pattern reply', icon: '✱', trigger: { type: 'chat_message' }, steps: [{ type: 'reply' }] },
  { id: 'trigger_clip', label: 'Named trigger clip', icon: '⚡', trigger: { type: 'named_trigger' }, steps: [{ type: 'play_clip' }] },
] satisfies ActionPresetDef[])
  (ACTION_PRESETS as ActionPresetDef[]).push(p);

// ── normalize / shape ────────────────────────────────────────────────────────

function normalizeInputs(def: StepTypeDef, raw: unknown): Record<string, { from: string; value: unknown }> {
  const src = isObj(raw) ? raw : {};
  const out: Record<string, { from: string; value: unknown }> = {};
  for (const input of def.inputs ?? []) {
    const b = isObj(src[input.name]) ? (src[input.name] as Record<string, unknown>) : {};
    const from = typeof b.from === 'string' ? b.from : (input.from ?? '');
    out[input.name] = {
      from: from === '' || INPUT_SOURCES[input.type].includes(from as PayloadField) ? from : '',
      value: b.value ?? '',
    };
  }
  return out;
}

function normalizeStep(raw: unknown): ActionSettings {
  const src = isObj(raw) ? raw : {};
  const def = stepType(src.type);
  if (!def) return { ...src };
  return { ...def.normalize(src), type: def.type, inputs: normalizeInputs(def, src.inputs) };
}

function normalizeTrigger(raw: unknown): ActionSettings | null {
  if (!isObj(raw)) return null;
  const def = triggerType(raw.type);
  if (!def) return { ...raw };
  return { ...def.normalize(raw), type: def.type };
}

/** The steps in order, from the stored keyed map (an array is accepted too). */
export function stepsOf(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (isObj(raw))
    return Object.keys(raw)
      .filter((k) => /^\d+$/.test(k))
      .sort((a, b) => Number(a) - Number(b))
      .map((k) => raw[k]);
  return [];
}

export function normalizeActionSettings(raw: unknown): ActionSettings {
  const src = isObj(raw) ? raw : {};
  const trigger = normalizeTrigger(src.trigger);
  const steps = Object.fromEntries(stepsOf(src.steps).map((st, i) => [String(i), normalizeStep(st)]));
  const o = isObj(src.options) ? src.options : {};
  const counter = normalizeCounter(o.counter);
  const uc = isObj(o.userCooldown) ? o.userCooldown : {};
  return {
    ...src,
    trigger,
    steps,
    stepMode: STEP_MODES.includes(src.stepMode as StepMode) ? src.stepMode : 'all',
    options: {
      minRank: rankOf(o.minRank),
      cooldown: normalizeCooldown(o.cooldown, triggerType(trigger?.type)?.defaultCooldown ?? 0),
      userCooldown: { seconds: numOf(uc.seconds, 0, 0) },
      counter,
    },
    derived: {
      ...counterDerived(counter),
      // Rendered with `id` = the graph id and `user` = the chatter: one
      // cooldown group per action and user.
      userCooldownGroup: '${id}:${user}',
    },
  };
}

function pickPaths(src: ActionSettings, paths: readonly string[] | undefined): ActionSettings {
  const out: ActionSettings = {};
  for (const p of paths ?? []) {
    const segs = p.split('.');
    let from: unknown = src;
    for (const s of segs) from = isObj(from) ? from[s] : undefined;
    if (from === undefined) continue;
    let to = out;
    segs.slice(0, -1).forEach((s) => (to = (isObj(to[s]) ? to[s] : (to[s] = {})) as ActionSettings));
    to[segs[segs.length - 1]!] = from;
  }
  return out;
}

/** The shape projection of normalized settings: what assembly may depend on. */
export function actionShape(norm: ActionSettings): ActionSettings {
  const trigger = isObj(norm.trigger) ? norm.trigger : null;
  const tdef = triggerType(trigger?.type);
  const steps = stepsOf(norm.steps).map((raw) => {
    const s = isObj(raw) ? raw : {};
    const def = stepType(s.type);
    if (!def) return { type: s.type ?? '' };
    const inputs: Record<string, { from: unknown }> = {};
    for (const [k, v] of Object.entries(isObj(s.inputs) ? s.inputs : {})) inputs[k] = { from: isObj(v) ? v.from : '' };
    return { ...pickPaths(s, def.shapeFields), type: def.type, inputs };
  });
  return {
    trigger: trigger ? { ...pickPaths(trigger, tdef?.shapeFields), type: trigger.type ?? '' } : null,
    steps,
    stepMode: norm.stepMode,
  };
}

// ── assembly ─────────────────────────────────────────────────────────────────

function exportData(pb: PartBuilder, d: TriggerData): TriggerData {
  const out: TriggerData = {};
  if (d.user) out.user = { name: pb.export(d.user.name), display: pb.export(d.user.display) };
  if (d.rank) out.rank = { isSub: pb.export(d.rank.isSub), isMod: pb.export(d.rank.isMod), isBroadcaster: pb.export(d.rank.isBroadcaster) };
  for (const k of ['text', 'groups', 'reward', 'count', 'payload'] as const) {
    const o = d[k];
    if (o) out[k] = pb.export(o);
  }
  return out;
}

function resolveInput(
  pb: PartBuilder,
  input: StepInput,
  binding: unknown,
  data: TriggerData,
  provides: readonly PayloadField[],
  y: number
): InputOut {
  const from = isObj(binding) ? strOf(binding.from) : '';
  if (from && provides.includes(from as PayloadField)) {
    if (from === 'user') return input.type === 'user' ? data.user! : data.user!.display;
    const o = data[from as Exclude<PayloadField, 'user' | 'rank'>];
    if (o) return o;
  }
  const fixed = pb.value(`inputs.${input.name}.value`, 0, y);
  return input.type === 'user' ? { name: fixed, display: fixed } : fixed;
}

/** Assemble the graph of a trigger → steps action from its shape projection. */
export function assembleAction(shape: ActionSettings): TemplateGraph {
  const b = new Tpl();
  const trigger = isObj(shape.trigger) ? shape.trigger : null;
  const tdef = triggerType(trigger?.type);
  // No (known) trigger: nothing can fire — the graph stays empty.
  if (!tdef || !trigger) return b.out();
  const tb = new PartBuilder(b, '', 'trigger.', 0, 0);
  const parts = tdef.build(tb, trigger);
  const data = exportData(tb, parts.data);
  let fire: Out[] = (Array.isArray(parts.fire[0]) ? (parts.fire as Out[]) : [parts.fire as Out]).map((o) => tb.export(o));
  const X = 2200;

  // Option gates, in a fixed structure switched by value settings.
  const ob = new PartBuilder(b, 'opt_', 'options.', X, 0);
  if (data.rank) {
    ob.node('rank', 'chat_rank', 0, 420);
    for (const p of ['isSub', 'isMod', 'isBroadcaster'] as const) ob.wire(data.rank[p][0], data.rank[p][1], 'rank', p);
    ob.setting('minRank', 'rank', 'minRank', -280, 560);
    ob.node('rank_gate', 'if_else', 280, 200);
    for (const f of fire) ob.wire(f[0], f[1], 'rank_gate', 'in');
    ob.wire('rank', 'allowed', 'rank_gate', 'condition');
    fire = [ob.export(['rank_gate', 'then'])];
  }
  ob.node('cooldown', 'cooldown', 560, 200);
  for (const f of fire) ob.wire(f[0], f[1], 'cooldown', 'in');
  ob.setting('cooldown.seconds', 'cooldown', 'seconds', 280, 640);
  ob.setting('cooldown.group', 'cooldown', 'group', 280, 710);
  fire = [ob.export(['cooldown', 'out'])];
  ob.node('this_logic', 'logic_id', 560, 860);
  if (data.user) {
    ob.node('user_cd_group', 'text_format', 840, 600, { fields: ['id', 'user'] });
    ob.wire('this_logic', 'id', 'user_cd_group', 'id');
    ob.wire(data.user.name[0], data.user.name[1], 'user_cd_group', 'user');
    b.setting('derived.userCooldownGroup', 'opt_user_cd_group', 'template', X + 560, 760);
    ob.node('user_cd', 'cooldown', 1120, 200);
    for (const f of fire) ob.wire(f[0], f[1], 'user_cd', 'in');
    ob.setting('userCooldown.seconds', 'user_cd', 'seconds', 840, 480);
    ob.wire('user_cd_group', 'text', 'user_cd', 'group');
    fire = [ob.export(['user_cd', 'out'])];
  }
  parts.afterRun?.(tb, fire);

  // Counter: incremented before the steps run, so they can show it.
  ob.node('counter_gate', 'if_else', 1400, 200);
  for (const f of fire) ob.wire(f[0], f[1], 'counter_gate', 'in');
  ob.setting('counter.enabled', 'counter_gate', 'condition', 1120, 780);
  ob.node('counter_scope', 'text_format', 1400, 860, { fields: ['id'] });
  ob.wire('this_logic', 'id', 'counter_scope', 'id');
  b.setting('derived.counterScope', 'opt_counter_scope', 'template', X + 1120, 960);
  ob.node('counter', 'increment_variable', 1680, 420);
  ob.wire('counter_gate', 'then', 'counter', 'fire');
  b.setting('derived.counterName', 'opt_counter', 'name', X + 1400, 560);
  ob.wire('counter_scope', 'text', 'counter', 'scope');
  ob.setting('counter.step', 'counter', 'by', 1400, 640);
  ob.setting('counter.persistent', 'counter', 'persistent', 1400, 710);
  ob.node('count', 'variable', 1680, 760);
  b.setting('derived.counterName', 'opt_count', 'name', 0, 0);
  ob.wire('counter_scope', 'text', 'count', 'scope');
  fire = [ob.export(['counter', 'done']), ob.export(['counter_gate', 'else'])];
  const counter = ob.export(['count', 'value']);

  // Steps: all in order, or one per firing in rotation.
  const steps = stepsOf(shape.steps);
  const SX = X + 2200;
  let fires: (i: number) => Out[] = () => fire;
  if (shape.stepMode === 'cycle' && steps.length > 1) {
    b.node('cycle', 'cycle', SX - 280, 200, { count: steps.length });
    for (const f of fire) b.wire(abs(f)[0], f[1], 'cycle', 'in');
    fires = (i) => [['@cycle', `out${i}`]];
  }
  steps.forEach((raw, i) => {
    const s = isObj(raw) ? raw : {};
    const def = stepType(s.type);
    if (!def) return; // unset / unknown step: its output stays unconnected
    const sb = new PartBuilder(b, `s${i}_`, `steps.${i}.`, SX, i * 700);
    const inputs: Record<string, InputOut> = {};
    (def.inputs ?? []).forEach((input, j) => {
      inputs[input.name] = resolveInput(sb, input, isObj(s.inputs) ? s.inputs[input.name] : undefined, data, tdef.provides, 400 + j * 70);
    });
    def.build(sb, s, { fire: fires(i), data, inputs, counter });
  });
  return b.out();
}

// ── preview ──────────────────────────────────────────────────────────────────

function optionsPreview(norm: ActionSettings, provides: readonly PayloadField[]): PreviewToken[] {
  const o = isObj(norm.options) ? norm.options : {};
  const out: PreviewToken[] = [];
  const rank = rankOf(o.minRank);
  if (provides.includes('rank') && rank !== 'everyone') out.push({ t: 'msg', key: `preview.rank.${rank}` });
  const cd = normalizeCooldown(o.cooldown, 0);
  if (cd.seconds > 0)
    out.push(
      cd.group
        ? { t: 'msg', key: 'preview.cooldownGroup', params: { s: cd.seconds, group: cd.group } }
        : { t: 'msg', key: 'preview.cooldown', params: { s: cd.seconds } }
    );
  const uc = isObj(o.userCooldown) ? numOf(o.userCooldown.seconds, 0) : 0;
  if (provides.includes('user') && uc > 0) out.push({ t: 'msg', key: 'preview.userCooldown', params: { s: uc } });
  const c = normalizeCounter(o.counter);
  if (c.enabled) out.push(c.name ? { t: 'msg', key: 'preview.counter', params: { name: c.name } } : noun('preview.counterOwn'));
  return out;
}

export function previewAction(settings: ActionSettings): ActionPreview {
  const norm = normalizeActionSettings(settings);
  const trigger = isObj(norm.trigger) ? norm.trigger : null;
  const tdef = triggerType(trigger?.type);
  const headline: PreviewToken[] = !trigger
    ? [noun('preview.noTrigger')]
    : tdef
      ? tdef.preview(trigger)
      : [{ t: 'msg', key: 'preview.missingTrigger', params: { type: String(trigger.type ?? '') } }];
  headline.push(...optionsPreview(norm, tdef?.provides ?? []));
  const steps = stepsOf(norm.steps);
  const cycle = norm.stepMode === 'cycle' && steps.length > 1;
  if (cycle) headline.push({ t: 'msg', key: 'preview.cycle', params: { n: steps.length } });
  const lines: PreviewToken[][] = steps.length
    ? steps.map((raw, i) => {
        const s = isObj(raw) ? raw : {};
        const def = stepType(s.type);
        const line = def
          ? def.preview(s)
          : s.type
            ? [{ t: 'msg' as const, key: 'preview.missingStep', params: { type: String(s.type) } }]
            : [noun('preview.noResponse')];
        return cycle ? [{ t: 'msg' as const, key: 'preview.position', params: { n: i + 1 } }, ...line] : line;
      })
    : [[noun('preview.noStep')]];
  return { headline, lines };
}

/** Trigger / step types the settings use that are not registered (their
 *  plugin is missing). An action with any of these does not run. */
export function missingTypes(settings: unknown): { trigger?: string; steps: string[] } {
  const src = isObj(settings) ? settings : {};
  const out: { trigger?: string; steps: string[] } = { steps: [] };
  if (isObj(src.trigger) && src.trigger.type && !triggerType(src.trigger.type)) out.trigger = String(src.trigger.type);
  for (const raw of stepsOf(src.steps))
    if (isObj(raw) && raw.type && !stepType(raw.type)) out.steps.push(String(raw.type));
  return out;
}

/** Required step inputs the current trigger cannot feed and no fixed value fills. */
export function unmetInputs(settings: unknown): { step: number; input: string }[] {
  const norm = normalizeActionSettings(settings);
  const provides = triggerType(isObj(norm.trigger) ? norm.trigger.type : undefined)?.provides ?? [];
  const out: { step: number; input: string }[] = [];
  stepsOf(norm.steps).forEach((raw, i) => {
    const s = isObj(raw) ? raw : {};
    const def = stepType(s.type);
    for (const input of def?.inputs ?? []) {
      if (!input.required) continue;
      const b = isObj(s.inputs) && isObj(s.inputs[input.name]) ? (s.inputs[input.name] as Record<string, unknown>) : {};
      const fromOk = !!b.from && provides.includes(b.from as PayloadField);
      const fixed = b.value !== undefined && b.value !== null && String(b.value).trim() !== '';
      if (!fromOk && !fixed) out.push({ step: i, input: input.name });
    }
  });
  return out;
}

// ── the composed kind ────────────────────────────────────────────────────────

export const composedActionKind: ActionKindDef = {
  kind: ACTION_KIND,
  label: 'Action',
  icon: '⚡',
  fields: [
    { path: 'trigger.type', class: 'shape' },
    { path: 'stepMode', class: 'shape' },
    { path: 'steps.*.type', class: 'shape' },
    { path: 'steps.*.inputs.*.from', class: 'shape' },
  ],
  defaults: () => normalizeActionSettings({ trigger: null, steps: [] }),
  normalize: normalizeActionSettings,
  shape: actionShape,
  build: assembleAction,
  preview: previewAction,
};

// ── creating ─────────────────────────────────────────────────────────────────

/** A fresh trigger of `type` (defaults, then `over`), or null for an unknown type. */
export const triggerDefaults = (type: string, over: ActionSettings = {}): ActionSettings | null => {
  const def = triggerType(type);
  return def ? { ...def.defaults(), ...over, type } : null;
};
/** A fresh step of `type` (defaults, then `over`), or null for an unknown type. */
export const stepDefaults = (type: string, over: ActionSettings = {}): ActionSettings | null => {
  const def = stepType(type);
  return def ? { ...def.defaults(), ...over, type } : null;
};

/** Settings of a new action from a preset. */
export function settingsFromPreset(p: ActionPresetDef): ActionSettings {
  const trigger = p.trigger ? triggerDefaults(String(p.trigger.type), p.trigger) : null;
  const steps = p.steps.map((s) => stepDefaults(String(s.type), s)).filter((s): s is ActionSettings => !!s);
  return normalizeActionSettings({
    trigger,
    steps,
    stepMode: p.stepMode ?? 'all',
    options: { cooldown: { seconds: triggerType(trigger?.type)?.defaultCooldown ?? 0, group: '' }, ...p.options },
  });
}
/** A new action with only a trigger (steps added later). */
export const settingsFromTrigger = (type: string) =>
  normalizeActionSettings({
    trigger: triggerDefaults(type),
    steps: [],
    options: { cooldown: { seconds: triggerType(type)?.defaultCooldown ?? 0, group: '' } },
  });
/** A new action with only a step (trigger chosen later, or the step's default trigger). */
export const settingsFromStep = (type: string) => {
  const def = stepType(type);
  const t = def?.defaultTrigger ? triggerDefaults(def.defaultTrigger) : null;
  return normalizeActionSettings({
    trigger: t,
    steps: [stepDefaults(type)].filter(Boolean),
    options: { cooldown: { seconds: triggerType(t?.type)?.defaultCooldown ?? 0, group: '' } },
  });
};

// ── converting the former kinds ──────────────────────────────────────────────

/** Former kind → plugin-provided converter (plugins register theirs). */
const LEGACY_CONVERTERS = new Map<string, (settings: ActionSettings) => ActionSettings | null>();

/**
 * Settings of the trigger → steps model for an action stored with a former
 * kind (hotkey, chat_command, …). `null`: drop the action (decided: user,
 * 2026-12-04, for `spotify_chat_command`), `undefined`: not a former kind.
 */
export function convertLegacyAction(kind: string, raw: unknown): ActionSettings | null | undefined {
  const s = isObj(raw) ? raw : {};
  const resp = (v: unknown): ActionSettings => (isObj(v) && typeof v.type === 'string' ? { ...v } : {});
  const chatOptions = (cooldownDefault: number) => ({
    minRank: s.minRank,
    cooldown: normalizeCooldown(s.cooldown, cooldownDefault),
    counter: s.counter,
  });
  const reply = (): ActionSettings => ({ type: 'reply', template: strOf(s.reply), account: strOf(s.account) });
  const emit = (): ActionSettings[] => (strOf(s.trigger).trim() ? [{ type: 'send_trigger', name: strOf(s.trigger).trim() }] : []);
  let out: ActionSettings;
  switch (kind) {
    case 'hotkey': {
      const mode = s.mode === 'toggle' ? 2 : s.mode === 'cycle' ? Math.min(8, Math.max(2, Math.floor(numOf(s.positions, 3)))) : 1;
      const responses = isObj(s.responses) ? s.responses : {};
      const steps: ActionSettings[] = [];
      for (let i = 0; i < mode; i++) steps.push(resp(responses[String(i)]));
      out = { trigger: { type: 'hotkey', shortcut: s.shortcut }, steps, stepMode: mode > 1 ? 'cycle' : 'all', options: { cooldown: { seconds: 0, group: '' } } };
      break;
    }
    case 'chat_command':
      out = {
        trigger: { type: 'chat_command', account: s.account, command: s.command, aliases: s.aliases, argsPattern: s.argsPattern },
        steps: [reply()],
        options: chatOptions(DEFAULT_CHAT_COOLDOWN),
      };
      break;
    case 'chat_pattern':
      out = {
        trigger: { type: 'chat_message', account: s.account, pattern: s.pattern },
        steps: [reply()],
        options: chatOptions(DEFAULT_CHAT_COOLDOWN),
      };
      break;
    case 'chat_keyword':
      out = {
        trigger: { type: 'chat_keyword', account: s.account, keywords: s.keywords },
        steps: [resp(s.response), ...emit()],
        options: { cooldown: normalizeCooldown(s.cooldown, DEFAULT_CHAT_COOLDOWN) },
      };
      break;
    case 'keyword_combo':
      out = {
        trigger: {
          type: 'keyword_combo',
          mode: s.mode,
          account: s.account,
          keywords: s.keywords,
          threshold: s.threshold,
          window: s.window,
          uniqueChatters: s.uniqueChatters,
          endMessage: s.endMessage,
        },
        steps: [resp(s.response)],
        options: { cooldown: { seconds: 0, group: '' } },
      };
      break;
    case 'redemption':
      out = {
        trigger: { type: 'redemption', account: s.account, reward: s.reward, markComplete: s.markComplete },
        steps: [resp(s.response), ...(strOf(s.reply).trim() ? [reply()] : []), ...emit()],
        options: { cooldown: { seconds: 0, group: '' }, counter: s.counter },
      };
      break;
    case 'named_trigger':
      out = {
        trigger: { type: 'named_trigger', name: s.name },
        steps: [resp(s.response)],
        options: { cooldown: normalizeCooldown(s.cooldown, 0) },
      };
      break;
    default: {
      const conv = LEGACY_CONVERTERS.get(kind);
      if (!conv) return undefined;
      const r = conv(s);
      return r === null ? null : normalizeActionSettings(r);
    }
  }
  return normalizeActionSettings(out);
}

// ── plugin registration (apiVersion 2) ───────────────────────────────────────

const qualifyTokens = (pluginId: string, line: PreviewToken[]): PreviewToken[] =>
  line.map((t) => (t.t === 'msg' ? { ...t, key: pluginKey(pluginId, t.key) } : t));

function qualifyPart<T extends PartDef>(pluginId: string, def: T): T {
  return {
    ...def,
    form: qualifyForm(pluginId, def.form),
    preview: (s: ActionSettings) => qualifyTokens(pluginId, def.preview(s)),
    plugin: pluginId,
  };
}

export function registerTriggerType(pluginId: string, def: TriggerTypeDef): void {
  checkContributionId(pluginId, def.type, 'trigger type');
  if (TRIGGER_TYPES[def.type]) throw new RegistrationError(`trigger type "${def.type}" already exists`);
  addTrigger(qualifyPart(pluginId, def));
}

export function registerStepType(pluginId: string, def: StepTypeDef): void {
  checkContributionId(pluginId, def.type, 'step type');
  if (STEP_TYPES[def.type]) throw new RegistrationError(`step type "${def.type}" already exists`);
  addStep({
    ...qualifyPart(pluginId, def),
    inputs: def.inputs?.map((i) => ({ ...i, label: pluginKey(pluginId, i.label) })),
  });
}

export function registerActionPreset(pluginId: string, def: ActionPresetDef): void {
  checkContributionId(pluginId, def.id, 'action preset');
  if (ACTION_PRESETS.some((p) => p.id === def.id)) throw new RegistrationError(`action preset "${def.id}" already exists`);
  (ACTION_PRESETS as ActionPresetDef[]).push({ ...def, label: pluginKey(pluginId, def.label), plugin: pluginId });
}

/** A plugin's converter for actions stored with one of its former (apiVersion
 *  1) kinds. Return `null` to drop such an action. */
export function registerLegacyConverter(
  pluginId: string,
  kind: string,
  convert: (settings: ActionSettings) => ActionSettings | null
): void {
  checkContributionId(pluginId, kind, 'legacy kind');
  LEGACY_CONVERTERS.set(kind, convert);
}

/** Remove everything a plugin registered in the model. */
export function unregisterModelContributions(pluginId: string): void {
  for (const [id, d] of Object.entries(TRIGGER_TYPES))
    if (d.plugin === pluginId) delete (TRIGGER_TYPES as Record<string, TriggerTypeDef>)[id];
  for (const [id, d] of Object.entries(STEP_TYPES))
    if (d.plugin === pluginId) delete (STEP_TYPES as Record<string, StepTypeDef>)[id];
  const presets = ACTION_PRESETS as ActionPresetDef[];
  for (let i = presets.length - 1; i >= 0; i--) if (presets[i]!.plugin === pluginId) presets.splice(i, 1);
  for (const k of [...LEGACY_CONVERTERS.keys()]) if (k.startsWith(`${pluginId}_`)) LEGACY_CONVERTERS.delete(k);
}
