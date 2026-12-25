/**
 * The action model: an Action is ONE swappable Trigger → a list of Steps
 * (plan: dev-notes/plans/action-triggers-steps.md; decided: user, 2026-12-04).
 *
 * Every action is stored with the composed kind {@link ACTION_KIND}; its
 * settings hold the trigger, the steps, the step mode and the options:
 *
 *   { trigger: { type, …trigger settings } | null,
 *     steps:   { "0": { type, …step settings, inputs: { <name>: template } }, "1": … },
 *     stepMode: 'all' | 'cycle',
 *     options: { minRank, cooldown, userCooldown, counter },
 *     derived: { … } }
 *
 * The graph is assembled from parts: the trigger part fires and exposes the
 * named fields it declares ({@link TriggerField}); option gates follow (rank
 * when the trigger declares one, the per-user cooldown when it provides
 * `username`); the counter; then each step, with one formatter per input it
 * declares — fed by every trigger field and `count`, rendering the input's
 * template (text) or evaluating its expression (number).
 *
 * Shape vs. value keeps its meaning: the trigger / step types, the step mode
 * and the shape fields a type declares rebuild the graph; everything else,
 * input templates included, is read live through `settings` nodes.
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

// ── placeholders ─────────────────────────────────────────────────────────────
//
// Decided (user, 2026-12-05): step inputs are templates. A trigger declares
// the named fields it provides; a step input is a `${…}` template over those
// fields (text) or an arithmetic expression over them (number). A record
// field is read through dot paths (`${payload.song}`, `${groups.name}`).

/** What a trigger field holds. */
export type TriggerFieldType = 'text' | 'number' | 'record';

/** A named field a trigger provides — a placeholder steps can use. */
export interface TriggerField {
  name: string;
  type: TriggerFieldType;
}

/** The action counter: a placeholder every action provides. */
export const COUNT_FIELD: TriggerField = { name: 'count', type: 'number' };

export interface RankOuts {
  isSub: Out;
  /** Optional: a trigger without it never ranks anyone as VIP. */
  isVip?: Out;
  isMod: Out;
  isBroadcaster: Out;
}

/** What a step input produces: text (a template) or a number (an expression). */
export type StepInputType = 'text' | 'number';
export const STEP_INPUT_TYPES: readonly StepInputType[] = ['text', 'number'];

export interface StepInput {
  name: string;
  type: StepInputType;
  /** The step cannot do its job without it (the editor flags "needs input"). */
  required?: boolean;
  /** i18n key (plugin steps: in the plugin's namespace). */
  label: string;
  /** The template / expression a new step starts with, e.g. `${message}`. */
  default?: string;
  /** `text`: characters a backslash is put before in every placeholder's
   *  value (and before backslashes), e.g. `[]` — the step can then tell the
   *  template's own text from what viewers sent. */
  escape?: string;
}

/** `${name}` / `${record.key.sub}` — the same syntax the renderer resolves. */
const PLACEHOLDER_RE = /\$\{(\w+(?:\.\w+)*)\}/g;

/** The placeholder names a template uses, in order, without duplicates. */
export function templatePlaceholders(template: unknown): string[] {
  if (typeof template !== 'string') return [];
  return [...new Set([...template.matchAll(PLACEHOLDER_RE)].map((m) => m[1]!))];
}

/** Named groups (`(?<name>…)`) of a regex pattern. */
export function patternGroupNames(pattern: unknown): string[] {
  if (typeof pattern !== 'string') return [];
  return [
    ...new Set(
      [...pattern.matchAll(/\(\?<([A-Za-z_]\w*)>/g)].map((m) => m[1]!)
    ),
  ];
}

/** Is a placeholder filled by the trigger: yes, maybe (an unknown key of a
 *  record) or no. */
export type PlaceholderStatus = 'ok' | 'maybe' | 'missing';

// ── builders ─────────────────────────────────────────────────────────────────

/**
 * The builder a trigger or step part gets. Node ids are local to the part
 * (prefixed in the graph); settings fields are relative to the part's
 * settings (`trigger.`, `steps.<i>.`). Outputs handed IN from elsewhere (the
 * trigger's data, the fire signal) are absolute and start with `@` — `wire`
 * accepts both.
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
  /** Feed a settings field of this part into `to.toPort`. */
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
  node(
    id: string,
    kind: string,
    x: number,
    y: number,
    defaultConfig?: Record<string, unknown>
  ): string {
    this.local.add(id);
    this.b.node(
      this.idPrefix + id,
      kind,
      x + this.dx,
      y + this.dy,
      defaultConfig
    );
    return id;
  }
  wire(
    fromNodeId: string,
    fromPort: string,
    toNodeId: string,
    toPort: string
  ): void {
    this.b.wire(this.ref(fromNodeId), fromPort, this.ref(toNodeId), toPort);
  }
  setting(
    field: string,
    to: string,
    toPort: string,
    x: number,
    y: number
  ): void {
    this.b.setting(
      this.fieldPrefix + field,
      this.ref(to),
      toPort,
      x + this.dx,
      y + this.dy
    );
  }
  value(field: string, x: number, y: number): Out {
    const [id, port] = this.b.value(
      this.fieldPrefix + field,
      x + this.dx,
      y + this.dy
    );
    return [`@${id}`, port];
  }
}

const abs = (o: Out): Out => [
  o[0].startsWith('@') ? o[0].slice(1) : o[0],
  o[1],
];

// ── type definitions ─────────────────────────────────────────────────────────

export interface TriggerParts {
  /** Fires when the trigger matched (several outputs = any of them). */
  fire: Out | Out[];
  /** The output of each declared field, by name. */
  fields: Record<string, Out>;
  /** The chatter's rank, when the trigger declares `rank`. */
  rank?: RankOuts;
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
  /** Category in the action drawer and the list's grouping: one of
   *  {@link BUILTIN_CATEGORIES}, or a plugin's own id (translated from its
   *  `categories.<id>` key). A plugin type without one is in its plugin's
   *  category. */
  category?: string;
  /** Set on registration. */
  plugin?: string;
}

export interface TriggerTypeDef extends PartDef {
  /** The placeholders it provides. `username` (the chatter's login name)
   *  also enables the per-user cooldown option. */
  fields: readonly TriggerField[];
  /** Provides the chatter's rank: enables the minimum-rank option. */
  rank?: boolean;
  /** The keys a record field is known to hold for these settings (e.g. the
   *  named groups of a pattern); a record without an entry may hold any key. */
  recordKeys?(settings: ActionSettings): Record<string, readonly string[]>;
  /** Cooldown (seconds) a new action with this trigger starts with. */
  defaultCooldown?: number;
  build(b: TemplateBuilder, shape: ActionSettings): TriggerParts;
}

export interface StepContext {
  fire: Out[];
  /** Each declared input, rendered from its template / expression. */
  inputs: Record<string, Out>;
  /** The trigger's field outputs, by name (only the ones it provides). */
  fields: Record<string, Out>;
  /** The action counter's current value (after this run's increment). */
  counter: Out;
  /**
   * A formatter fed by every placeholder, reading its template from the
   * step's setting `field`: `text` renders a template, `number` evaluates
   * an expression, `record` renders rows of `{ key, value }` templates (its
   * `base` / `forward` ports merge the rows over a record).
   */
  format(field: string, as: FormatAs, x: number, y: number): Out;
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
  /** As a part's; defaults to its first step's category. */
  category?: string;
  plugin?: string;
}

export type StepMode = 'all' | 'cycle';
export const STEP_MODES: readonly StepMode[] = ['all', 'cycle'];

// ── categories ───────────────────────────────────────────────────────────────

/** Built-in categories, in display order; `other` collects built-ins without
 *  one. Labels: `actions:categories.<id>`. */
export const BUILTIN_CATEGORIES = [
  'chat',
  'stream',
  'input',
  'automation',
  'animation',
  'avatar',
  'media',
  'scene',
] as const;
const BUILTIN_CATEGORY_SET: ReadonlySet<string> = new Set(BUILTIN_CATEGORIES);

/** A resolved category: a built-in id (`chat`, …, `other`), a plugin's own
 *  category (`plugin:<pluginId>`), or one a plugin named
 *  (`plugin:<pluginId>:<id>`). */
export function categoryOf(
  def: { category?: string; plugin?: string } | undefined
): string {
  if (!def) return 'other';
  if (def.category && BUILTIN_CATEGORY_SET.has(def.category))
    return def.category;
  if (def.plugin)
    return def.category
      ? `plugin:${def.plugin}:${def.category}`
      : `plugin:${def.plugin}`;
  return 'other';
}

/** A preset's category: its own, else its first step's. */
export function presetCategory(p: ActionPresetDef): string {
  if (p.category) return categoryOf(p);
  const first = p.steps[0];
  const step = first ? stepType(first.type) : undefined;
  return step ? categoryOf(step) : categoryOf(p);
}

/** Display order of categories: built-ins, then plugins' (by id), `other` last. */
export function compareCategories(a: string, b: string): number {
  const rank = (c: string) => {
    const i = (BUILTIN_CATEGORIES as readonly string[]).indexOf(c);
    return i >= 0 ? i : c === 'other' ? 1e6 : 1e3;
  };
  return rank(a) - rank(b) || a.localeCompare(b);
}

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
/** Fields every chat-based trigger provides. */
const CHAT_FIELDS: readonly TriggerField[] = [
  { name: 'user', type: 'text' },
  { name: 'username', type: 'text' },
  { name: 'message', type: 'text' },
];
const chatFields = (message: Out): Record<string, Out> => ({
  user: ['trigger', 'displayName'],
  username: ['trigger', 'username'],
  message,
});
const chatRank = (): RankOuts => ({
  isSub: ['trigger', 'isSub'],
  isVip: ['trigger', 'isVip'],
  isMod: ['trigger', 'isMod'],
  isBroadcaster: ['trigger', 'isBroadcaster'],
});
/** `regex(text ← from, pattern ← field)` → `if_else(in ← event)`; returns the gate's `then`. */
function matchGate(
  b: TemplateBuilder,
  id: string,
  from: Out,
  field: string,
  flags: string,
  x: number
): Out {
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
  category: 'input',
  label: 'Hotkey',
  icon: '⌨',
  fields: [],
  defaults: () => ({
    shortcut: { key: '', ctrl: false, shift: false, alt: false, meta: false },
  }),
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
    HOTKEY_COMBO_KEYS.forEach((k, j) =>
      b.setting(`shortcut.${k}`, 'hotkey', k, -300, j * 70)
    );
    return { fire: ['hotkey', 'event'], fields: {} };
  },
  preview(s) {
    const combo = formatHotkeyCombo(
      (isObj(s.shortcut) ? s.shortcut : {}) as Partial<HotkeyComboSettings>
    );
    return [combo ? { t: 'text', text: combo } : noun('preview.noShortcut')];
  },
});

addTrigger({
  type: 'chat_command',
  category: 'chat',
  label: 'Chat command',
  icon: '❗',
  fields: [
    ...CHAT_FIELDS,
    { name: 'args', type: 'text' },
    { name: 'groups', type: 'record' },
  ],
  rank: true,
  recordKeys: (s) => ({ groups: patternGroupNames(s.argsPattern) }),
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
      derived: {
        commandPattern: commandPattern(commandNames(command, aliases)),
      },
    };
  },
  build(b) {
    chatSource(b, 'overlive_chat_command');
    const matched = matchGate(
      b,
      'command',
      ['trigger', 'command'],
      'derived.commandPattern',
      'i',
      280
    );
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
      fields: {
        ...chatFields(['trigger', 'args']),
        args: ['trigger', 'args'],
        groups: ['args_match', 'groups'],
      },
      rank: chatRank(),
    };
  },
  preview(s) {
    const names = commandNames(s.command, s.aliases);
    return names.length
      ? names.map((n) => ({ t: 'text' as const, text: `!${n}` }))
      : [noun('preview.noCommand')];
  },
});

addTrigger({
  type: 'chat_message',
  category: 'chat',
  label: 'Chat message',
  icon: '✱',
  fields: [
    ...CHAT_FIELDS,
    { name: 'groups', type: 'record' },
    { name: 'payload', type: 'record' },
  ],
  rank: true,
  recordKeys: (s) => ({ groups: patternGroupNames(s.pattern) }),
  defaultCooldown: DEFAULT_CHAT_COOLDOWN,
  defaults: () => ({ account: '', pattern: '' }),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    const pattern = strOf(src.pattern);
    return {
      ...src,
      account: strOf(src.account),
      pattern,
      derived: { fullPattern: fullTextPattern(pattern) },
    };
  },
  build(b) {
    chatSource(b, 'overlive_chat_message');
    const matched = matchGate(
      b,
      'pattern',
      ['trigger', 'text'],
      'derived.fullPattern',
      'i',
      280
    );
    return {
      fire: matched,
      fields: {
        ...chatFields(['trigger', 'text']),
        groups: ['pattern_match', 'groups'],
        payload: ['trigger', 'data'],
      },
      rank: chatRank(),
    };
  },
  preview(s) {
    const p = strOf(s.pattern);
    return [p ? { t: 'text', text: `/${p}/` } : noun('preview.noPattern')];
  },
});

const keywordsPreview = (s: ActionSettings): PreviewToken[] => {
  const words = keywordList(s.keywords);
  return words.length
    ? [{ t: 'text', text: words.join(', ') }]
    : [noun('preview.noKeywords')];
};

addTrigger({
  type: 'chat_keyword',
  category: 'chat',
  label: 'Chat keyword',
  icon: '💬',
  fields: [...CHAT_FIELDS, { name: 'payload', type: 'record' }],
  rank: true,
  defaultCooldown: DEFAULT_CHAT_COOLDOWN,
  defaults: () => ({ account: '', keywords: '' }),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    const keywords = strOf(src.keywords);
    return {
      ...src,
      account: strOf(src.account),
      keywords,
      derived: { keywordPattern: keywordPattern(keywordList(keywords)) },
    };
  },
  build(b) {
    chatSource(b, 'overlive_chat_message');
    const matched = matchGate(
      b,
      'keyword',
      ['trigger', 'text'],
      'derived.keywordPattern',
      KEYWORD_FLAGS,
      280
    );
    return {
      fire: matched,
      fields: {
        ...chatFields(['trigger', 'text']),
        payload: ['trigger', 'data'],
      },
      rank: chatRank(),
    };
  },
  preview: keywordsPreview,
});

addTrigger({
  type: 'keyword_combo',
  category: 'chat',
  label: 'Keyword combo',
  icon: '🔥',
  fields: [{ name: 'combo', type: 'number' }],
  shapeFields: ['mode'],
  defaults: () => ({
    mode: 'threshold',
    account: '',
    keywords: '',
    threshold: 5,
    window: 10,
    uniqueChatters: true,
    endMessage: '',
  }),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    const keywords = strOf(src.keywords);
    const uniqueChatters = boolOf(src.uniqueChatters, true);
    return {
      ...src,
      mode: COMBO_MODES.includes(src.mode as ComboMode)
        ? src.mode
        : 'threshold',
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
    matchGate(
      b,
      'keyword',
      ['trigger', 'text'],
      'derived.keywordPattern',
      KEYWORD_FLAGS,
      280
    );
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
    b.node('reached_set', 'set_variable', 1120, 200, {
      name: 'comboReached',
      value: true,
      persistent: false,
    });
    b.wire('threshold', 'reached', 'reached_set', 'fire');
    b.wire('this_logic', 'id', 'reached_set', 'scope');
    b.node('reached', 'variable', 1120, 700, { name: 'comboReached' });
    b.wire('this_logic', 'id', 'reached', 'scope');
    b.node('end_gate', 'if_else', 1400, 400);
    b.wire('timeout', 'ended', 'end_gate', 'in');
    b.wire('reached', 'value', 'end_gate', 'condition');
    b.node('reached_clear', 'set_variable', 1680, 560, {
      name: 'comboReached',
      value: false,
      persistent: false,
    });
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
      fields: {
        combo: timeout ? ['timeout', 'count'] : ['threshold', 'count'],
      },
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
  category: 'stream',
  label: 'Redemption',
  icon: '🎁',
  fields: [
    ...CHAT_FIELDS,
    { name: 'reward', type: 'text' },
    { name: 'payload', type: 'record' },
  ],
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
    const matched = matchGate(
      b,
      'reward',
      ['trigger', 'rewardTitle'],
      'derived.rewardPattern',
      'i',
      280
    );
    return {
      fire: matched,
      fields: {
        ...chatFields(['trigger', 'message']),
        reward: ['trigger', 'rewardTitle'],
        payload: ['trigger', 'data'],
      },
      afterRun(tb, fired) {
        // Optional: mark the channel-point redemption complete when the action runs.
        tb.node('complete_gate', 'if_else', 1120, 1300);
        for (const f of fired) tb.wire(f[0], f[1], 'complete_gate', 'in');
        tb.setting('markComplete', 'complete_gate', 'condition', 840, 1380);
        tb.node('complete', 'overlive_redemption_status', 1400, 1300, {
          status: 'FULFILLED',
        });
        tb.wire('complete_gate', 'then', 'complete', 'fire');
        tb.wire('trigger', 'rewardId', 'complete', 'rewardId');
        tb.wire('trigger', 'redemptionId', 'complete', 'redemptionId');
        tb.setting('account', 'complete', 'account', 0, 0);
      },
    };
  },
  preview(s) {
    const reward = strOf(s.reward).trim();
    const out: PreviewToken[] = [
      reward ? { t: 'text', text: reward } : noun('preview.noReward'),
    ];
    if (s.markComplete === true) out.push(noun('preview.markComplete'));
    return out;
  },
});

addTrigger({
  type: 'raid',
  category: 'stream',
  label: 'Incoming raid',
  icon: '🚀',
  fields: [
    { name: 'user', type: 'text' },
    { name: 'username', type: 'text' },
    { name: 'userId', type: 'text' },
    { name: 'viewers', type: 'number' },
  ],
  defaults: () => ({ account: '' }),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    return { ...src, account: strOf(src.account) };
  },
  build(b) {
    chatSource(b, 'overlive_raid');
    return {
      fire: ['trigger', 'event'],
      fields: {
        user: ['trigger', 'fromDisplayName'],
        username: ['trigger', 'fromUsername'],
        userId: ['trigger', 'fromUserId'],
        viewers: ['trigger', 'viewerCount'],
      },
    };
  },
  preview: () => [noun('preview.anyRaid')],
});

addTrigger({
  type: 'named_trigger',
  category: 'automation',
  label: 'Named trigger',
  icon: '⚡',
  fields: [{ name: 'payload', type: 'record' }],
  defaults: () => ({ name: '' }),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    return { ...src, name: strOf(src.name).trim() };
  },
  build(b) {
    b.node('trigger', 'on_trigger', 0, 200);
    b.setting('name', 'trigger', 'name', -280, 200);
    return {
      fire: ['trigger', 'event'],
      fields: { payload: ['trigger', 'payload'] },
    };
  },
  preview(s) {
    const name = strOf(s.name).trim();
    return [name ? { t: 'text', text: name } : noun('preview.noTriggerName')];
  },
});

// ── built-in steps ───────────────────────────────────────────────────────────

const RESPONSE_CATEGORIES: Record<string, string> = {
  play_clip: 'animation',
  spawn_clip: 'animation',
  play_sound: 'media',
  play_video: 'media',
  control_media: 'media',
  set_expression: 'avatar',
  set_property: 'scene',
  set_layer_property: 'scene',
  set_behavior_enabled: 'scene',
};

/** A response type as a step (same id, same flat settings): a sink fired
 *  by the action, its fields read from the step's settings. */
export function responseStep(type: string, def: ResponseTypeDef): StepTypeDef {
  return {
    type,
    label: type,
    labelKey: def.label ?? `responses.${type}`,
    icon: '▶',
    category: RESPONSE_CATEGORIES[type],
    defaults: () => ({}),
    normalize: (raw) => ({ ...(isObj(raw) ? raw : {}) }),
    build(b, _shape, ctx) {
      b.node('sink', def.nodeKind, 560, 0);
      for (const f of ctx.fire) b.wire(f[0], f[1], 'sink', def.entryPort);
      def.fields.forEach((field, j) =>
        b.setting(field, 'sink', field, 280, j * 70)
      );
    },
    preview: (s) => responsePreview({ ...s, type }),
    form: def.form,
    plugin: def.plugin,
  };
}

/** Every built-in response type is a step. */
for (const [type, def] of Object.entries(RESPONSE_TYPES))
  addStep(responseStep(type, def));

/**
 * A step that fires one sink node (plugin API 2): `fire` → `nodeKind.entryPort`,
 * each of `fields` fed from the step's setting of the same name, each of
 * `inputs` (templates over the trigger's placeholders) into the port of its
 * name. The label is the plugin's `steps.<type>.label`.
 */
export function sinkStep(
  type: string,
  def: {
    nodeKind: string;
    entryPort?: string;
    fields?: readonly string[];
    /** Template inputs, each fed into the sink's port of the same name. */
    inputs?: readonly StepInput[];
    form?: readonly FormField[];
    icon?: string;
    category?: string;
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
    category: def.category,
    inputs: def.inputs,
    defaultTrigger: def.defaultTrigger,
    defaults: def.defaults ?? (() => ({})),
    normalize: (raw) => ({
      ...(def.defaults?.() ?? {}),
      ...(isObj(raw) ? raw : {}),
    }),
    build(b, _shape, ctx) {
      b.node('sink', def.nodeKind, 560, 0);
      for (const f of ctx.fire)
        b.wire(f[0], f[1], 'sink', def.entryPort ?? 'fire');
      fields.forEach((field, j) =>
        b.setting(field, 'sink', field, 280, j * 70)
      );
      for (const [name, o] of Object.entries(ctx.inputs))
        b.wire(o[0], o[1], 'sink', name);
    },
    preview: def.preview ?? (() => []),
    form: def.form,
  };
}

addStep({
  type: 'reply',
  category: 'chat',
  label: 'Reply in chat',
  icon: '💬',
  inputs: [
    {
      name: 'text',
      type: 'text',
      required: true,
      label: 'input.reply',
      default: '',
    },
  ],
  defaults: () => ({ account: '' }),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    return { ...src, account: strOf(src.account) };
  },
  build(b, _shape, ctx) {
    // An empty reply sends nothing.
    b.node('send', 'overlive_send_chat', 560, 0);
    for (const f of ctx.fire) b.wire(f[0], f[1], 'send', 'fire');
    b.wire(ctx.inputs.text![0], ctx.inputs.text![1], 'send', 'template');
    b.setting('account', 'send', 'account', 280, 360);
  },
  preview(s) {
    const r = strOf(isObj(s.inputs) ? s.inputs.text : '').trim();
    return r ? [{ t: 'text', text: `“${r}”` }] : [noun('preview.noReply')];
  },
});

/** The longest a queued shoutout may wait, in minutes (Twitch allows the
 *  same channel once an hour). */
export const SHOUTOUT_MAX_WAIT_LIMIT = 120;

addStep({
  type: 'shoutout',
  category: 'chat',
  label: 'Shoutout',
  icon: '📣',
  defaultTrigger: 'raid',
  inputs: [
    {
      name: 'user',
      type: 'text',
      required: true,
      label: 'input.shoutoutUser',
      default: '${username}',
    },
  ],
  defaults: () => ({ account: '', queue: true, maxWait: 30 }),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    return {
      ...src,
      account: strOf(src.account),
      queue: boolOf(src.queue, true),
      maxWait: numOf(src.maxWait, 30, 0, SHOUTOUT_MAX_WAIT_LIMIT),
    };
  },
  build(b, _shape, ctx) {
    // An empty channel name sends nothing. With `queue` on, a shoutout
    // Twitch refuses as too soon waits for the next allowed time (see
    // backend overlive/shoutoutQueue.ts).
    b.node('shout', 'overlive_shoutout_user', 560, 0);
    for (const f of ctx.fire) b.wire(f[0], f[1], 'shout', 'fire');
    b.wire(ctx.inputs.user![0], ctx.inputs.user![1], 'shout', 'user');
    b.setting('account', 'shout', 'account', 280, 360);
    b.setting('queue', 'shout', 'queue', 280, 430);
    b.setting('maxWait', 'shout', 'maxWait', 280, 500);
  },
  preview(s) {
    const u = strOf(isObj(s.inputs) ? s.inputs.user : '').trim();
    const out: PreviewToken[] = [
      u ? { t: 'text', text: u } : noun('preview.noShoutoutUser'),
    ];
    if (s.queue !== false) out.push(noun('preview.shoutoutQueued'));
    return out;
  },
});

/** One payload row of "Send named trigger": a key and its template. */
export interface PayloadRow {
  key: string;
  value: string;
}
function normalizeRows(raw: unknown): PayloadRow[] {
  return (Array.isArray(raw) ? raw : [])
    .filter(isObj)
    .map((r) => ({ key: strOf(r.key).trim(), value: strOf(r.value) }));
}

addStep({
  type: 'send_trigger',
  category: 'automation',
  label: 'Send named trigger',
  icon: '⚡',
  defaults: () => ({ name: '', forward: true, payload: [] }),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    return {
      ...src,
      name: strOf(src.name).trim(),
      forward: boolOf(src.forward, true),
      payload: normalizeRows(src.payload),
    };
  },
  build(b, _shape, ctx) {
    // An empty name sends nothing. The payload: the rows (key → template),
    // over the received payload when `forward` is on.
    b.node('emit', 'send_trigger', 560, 0);
    for (const f of ctx.fire) b.wire(f[0], f[1], 'emit', 'fire');
    b.setting('name', 'emit', 'name', 280, 80);
    const record = ctx.format('payload', 'record', 280, 220);
    b.wire(record[0], record[1], 'emit', 'payload');
    const base = ctx.fields.payload;
    if (base) b.wire(base[0], base[1], record[0], 'base');
    b.setting('forward', record[0], 'forward', 0, 300);
  },
  preview(s) {
    const name = strOf(s.name).trim();
    return [
      name
        ? { t: 'msg', key: 'preview.trigger', params: { name } }
        : noun('preview.noTriggerName'),
    ];
  },
});

// ── built-in presets ─────────────────────────────────────────────────────────

for (const p of [
  {
    id: 'chat_reply',
    label: 'Chat command reply',
    icon: '❗',
    trigger: { type: 'chat_command' },
    steps: [{ type: 'reply' }],
  },
  {
    id: 'hotkey_clip',
    label: 'Hotkey clip',
    icon: '⌨',
    trigger: { type: 'hotkey' },
    steps: [{ type: 'play_clip' }],
  },
  {
    id: 'redemption_sound',
    label: 'Redemption sound',
    icon: '🎁',
    trigger: { type: 'redemption' },
    steps: [{ type: 'play_sound' }],
  },
  {
    id: 'keyword_clip',
    label: 'Keyword clip',
    icon: '💬',
    trigger: { type: 'chat_keyword' },
    steps: [{ type: 'play_clip' }],
  },
  {
    id: 'combo_clip',
    label: 'Keyword combo clip',
    icon: '🔥',
    trigger: { type: 'keyword_combo' },
    steps: [{ type: 'play_clip' }],
  },
  {
    id: 'pattern_reply',
    label: 'Chat pattern reply',
    icon: '✱',
    trigger: { type: 'chat_message' },
    steps: [{ type: 'reply' }],
  },
  {
    id: 'raid_shoutout',
    label: 'Raid shoutout',
    icon: '🚀',
    trigger: { type: 'raid' },
    steps: [{ type: 'shoutout' }],
    category: 'stream',
  },
  {
    id: 'trigger_clip',
    label: 'Named trigger clip',
    icon: '⚡',
    trigger: { type: 'named_trigger' },
    steps: [{ type: 'play_clip' }],
  },
] satisfies ActionPresetDef[])
  (ACTION_PRESETS as ActionPresetDef[]).push(p);

// ── normalize / shape ────────────────────────────────────────────────────────

/** A binding of the former source / fixed-value form, as a template. */
const LEGACY_SOURCES: Record<string, string> = {
  text: '${message}',
  user: '${user}',
  reward: '${reward}',
  count: '${combo}',
};

function normalizeInputs(
  def: StepTypeDef,
  raw: unknown
): Record<string, string> {
  const src = isObj(raw) ? raw : {};
  const out: Record<string, string> = {};
  for (const input of def.inputs ?? []) {
    const v = src[input.name];
    if (typeof v === 'string') out[input.name] = v;
    else if (typeof v === 'number' && Number.isFinite(v))
      out[input.name] = String(v);
    else if (isObj(v)) {
      // Former `{ from, value }` binding (phase 1–4 drafts).
      const from = LEGACY_SOURCES[strOf(v.from)];
      out[input.name] =
        from ??
        (v.value === undefined || v.value === null ? '' : String(v.value));
    } else out[input.name] = input.default ?? '';
  }
  return out;
}

/** Names a template can use with this trigger: its fields and `count`. */
function knownNames(tdef: TriggerTypeDef | undefined): Set<string> {
  return new Set([
    ...(tdef?.fields ?? []).map((f) => f.name),
    COUNT_FIELD.name,
  ]);
}

/** The former reply placeholders: a named group was a bare `${name}`; it is
 *  `${groups.name}` now. Names the trigger provides stay as they are. */
function qualifyGroups(
  template: string,
  tdef: TriggerTypeDef | undefined
): string {
  if (!tdef?.fields.some((f) => f.name === 'groups')) return template;
  const known = knownNames(tdef);
  return template.replace(PLACEHOLDER_RE, (m, name: string) =>
    name.includes('.') || known.has(name) ? m : '${groups.' + name + '}'
  );
}

/** Former stored forms of built-in steps, brought to the current one. */
function migrateStep(
  src: ActionSettings,
  tdef: TriggerTypeDef | undefined
): ActionSettings {
  if (src.type === 'reply' && typeof src.template === 'string') {
    const { template, ...rest } = src;
    const inputs = isObj(rest.inputs) ? rest.inputs : {};
    return {
      ...rest,
      inputs: { ...inputs, text: inputs.text ?? qualifyGroups(template, tdef) },
    };
  }
  if (
    src.type === 'send_trigger' &&
    isObj(src.inputs) &&
    isObj(src.inputs.payload) &&
    src.forward === undefined
  ) {
    const { inputs, ...rest } = src;
    return {
      ...rest,
      forward: (inputs.payload as Record<string, unknown>).from === 'payload',
    };
  }
  return src;
}

function normalizeStep(
  raw: unknown,
  tdef: TriggerTypeDef | undefined
): ActionSettings {
  const src = migrateStep(isObj(raw) ? raw : {}, tdef);
  const def = stepType(src.type);
  if (!def) return { ...src };
  const norm = def.normalize(src);
  if (!def.inputs?.length) {
    const { inputs: _drop, ...rest } = norm;
    return { ...rest, type: def.type };
  }
  return { ...norm, type: def.type, inputs: normalizeInputs(def, norm.inputs) };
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
  const tdef = triggerType(trigger?.type);
  const steps = Object.fromEntries(
    stepsOf(src.steps).map((st, i) => [String(i), normalizeStep(st, tdef)])
  );
  const o = isObj(src.options) ? src.options : {};
  const counter = normalizeCounter(o.counter);
  const uc = isObj(o.userCooldown) ? o.userCooldown : {};
  return {
    ...src,
    trigger,
    steps,
    stepMode: STEP_MODES.includes(src.stepMode as StepMode)
      ? src.stepMode
      : 'all',
    options: {
      minRank: rankOf(o.minRank),
      cooldown: normalizeCooldown(
        o.cooldown,
        triggerType(trigger?.type)?.defaultCooldown ?? 0
      ),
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

function pickPaths(
  src: ActionSettings,
  paths: readonly string[] | undefined
): ActionSettings {
  const out: ActionSettings = {};
  for (const p of paths ?? []) {
    const segs = p.split('.');
    let from: unknown = src;
    for (const s of segs) from = isObj(from) ? from[s] : undefined;
    if (from === undefined) continue;
    let to = out;
    segs
      .slice(0, -1)
      .forEach(
        (s) => (to = (isObj(to[s]) ? to[s] : (to[s] = {})) as ActionSettings)
      );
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
    return { ...pickPaths(s, def.shapeFields), type: def.type };
  });
  return {
    trigger: trigger
      ? { ...pickPaths(trigger, tdef?.shapeFields), type: trigger.type ?? '' }
      : null,
    steps,
    stepMode: norm.stepMode,
  };
}

// ── assembly ─────────────────────────────────────────────────────────────────

/** The formatter node kind of each input type (and of payload rows). */
const FORMAT_KINDS = {
  text: 'text_format',
  number: 'format_number',
  record: 'format_record',
} as const;
export type FormatAs = keyof typeof FORMAT_KINDS;

/** Assemble the graph of a trigger → steps action from its shape projection. */
export function assembleAction(shape: ActionSettings): TemplateGraph {
  const b = new Tpl();
  const trigger = isObj(shape.trigger) ? shape.trigger : null;
  const tdef = triggerType(trigger?.type);
  // No (known) trigger: nothing can fire — the graph stays empty.
  if (!tdef || !trigger) return b.out();
  const tb = new PartBuilder(b, '', 'trigger.', 0, 0);
  const parts = tdef.build(tb, trigger);
  const fields: Record<string, Out> = {};
  for (const f of tdef.fields) {
    const o = parts.fields[f.name];
    if (o) fields[f.name] = tb.export(o);
  }
  const rank = tdef.rank && parts.rank ? parts.rank : undefined;
  let fire: Out[] = (
    Array.isArray(parts.fire[0]) ? (parts.fire as Out[]) : [parts.fire as Out]
  ).map((o) => tb.export(o));
  const X = 2200;

  // Option gates, in a fixed structure switched by value settings.
  const ob = new PartBuilder(b, 'opt_', 'options.', X, 0);
  if (rank) {
    ob.node('rank', 'chat_rank', 0, 420);
    for (const p of ['isSub', 'isVip', 'isMod', 'isBroadcaster'] as const) {
      const out = rank[p];
      if (!out) continue;
      const o = tb.export(out);
      ob.wire(o[0], o[1], 'rank', p);
    }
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
  if (fields.username) {
    ob.node('user_cd_group', 'text_format', 840, 600, {
      fields: ['id', 'user'],
    });
    ob.wire('this_logic', 'id', 'user_cd_group', 'id');
    ob.wire(fields.username[0], fields.username[1], 'user_cd_group', 'user');
    b.setting(
      'derived.userCooldownGroup',
      'opt_user_cd_group',
      'template',
      X + 560,
      760
    );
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
  ob.node('counter_scope', 'text_format', 1400, 860, {
    fields: ['id', 'user'],
  });
  ob.wire('this_logic', 'id', 'counter_scope', 'id');
  if (fields.username)
    ob.wire(fields.username[0], fields.username[1], 'counter_scope', 'user');
  b.setting(
    'derived.counterScope',
    'opt_counter_scope',
    'template',
    X + 1120,
    960
  );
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
    // A formatter fed by every placeholder, its template read live from the
    // step's setting — editing a template never rebuilds the graph.
    const names = [...Object.keys(fields), COUNT_FIELD.name];
    let n = 0;
    const format = (
      field: string,
      as: FormatAs,
      x: number,
      y: number,
      escape?: string
    ): Out => {
      const id = sb.node(`fmt${n++}`, FORMAT_KINDS[as], x, y, {
        fields: names,
        ...(escape && as === 'text' ? { escape } : {}),
      });
      for (const [k, o] of Object.entries(fields)) sb.wire(o[0], o[1], id, k);
      sb.wire(counter[0], counter[1], id, COUNT_FIELD.name);
      sb.setting(
        field,
        id,
        as === 'record' ? 'templates' : 'template',
        x - 280,
        y
      );
      return [
        id,
        as === 'number' ? 'value' : as === 'record' ? 'record' : 'text',
      ];
    };
    const inputs: Record<string, Out> = {};
    (def.inputs ?? []).forEach((input, j) => {
      inputs[input.name] = sb.export(
        format(
          `inputs.${input.name}`,
          input.type,
          280,
          400 + j * 140,
          input.escape
        )
      );
    });
    def.build(sb, s, {
      fire: fires(i),
      inputs,
      fields,
      counter,
      format: (field, as, x, y) => sb.export(format(field, as, x, y)),
    });
  });
  return b.out();
}

// ── preview ──────────────────────────────────────────────────────────────────

function optionsPreview(
  norm: ActionSettings,
  tdef: TriggerTypeDef | undefined
): PreviewToken[] {
  const o = isObj(norm.options) ? norm.options : {};
  const out: PreviewToken[] = [];
  const rank = rankOf(o.minRank);
  if (tdef?.rank && rank !== 'everyone')
    out.push({ t: 'msg', key: `preview.rank.${rank}` });
  const cd = normalizeCooldown(o.cooldown, 0);
  if (cd.seconds > 0)
    out.push(
      cd.group
        ? {
            t: 'msg',
            key: 'preview.cooldownGroup',
            params: { s: cd.seconds, group: cd.group },
          }
        : { t: 'msg', key: 'preview.cooldown', params: { s: cd.seconds } }
    );
  const uc = isObj(o.userCooldown) ? numOf(o.userCooldown.seconds, 0) : 0;
  if (hasUserCooldown(tdef) && uc > 0)
    out.push({ t: 'msg', key: 'preview.userCooldown', params: { s: uc } });
  const c = normalizeCounter(o.counter);
  if (c.enabled)
    out.push(
      c.name
        ? {
            t: 'msg',
            key:
              c.perUser && hasUserCooldown(tdef)
                ? 'preview.counterPerUser'
                : 'preview.counter',
            params: { name: c.name },
          }
        : noun(
            c.perUser && hasUserCooldown(tdef)
              ? 'preview.counterOwnPerUser'
              : 'preview.counterOwn'
          )
    );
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
      : [
          {
            t: 'msg',
            key: 'preview.missingTrigger',
            params: { type: String(trigger.type ?? '') },
          },
        ];
  headline.push(...optionsPreview(norm, tdef));
  const steps = stepsOf(norm.steps);
  const cycle = norm.stepMode === 'cycle' && steps.length > 1;
  if (cycle)
    headline.push({
      t: 'msg',
      key: 'preview.cycle',
      params: { n: steps.length },
    });
  const lines: PreviewToken[][] = steps.length
    ? steps.map((raw, i) => {
        const s = isObj(raw) ? raw : {};
        const def = stepType(s.type);
        const line = def
          ? def.preview(s)
          : s.type
            ? [
                {
                  t: 'msg' as const,
                  key: 'preview.missingStep',
                  params: { type: String(s.type) },
                },
              ]
            : [noun('preview.noResponse')];
        return cycle
          ? [
              {
                t: 'msg' as const,
                key: 'preview.position',
                params: { n: i + 1 },
              },
              ...line,
            ]
          : line;
      })
    : [[noun('preview.noStep')]];
  return { headline, lines };
}

/** Trigger / step types the settings use that are not registered (their
 *  plugin is missing). An action with any of these does not run. */
export function missingTypes(settings: unknown): {
  trigger?: string;
  steps: string[];
} {
  const src = isObj(settings) ? settings : {};
  const out: { trigger?: string; steps: string[] } = { steps: [] };
  if (isObj(src.trigger) && src.trigger.type && !triggerType(src.trigger.type))
    out.trigger = String(src.trigger.type);
  for (const raw of stepsOf(src.steps))
    if (isObj(raw) && raw.type && !stepType(raw.type))
      out.steps.push(String(raw.type));
  return out;
}

/** The per-user cooldown option applies: the trigger provides `username`. */
export const hasUserCooldown = (tdef: TriggerTypeDef | undefined): boolean =>
  !!tdef?.fields.some((f) => f.name === 'username');

/** The placeholders a trigger offers with its settings, for the editor's
 *  chips: each field, a record's known keys as `record.key`, and `count`. */
export function availablePlaceholders(
  trigger: unknown
): { name: string; type: TriggerFieldType; known: boolean }[] {
  const t = isObj(trigger) ? trigger : {};
  const tdef = triggerType(t.type);
  const keys = tdef?.recordKeys?.(t) ?? {};
  const out: { name: string; type: TriggerFieldType; known: boolean }[] = [];
  for (const f of [...(tdef?.fields ?? []), COUNT_FIELD]) {
    if (f.type !== 'record')
      out.push({ name: f.name, type: f.type, known: true });
    else if (keys[f.name])
      for (const k of keys[f.name]!)
        out.push({ name: `${f.name}.${k}`, type: 'text', known: true });
    else out.push({ name: f.name, type: f.type, known: false });
  }
  return out;
}

/** Whether a trigger (its settings) fills a placeholder of a template. */
export function placeholderStatus(
  trigger: unknown,
  name: string
): PlaceholderStatus {
  const t = isObj(trigger) ? trigger : {};
  const tdef = triggerType(t.type);
  const [head, ...rest] = name.split('.');
  const field = [...(tdef?.fields ?? []), COUNT_FIELD].find(
    (f) => f.name === head
  );
  if (!field) return 'missing';
  if (!rest.length) return 'ok';
  if (field.type !== 'record') return 'missing';
  const keys = tdef?.recordKeys?.(t)[field.name];
  if (!keys) return 'maybe';
  return keys.includes(rest[0]!) ? 'ok' : 'missing';
}

/** The placeholders of a template the trigger does not provide. */
export const missingPlaceholders = (
  trigger: unknown,
  template: unknown
): string[] =>
  templatePlaceholders(template).filter(
    (p) => placeholderStatus(trigger, p) === 'missing'
  );

/** Required step inputs that are empty or use a placeholder the trigger does
 *  not provide. */
export function unmetInputs(
  settings: unknown
): { step: number; input: string }[] {
  const norm = normalizeActionSettings(settings);
  const out: { step: number; input: string }[] = [];
  stepsOf(norm.steps).forEach((raw, i) => {
    const s = isObj(raw) ? raw : {};
    const def = stepType(s.type);
    for (const input of def?.inputs ?? []) {
      if (!input.required) continue;
      const tpl = isObj(s.inputs) ? strOf(s.inputs[input.name]) : '';
      if (tpl.trim() === '' || missingPlaceholders(norm.trigger, tpl).length)
        out.push({ step: i, input: input.name });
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
  ],
  defaults: () => normalizeActionSettings({ trigger: null, steps: [] }),
  normalize: normalizeActionSettings,
  shape: actionShape,
  build: assembleAction,
  preview: previewAction,
};

// ── creating ─────────────────────────────────────────────────────────────────

/** A fresh trigger of `type` (defaults, then `over`), or null for an unknown type. */
export const triggerDefaults = (
  type: string,
  over: ActionSettings = {}
): ActionSettings | null => {
  const def = triggerType(type);
  return def ? { ...def.defaults(), ...over, type } : null;
};
/** A fresh step of `type` (defaults, then `over`), or null for an unknown type. */
export const stepDefaults = (
  type: string,
  over: ActionSettings = {}
): ActionSettings | null => {
  const def = stepType(type);
  return def ? { ...def.defaults(), ...over, type } : null;
};

/** Settings of a new action from a preset. */
export function settingsFromPreset(p: ActionPresetDef): ActionSettings {
  const trigger = p.trigger
    ? triggerDefaults(String(p.trigger.type), p.trigger)
    : null;
  const steps = p.steps
    .map((s) => stepDefaults(String(s.type), s))
    .filter((s): s is ActionSettings => !!s);
  return normalizeActionSettings({
    trigger,
    steps,
    stepMode: p.stepMode ?? 'all',
    options: {
      cooldown: {
        seconds: triggerType(trigger?.type)?.defaultCooldown ?? 0,
        group: '',
      },
      ...p.options,
    },
  });
}
/** A new action with only a trigger (steps added later). */
export const settingsFromTrigger = (type: string) =>
  normalizeActionSettings({
    trigger: triggerDefaults(type),
    steps: [],
    options: {
      cooldown: { seconds: triggerType(type)?.defaultCooldown ?? 0, group: '' },
    },
  });
/** A new action with only a step (trigger chosen later, or the step's default trigger). */
export const settingsFromStep = (type: string) => {
  const def = stepType(type);
  const t = def?.defaultTrigger ? triggerDefaults(def.defaultTrigger) : null;
  return normalizeActionSettings({
    trigger: t,
    steps: [stepDefaults(type)].filter(Boolean),
    options: {
      cooldown: {
        seconds: triggerType(t?.type)?.defaultCooldown ?? 0,
        group: '',
      },
    },
  });
};

// ── converting the former kinds ──────────────────────────────────────────────

/** Former kind → plugin-provided converter (plugins register theirs). */
const LEGACY_CONVERTERS = new Map<
  string,
  (settings: ActionSettings) => ActionSettings | null
>();

/**
 * Settings of the trigger → steps model for an action stored with a former
 * kind (hotkey, chat_command, …). `null`: drop the action (decided: user,
 * 2026-12-04, for `spotify_chat_command`), `undefined`: not a former kind.
 */
export function convertLegacyAction(
  kind: string,
  raw: unknown
): ActionSettings | null | undefined {
  const s = isObj(raw) ? raw : {};
  const resp = (v: unknown): ActionSettings =>
    isObj(v) && typeof v.type === 'string' ? { ...v } : {};
  const chatOptions = (cooldownDefault: number) => ({
    minRank: s.minRank,
    cooldown: normalizeCooldown(s.cooldown, cooldownDefault),
    counter: s.counter,
  });
  const reply = (): ActionSettings => ({
    type: 'reply',
    template: strOf(s.reply),
    account: strOf(s.account),
  });
  const emit = (): ActionSettings[] =>
    strOf(s.trigger).trim()
      ? [{ type: 'send_trigger', name: strOf(s.trigger).trim() }]
      : [];
  let out: ActionSettings;
  switch (kind) {
    case 'hotkey': {
      const mode =
        s.mode === 'toggle'
          ? 2
          : s.mode === 'cycle'
            ? Math.min(8, Math.max(2, Math.floor(numOf(s.positions, 3))))
            : 1;
      const responses = isObj(s.responses) ? s.responses : {};
      const steps: ActionSettings[] = [];
      for (let i = 0; i < mode; i++) steps.push(resp(responses[String(i)]));
      out = {
        trigger: { type: 'hotkey', shortcut: s.shortcut },
        steps,
        stepMode: mode > 1 ? 'cycle' : 'all',
        options: { cooldown: { seconds: 0, group: '' } },
      };
      break;
    }
    case 'chat_command':
      out = {
        trigger: {
          type: 'chat_command',
          account: s.account,
          command: s.command,
          aliases: s.aliases,
          argsPattern: s.argsPattern,
        },
        steps: [reply()],
        options: chatOptions(DEFAULT_CHAT_COOLDOWN),
      };
      break;
    case 'chat_pattern':
      out = {
        trigger: {
          type: 'chat_message',
          account: s.account,
          pattern: s.pattern,
        },
        steps: [reply()],
        options: chatOptions(DEFAULT_CHAT_COOLDOWN),
      };
      break;
    case 'chat_keyword':
      out = {
        trigger: {
          type: 'chat_keyword',
          account: s.account,
          keywords: s.keywords,
        },
        steps: [resp(s.response), ...emit()],
        options: {
          cooldown: normalizeCooldown(s.cooldown, DEFAULT_CHAT_COOLDOWN),
        },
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
        trigger: {
          type: 'redemption',
          account: s.account,
          reward: s.reward,
          markComplete: s.markComplete,
        },
        steps: [
          resp(s.response),
          ...(strOf(s.reply).trim() ? [reply()] : []),
          ...emit(),
        ],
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

const qualifyTokens = (
  pluginId: string,
  line: PreviewToken[]
): PreviewToken[] =>
  line.map((t) =>
    t.t === 'msg' ? { ...t, key: pluginKey(pluginId, t.key) } : t
  );

function qualifyPart<T extends PartDef>(pluginId: string, def: T): T {
  return {
    ...def,
    form: qualifyForm(pluginId, def.form),
    preview: (s: ActionSettings) => qualifyTokens(pluginId, def.preview(s)),
    plugin: pluginId,
  };
}

export function registerTriggerType(
  pluginId: string,
  def: TriggerTypeDef
): void {
  checkContributionId(pluginId, def.type, 'trigger type');
  if (TRIGGER_TYPES[def.type])
    throw new RegistrationError(`trigger type "${def.type}" already exists`);
  addTrigger({
    ...qualifyPart(pluginId, def),
    fields: Array.isArray(def.fields) ? def.fields : [],
  });
}

export function registerStepType(pluginId: string, def: StepTypeDef): void {
  checkContributionId(pluginId, def.type, 'step type');
  if (STEP_TYPES[def.type])
    throw new RegistrationError(`step type "${def.type}" already exists`);
  addStep({
    ...qualifyPart(pluginId, def),
    inputs: def.inputs?.map((i) => ({
      ...i,
      label: pluginKey(pluginId, i.label),
    })),
  });
}

export function registerActionPreset(
  pluginId: string,
  def: ActionPresetDef
): void {
  checkContributionId(pluginId, def.id, 'action preset');
  if (ACTION_PRESETS.some((p) => p.id === def.id))
    throw new RegistrationError(`action preset "${def.id}" already exists`);
  (ACTION_PRESETS as ActionPresetDef[]).push({
    ...def,
    label: pluginKey(pluginId, def.label),
    plugin: pluginId,
  });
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
    if (d.plugin === pluginId)
      delete (TRIGGER_TYPES as Record<string, TriggerTypeDef>)[id];
  for (const [id, d] of Object.entries(STEP_TYPES))
    if (d.plugin === pluginId)
      delete (STEP_TYPES as Record<string, StepTypeDef>)[id];
  const presets = ACTION_PRESETS as ActionPresetDef[];
  for (let i = presets.length - 1; i >= 0; i--)
    if (presets[i]!.plugin === pluginId) presets.splice(i, 1);
  for (const k of [...LEGACY_CONVERTERS.keys()])
    if (k.startsWith(`${pluginId}_`)) LEGACY_CONVERTERS.delete(k);
}
