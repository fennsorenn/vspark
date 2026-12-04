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
  type GraphEdgeDescriptor,
  type GraphNodeDescriptor,
} from './signal.js';
import {
  COMBO_KEYS,
  COMBO_MODES,
  DEFAULT_CHAT_COOLDOWN,
  HOTKEY_MODES,
  KEYWORD_FLAGS,
  RESPONSE_TYPES,
  Tpl,
  VALUE_FIELDS_CHAT,
  addCooldown,
  addCounterReply,
  addRankGate,
  addResponse,
  boolOf,
  chatBase,
  chatMeta,
  checkContributionId,
  clampPositions,
  commandNames,
  commandPattern,
  counterDerived,
  counterMeta,
  formatHotkeyCombo,
  fullTextPattern,
  hotkeyPositionCount,
  isObj,
  keywordList,
  keywordPattern,
  normalizeCooldown,
  normalizeCounter,
  normalizeResponse,
  numOf,
  pluginKey,
  qualifyForm,
  rankOf,
  replyLine,
  responsePreview,
  rewardPattern,
  settingsNode,
  strOf,
  triggerLine,
  valueEdge,
  RegistrationError,
  escapeRegExp,
  type ActionKindDef,
  type ActionSettingField,
  type ActionSettings,
  type ComboMode,
  type HotkeyComboSettings,
  type HotkeyMode,
  type Out,
  type PreviewToken,
  type ResponseTypeDef,
  type SettingClass,
} from './actionCore.js';

export * from './actionCore.js';
export * from './actionModel.js';
import { ACTION_KIND, composedActionKind, missingTypes } from './actionModel.js';

const hotkey: ActionKindDef = {
  kind: 'hotkey',
  label: 'Hotkey',
  icon: '⌨',
  fields: [
    { path: 'shortcut', class: 'value' },
    { path: 'mode', class: 'shape' },
    { path: 'positions', class: 'shape' },
    { path: 'responses.*.type', class: 'shape' },
    { path: 'responses.*', class: 'value' },
  ],
  defaults: () => ({
    shortcut: { key: '', ctrl: false, shift: false, alt: false, meta: false },
    mode: 'single',
    positions: 3,
    responses: { '0': { type: 'play_clip' } },
  }),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    const d = hotkey.defaults();
    const sc = isObj(src.shortcut) ? src.shortcut : {};
    const shortcut: HotkeyComboSettings = {
      key: typeof sc.key === 'string' ? sc.key : '',
      ctrl: sc.ctrl === true,
      shift: sc.shift === true,
      alt: sc.alt === true,
      meta: sc.meta === true,
    };
    const mode = HOTKEY_MODES.includes(src.mode as HotkeyMode)
      ? src.mode
      : d.mode;
    const positions =
      src.positions === undefined ? d.positions : clampPositions(src.positions);
    const responses: Record<string, unknown> = {};
    const srcResp = isObj(src.responses) ? src.responses : d.responses;
    for (const [k, v] of Object.entries(srcResp as Record<string, unknown>)) {
      if (!isObj(v)) continue;
      const r = { ...v };
      if (typeof r.type !== 'string' || !RESPONSE_TYPES[r.type]) delete r.type;
      responses[k] = r;
    }
    return { ...src, shortcut, mode, positions, responses };
  },
  build(shape) {
    const n = hotkeyPositionCount(shape);
    const nodes: GraphNodeDescriptor[] = [];
    const edges: GraphEdgeDescriptor[] = [];
    // The shortcut is a value: read live by the hotkey's combo ports.
    nodes.push({
      id: 'hotkey',
      kind: 'system_hotkey',
      position: { x: 0, y: 140 },
    });
    COMBO_KEYS.forEach((k, j) => {
      const id = `cfg_shortcut_${k}`;
      nodes.push(settingsNode(id, `shortcut.${k}`, -300, j * 70));
      edges.push(valueEdge(id, 'hotkey', k));
    });
    let source = { nodeId: 'hotkey', port: (_i: number) => 'event' };
    if (n > 1) {
      nodes.push({
        id: 'cycle',
        kind: 'cycle',
        position: { x: 260, y: 140 },
        defaultConfig: { count: n },
      });
      edges.push({
        fromNodeId: 'hotkey',
        fromPort: 'event',
        toNodeId: 'cycle',
        toPort: 'in',
      });
      source = { nodeId: 'cycle', port: (i: number) => `out${i}` };
    }
    const responses = isObj(shape.responses) ? shape.responses : {};
    for (let i = 0; i < n; i++) {
      // An unset position leaves that output unconnected.
      addResponse(nodes, edges, {
        slot: responses[String(i)],
        sinkId: `response_${i}`,
        cfgPrefix: `cfg_response_${i}_`,
        fieldPrefix: `responses.${i}.`,
        from: { nodeId: source.nodeId, port: source.port(i) },
        x: 820,
        y: i * 260,
      });
    }
    return { nodes, edges };
  },
  preview(settings) {
    const combo = formatHotkeyCombo(
      (isObj(settings.shortcut) ? settings.shortcut : {}) as Partial<
        HotkeyComboSettings
      >
    );
    const headline: PreviewToken[] = [
      combo
        ? { t: 'text', text: combo }
        : { t: 'msg', key: 'preview.noShortcut' },
    ];
    const n = hotkeyPositionCount(settings);
    if (settings.mode === 'toggle')
      headline.push({ t: 'msg', key: 'preview.toggle' });
    if (settings.mode === 'cycle')
      headline.push({ t: 'msg', key: 'preview.cycle', params: { n } });
    const responses = isObj(settings.responses) ? settings.responses : {};
    const lines: PreviewToken[][] = [];
    for (let i = 0; i < n; i++) {
      const slot = responses[String(i)];
      const line = responsePreview(isObj(slot) ? slot : {});
      lines.push(
        n > 1
          ? [{ t: 'msg', key: 'preview.position', params: { n: i + 1 } }, ...line]
          : line
      );
    }
    return { headline, lines };
  },
};

// ── Chat command ─────────────────────────────────────────────────────────────

const chatCommand: ActionKindDef = {
  kind: 'chat_command',
  label: 'Chat command',
  icon: '❗',
  // No shape field: every optional part is gated in a fixed structure.
  fields: [
    { path: 'command', class: 'value' },
    { path: 'aliases', class: 'value' },
    { path: 'argsPattern', class: 'value' },
    ...VALUE_FIELDS_CHAT,
  ],
  defaults: () => chatCommand.normalize({}),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    const base = chatBase(src, DEFAULT_CHAT_COOLDOWN);
    const command = strOf(src.command).trim();
    const aliases = strOf(src.aliases);
    return {
      ...src,
      ...base,
      command,
      aliases,
      argsPattern: strOf(src.argsPattern),
      derived: {
        commandPattern: commandPattern(commandNames(command, aliases)),
        ...counterDerived(base.counter),
      },
    };
  },
  build() {
    const b = new Tpl();
    b.node('trigger', 'overlive_chat_command', 0, 200);
    b.setting('account', 'trigger', 'account', -280, 200);
    b.node('command_match', 'regex', 280, 420, { flags: 'i' });
    b.wire('trigger', 'command', 'command_match', 'text');
    b.setting('derived.commandPattern', 'command_match', 'pattern', 0, 500);
    b.node('command_gate', 'if_else', 560, 200);
    b.wire('trigger', 'event', 'command_gate', 'in');
    b.wire('command_match', 'matched', 'command_gate', 'condition');
    const ranked = addRankGate(b, 'trigger', ['command_gate', 'then'], 840);
    // Optional args pattern: an empty pattern skips the check.
    b.node('args_match', 'regex', 1120, 420, { flags: 'i' });
    b.wire('trigger', 'args', 'args_match', 'text');
    b.setting('argsPattern', 'args_match', 'pattern', 840, 640);
    b.node('args_optional', 'equals', 1120, 600, { b: '' });
    b.setting('argsPattern', 'args_optional', 'a', 0, 0);
    b.node('args_skip', 'if_else', 1400, 200);
    b.wire(ranked[0], ranked[1], 'args_skip', 'in');
    b.wire('args_optional', 'equal', 'args_skip', 'condition');
    b.node('args_gate', 'if_else', 1680, 320);
    b.wire('args_skip', 'else', 'args_gate', 'in');
    b.wire('args_match', 'matched', 'args_gate', 'condition');
    const passed = addCooldown(
      b,
      [
        ['args_skip', 'then'],
        ['args_gate', 'then'],
      ],
      1960
    );
    addCounterReply(
      b,
      passed,
      { user: ['trigger', 'displayName'], args: ['trigger', 'args'] },
      ['args_match', 'groups'],
      2240
    );
    return b.out();
  },
  preview(s) {
    const names = commandNames(s.command, s.aliases);
    const headline: PreviewToken[] = names.length
      ? names.map((n) => ({ t: 'text' as const, text: `!${n}` }))
      : [{ t: 'msg', key: 'preview.noCommand' }];
    headline.push(...chatMeta(s));
    const lines = [replyLine(s.reply)];
    const args = strOf(s.argsPattern);
    if (args)
      lines.push([
        { t: 'msg', key: 'preview.argsPattern' },
        { t: 'text', text: `/${args}/` },
      ]);
    return { headline, lines };
  },
};

// ── Chat pattern ─────────────────────────────────────────────────────────────

const chatPattern: ActionKindDef = {
  kind: 'chat_pattern',
  label: 'Chat pattern',
  icon: '✱',
  fields: [{ path: 'pattern', class: 'value' }, ...VALUE_FIELDS_CHAT],
  defaults: () => chatPattern.normalize({}),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    const base = chatBase(src, DEFAULT_CHAT_COOLDOWN);
    const pattern = strOf(src.pattern);
    return {
      ...src,
      ...base,
      pattern,
      derived: {
        fullPattern: fullTextPattern(pattern),
        ...counterDerived(base.counter),
      },
    };
  },
  build() {
    const b = new Tpl();
    b.node('trigger', 'overlive_chat_message', 0, 200);
    b.setting('account', 'trigger', 'account', -280, 200);
    b.node('pattern_match', 'regex', 280, 420, { flags: 'i' });
    b.wire('trigger', 'text', 'pattern_match', 'text');
    b.setting('derived.fullPattern', 'pattern_match', 'pattern', 0, 500);
    b.node('pattern_gate', 'if_else', 560, 200);
    b.wire('trigger', 'event', 'pattern_gate', 'in');
    b.wire('pattern_match', 'matched', 'pattern_gate', 'condition');
    const ranked = addRankGate(b, 'trigger', ['pattern_gate', 'then'], 840);
    const passed = addCooldown(b, [ranked], 1400);
    addCounterReply(
      b,
      passed,
      { user: ['trigger', 'displayName'], message: ['trigger', 'text'] },
      ['pattern_match', 'groups'],
      1680
    );
    return b.out();
  },
  preview(s) {
    const p = strOf(s.pattern);
    const headline: PreviewToken[] = [
      p ? { t: 'text', text: `/${p}/` } : { t: 'msg', key: 'preview.noPattern' },
      ...chatMeta(s),
    ];
    return { headline, lines: [replyLine(s.reply)] };
  },
};

// ── responses for the single-response kinds ─────────────────────────────────

const RESPONSE_FIELDS: ActionSettingField[] = [
  { path: 'response.type', class: 'shape' },
  { path: 'response', class: 'value' },
];

/** The kind's one response sink, fired from `from` (`response.<field>`). */
function addSingleResponse(
  b: Tpl,
  shape: ActionSettings,
  from: Out,
  x: number,
  y: number
): void {
  addResponse(b.nodes, b.edges, {
    slot: shape.response,
    sinkId: 'response',
    cfgPrefix: 'cfg_response_',
    fieldPrefix: 'response.',
    from: { nodeId: from[0], port: from[1] },
    x,
    y,
  });
}

/** Default response of the single-response kinds: none chosen yet. */
const NO_RESPONSE = (): Record<string, unknown> => ({});

const keywordsHeadline = (s: ActionSettings): PreviewToken[] => {
  const words = keywordList(s.keywords);
  return words.length
    ? [{ t: 'text', text: words.join(', ') }]
    : [{ t: 'msg', key: 'preview.noKeywords' }];
};

const responseLine = (s: ActionSettings): PreviewToken[] =>
  responsePreview(isObj(s.response) ? s.response : {});

// ── Chat keyword ─────────────────────────────────────────────────────────────

const chatKeyword: ActionKindDef = {
  kind: 'chat_keyword',
  label: 'Chat keyword',
  icon: '💬',
  fields: [
    { path: 'account', class: 'value' },
    { path: 'keywords', class: 'value' },
    { path: 'cooldown', class: 'value' },
    { path: 'trigger', class: 'value' },
    { path: 'derived', class: 'value' },
    ...RESPONSE_FIELDS,
  ],
  defaults: () => chatKeyword.normalize({ response: { type: 'play_clip' } }),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    const keywords = strOf(src.keywords);
    return {
      ...src,
      account: strOf(src.account),
      keywords,
      cooldown: normalizeCooldown(src.cooldown, DEFAULT_CHAT_COOLDOWN),
      response: normalizeResponse(src.response ?? NO_RESPONSE()),
      trigger: strOf(src.trigger).trim(),
      derived: { keywordPattern: keywordPattern(keywordList(keywords)) },
    };
  },
  build(shape) {
    const b = new Tpl();
    b.node('trigger', 'overlive_chat_message', 0, 200);
    b.setting('account', 'trigger', 'account', -280, 200);
    b.node('keyword_match', 'regex', 280, 420, { flags: KEYWORD_FLAGS });
    b.wire('trigger', 'text', 'keyword_match', 'text');
    b.setting('derived.keywordPattern', 'keyword_match', 'pattern', 0, 500);
    b.node('keyword_gate', 'if_else', 560, 200);
    b.wire('trigger', 'event', 'keyword_gate', 'in');
    b.wire('keyword_match', 'matched', 'keyword_gate', 'condition');
    const passed = addCooldown(b, [['keyword_gate', 'then']], 840);
    addSingleResponse(b, shape, passed, 1400, 0);
    // Optional trigger: an empty name sends nothing.
    b.node('emit', 'send_trigger', 1400, 560);
    b.wire(passed[0], passed[1], 'emit', 'fire');
    b.setting('trigger', 'emit', 'name', 1120, 640);
    b.wire('trigger', 'data', 'emit', 'payload');
    return b.out();
  },
  preview(s) {
    const headline = keywordsHeadline(s);
    const cd = normalizeCooldown(s.cooldown, 0);
    if (cd.seconds > 0)
      headline.push(
        cd.group
          ? { t: 'msg', key: 'preview.cooldownGroup', params: { s: cd.seconds, group: cd.group } }
          : { t: 'msg', key: 'preview.cooldown', params: { s: cd.seconds } }
      );
    return { headline, lines: [responseLine(s), ...triggerLine(s)] };
  },
};

// ── Keyword combo ────────────────────────────────────────────────────────────

const keywordCombo: ActionKindDef = {
  kind: 'keyword_combo',
  label: 'Keyword combo',
  icon: '🔥',
  fields: [
    { path: 'mode', class: 'shape' },
    { path: 'account', class: 'value' },
    { path: 'keywords', class: 'value' },
    { path: 'threshold', class: 'value' },
    { path: 'window', class: 'value' },
    { path: 'uniqueChatters', class: 'value' },
    { path: 'endMessage', class: 'value' },
    { path: 'derived', class: 'value' },
    ...RESPONSE_FIELDS,
  ],
  defaults: () => keywordCombo.normalize({ response: { type: 'play_clip' } }),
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
      response: normalizeResponse(src.response ?? NO_RESPONSE()),
      endMessage: strOf(src.endMessage),
      derived: {
        keywordPattern: keywordPattern(keywordList(keywords)),
        // Rendered by a `text_format` whose `user` field is the chatter: the
        // combo key is the username (unique chatters) or '' (every message).
        comboKey: uniqueChatters ? '${user}' : '',
      },
    };
  },
  build(shape) {
    const b = new Tpl();
    b.node('trigger', 'overlive_chat_message', 0, 200);
    b.setting('account', 'trigger', 'account', -280, 200);
    b.node('keyword_match', 'regex', 280, 420, { flags: KEYWORD_FLAGS });
    b.wire('trigger', 'text', 'keyword_match', 'text');
    b.setting('derived.keywordPattern', 'keyword_match', 'pattern', 0, 500);
    b.node('keyword_gate', 'if_else', 560, 200);
    b.wire('trigger', 'event', 'keyword_gate', 'in');
    b.wire('keyword_match', 'matched', 'keyword_gate', 'condition');
    b.node('combo_key', 'text_format', 560, 600, { fields: ['user'] });
    b.wire('trigger', 'username', 'combo_key', 'user');
    b.setting('derived.comboKey', 'combo_key', 'template', 280, 680);
    // Both combo nodes count the same hits with the same key and timing.
    b.node('threshold', 'combo_threshold', 840, 0);
    b.wire('keyword_gate', 'then', 'threshold', 'in');
    b.setting('threshold', 'threshold', 'threshold', 560, -100);
    b.setting('window', 'threshold', 'window', 560, -30);
    b.wire('combo_key', 'text', 'threshold', 'key');
    b.node('timeout', 'combo_timeout', 840, 400);
    b.wire('keyword_gate', 'then', 'timeout', 'in');
    b.setting('window', 'timeout', 'timeout', 0, 0);
    b.wire('combo_key', 'text', 'timeout', 'key');
    // Threshold mode: the response runs on reaching the threshold. Timeout
    // mode: when a combo that reached it ends (the end gate below).
    addSingleResponse(
      b,
      shape,
      shape.mode === 'timeout' ? ['end_gate', 'then'] : ['threshold', 'reached'],
      1400,
      -200
    );
    // "Reached" is remembered in a graph-local short-lived variable so the end
    // message goes out only for combos that reached the threshold (the
    // timeout node ends every combo, however small).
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
    // An empty end message sends nothing.
    b.node('end_send', 'overlive_send_chat', 1680, 400);
    b.wire('end_gate', 'then', 'end_send', 'fire');
    b.wire('end_text', 'text', 'end_send', 'template');
    b.setting('account', 'end_send', 'account', 0, 0);
    return b.out();
  },
  preview(s) {
    const headline = keywordsHeadline(s);
    headline.push({
      t: 'msg',
      key: s.mode === 'timeout' ? 'preview.comboTimeout' : 'preview.combo',
      params: { n: numOf(s.threshold, 5), s: numOf(s.window, 10) },
    });
    if (s.uniqueChatters !== false) headline.push({ t: 'msg', key: 'preview.unique' });
    const lines = [responseLine(s)];
    const end = strOf(s.endMessage).trim();
    if (end)
      lines.push([
        { t: 'msg', key: 'preview.endMessage' },
        { t: 'text', text: `“${end}”` },
      ]);
    return { headline, lines };
  },
};

// ── Redemption ───────────────────────────────────────────────────────────────

const redemption: ActionKindDef = {
  kind: 'redemption',
  label: 'Redemption',
  icon: '🎁',
  fields: [
    { path: 'account', class: 'value' },
    { path: 'reward', class: 'value' },
    { path: 'reply', class: 'value' },
    { path: 'counter', class: 'value' },
    { path: 'trigger', class: 'value' },
    { path: 'markComplete', class: 'value' },
    { path: 'derived', class: 'value' },
    ...RESPONSE_FIELDS,
  ],
  defaults: () => redemption.normalize({ response: { type: 'play_clip' } }),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    const reward = strOf(src.reward);
    const counter = normalizeCounter(src.counter);
    return {
      ...src,
      account: strOf(src.account),
      reward,
      response: normalizeResponse(src.response ?? NO_RESPONSE()),
      reply: strOf(src.reply),
      counter,
      trigger: strOf(src.trigger).trim(),
      markComplete: boolOf(src.markComplete, false),
      derived: { rewardPattern: rewardPattern(reward), ...counterDerived(counter) },
    };
  },
  build(shape) {
    const b = new Tpl();
    b.node('trigger', 'overlive_redemption', 0, 200);
    b.setting('account', 'trigger', 'account', -280, 200);
    b.node('reward_match', 'regex', 280, 420, { flags: 'i' });
    b.wire('trigger', 'rewardTitle', 'reward_match', 'text');
    b.setting('derived.rewardPattern', 'reward_match', 'pattern', 0, 500);
    b.node('reward_gate', 'if_else', 560, 200);
    b.wire('trigger', 'event', 'reward_gate', 'in');
    b.wire('reward_match', 'matched', 'reward_gate', 'condition');
    const passed: Out = ['reward_gate', 'then'];
    addSingleResponse(b, shape, passed, 1120, -300);
    addCounterReply(
      b,
      passed,
      {
        user: ['trigger', 'displayName'],
        message: ['trigger', 'message'],
        reward: ['trigger', 'rewardTitle'],
      },
      null,
      840
    );
    // Optional trigger (empty name sends nothing), payload = the redemption.
    b.node('emit', 'send_trigger', 1120, 1100);
    b.wire(passed[0], passed[1], 'emit', 'fire');
    b.setting('trigger', 'emit', 'name', 840, 1180);
    b.wire('trigger', 'data', 'emit', 'payload');
    // Optional: mark the channel-point redemption complete.
    b.node('complete_gate', 'if_else', 1120, 1300);
    b.wire(passed[0], passed[1], 'complete_gate', 'in');
    b.setting('markComplete', 'complete_gate', 'condition', 840, 1380);
    b.node('complete', 'overlive_redemption_status', 1400, 1300, {
      status: 'FULFILLED',
    });
    b.wire('complete_gate', 'then', 'complete', 'fire');
    b.wire('trigger', 'rewardId', 'complete', 'rewardId');
    b.wire('trigger', 'redemptionId', 'complete', 'redemptionId');
    b.setting('account', 'complete', 'account', 0, 0);
    return b.out();
  },
  preview(s) {
    const reward = strOf(s.reward).trim();
    const headline: PreviewToken[] = [
      reward ? { t: 'text', text: reward } : { t: 'msg', key: 'preview.noReward' },
      ...counterMeta(s),
    ];
    if (s.markComplete === true) headline.push({ t: 'msg', key: 'preview.markComplete' });
    const lines = [responseLine(s)];
    if (strOf(s.reply).trim()) lines.push(replyLine(s.reply));
    lines.push(...triggerLine(s));
    return { headline, lines };
  },
};

// ── Named trigger ────────────────────────────────────────────────────────────

/** Runs a response when a named trigger arrives — from a `send_trigger` node,
 *  another action's "Send trigger", a composite, or a plugin. The receiving
 *  side of named triggers in the Actions panel. */
const namedTrigger: ActionKindDef = {
  kind: 'named_trigger',
  label: 'Named trigger',
  icon: '⚡',
  fields: [
    { path: 'name', class: 'value' },
    { path: 'cooldown', class: 'value' },
    ...RESPONSE_FIELDS,
  ],
  defaults: () => namedTrigger.normalize({ response: { type: 'play_clip' } }),
  normalize(raw) {
    const src = isObj(raw) ? raw : {};
    return {
      ...src,
      name: strOf(src.name).trim(),
      cooldown: normalizeCooldown(src.cooldown, 0),
      response: normalizeResponse(src.response ?? NO_RESPONSE()),
    };
  },
  build(shape) {
    const b = new Tpl();
    b.node('trigger', 'on_trigger', 0, 200);
    b.setting('name', 'trigger', 'name', -280, 200);
    const passed = addCooldown(b, [['trigger', 'event']], 280);
    addSingleResponse(b, shape, passed, 840, 0);
    return b.out();
  },
  preview(s) {
    const name = strOf(s.name).trim();
    const headline: PreviewToken[] = name
      ? [{ t: 'text', text: name }]
      : [{ t: 'msg', key: 'preview.noTriggerName' }];
    const cd = normalizeCooldown(s.cooldown, 0);
    if (cd.seconds > 0)
      headline.push(
        cd.group
          ? { t: 'msg', key: 'preview.cooldownGroup', params: { s: cd.seconds, group: cd.group } }
          : { t: 'msg', key: 'preview.cooldown', params: { s: cd.seconds } }
      );
    return { headline, lines: [responseLine(s)] };
  },
};

// ── registry ─────────────────────────────────────────────────────────────────

/** Every kind, built-ins first, then plugin kinds in registration order. The
 *  array is extended in place by {@link registerActionKind}. */
export const ACTION_KINDS: readonly ActionKindDef[] = [
  hotkey,
  chatCommand,
  chatPattern,
  chatKeyword,
  keywordCombo,
  redemption,
  namedTrigger,
  composedActionKind,
];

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
