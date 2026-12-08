/**
 * Per-kind `inferPorts` functions for the inference-bearing nodes (Phase 2).
 *
 * These are pure and live in shared so the backend engine and the frontend editor
 * compute identical resolved ports from the same `INFER_BY_KIND` table — FE and BE
 * never drift. Ordinary nodes have no entry here and fall back to `defaultInfer`.
 *
 * The runtime behaviour of these nodes lives in their backend classes
 * (`signal/nodes/{pack_event,queue_events,unpack_event}.ts`); only the *shape*
 * computation is here.
 */

import type { InferCtx, InferResult, PortMeta } from './node.js';
import {
  type ResolvedType,
  type ResolvedPort,
  RT,
  typeTagToResolved,
} from './signal_types.js';
import type { InferPortsFn } from './inference.js';
import { defaultInfer } from './inference.js';

// ──────────────────────────────────────────────────────────────────────────────
// pack_event — user-defined named input fields → Event<record>
//
// config.fields: string[] holds the user's field NAMES (+ order). A field's type is
// whatever is wired into it (resolvedInputs[name]); unconnected → unknown and omitted
// from the output record. One trailing empty slot ('') is always appended so the
// editor can name the next field by wiring into it.
// ──────────────────────────────────────────────────────────────────────────────

interface PackEventConfig {
  fields?: string[];
}

const TRAILING_SLOT = '';

/** The type of a config literal: text, number or yes/no; unknown otherwise. */
function literalType(v: unknown): ResolvedType {
  if (typeof v === 'string') return RT.primitive('String');
  if (typeof v === 'number') return RT.primitive('Float');
  if (typeof v === 'boolean') return RT.primitive('Bool');
  return RT.unknown();
}

export const inferPackEvent: InferPortsFn = (ctx: InferCtx): InferResult => {
  const cfg = (ctx.config ?? {}) as PackEventConfig;
  const fields = (cfg.fields ?? []).filter((f) => f.length > 0);

  const inputPorts: ResolvedPort[] = [
    { name: 'fire', type: RT.event(RT.primitive('Trigger')) },
  ];
  const recordFields: Record<string, ResolvedType> = {};
  const cfgAll = (ctx.config ?? {}) as Record<string, unknown>;
  for (const name of fields) {
    const t = ctx.resolvedInputs[name] ?? RT.unknown();
    inputPorts.push({ name, type: t });
    // An unwired field falls back to its config value at fire time (the
    // engine's config fallback), so a configured literal types the field too.
    const packed = t.kind !== 'unknown' ? t : literalType(cfgAll[name]);
    if (packed.kind !== 'unknown') recordFields[name] = packed;
  }
  // Always-present empty slot for adding the next field.
  inputPorts.push({ name: TRAILING_SLOT, type: RT.unknown() });

  return {
    inputPorts,
    outputPorts: [{ name: 'event', type: RT.event(RT.record(recordFields)) }],
  };
};

// ──────────────────────────────────────────────────────────────────────────────
// set_data — user-defined named input FIELDS published to the data-channel bus
//
// Same dynamic-field mechanism as pack_event (config.fields: string[]), but the
// fields are PUBLISHED (each label becomes a data-channel field) rather than
// packed into an event payload. A static `scope` input (SceneEntity) optionally
// targets which consumer the field-set is visible to; unwired → global. `fire`
// triggers the publish. Has no output ports. A trailing empty slot is appended
// so the editor can wire/name the next field. See dev-notes/modules/data-channels.md.
// ──────────────────────────────────────────────────────────────────────────────

interface SetDataConfig {
  fields?: string[];
}

export const inferSetData: InferPortsFn = (ctx: InferCtx): InferResult => {
  const cfg = (ctx.config ?? {}) as SetDataConfig;
  const fields = (cfg.fields ?? []).filter((f) => f.length > 0);

  const inputPorts: ResolvedPort[] = [
    { name: 'fire', type: RT.event(RT.primitive('Trigger')) },
    { name: 'scope', type: RT.primitive('SceneEntity') },
  ];
  for (const name of fields) {
    inputPorts.push({ name, type: ctx.resolvedInputs[name] ?? RT.unknown() });
  }
  inputPorts.push({ name: TRAILING_SLOT, type: RT.unknown() });

  return { inputPorts, outputPorts: [] };
};

// ──────────────────────────────────────────────────────────────────────────────
// overlive_send_chat — send a chat message on `fire`. The `template` string
// interpolates `${field}` placeholders from user-defined labeled input ports
// (the same dynamic-field mechanism as set_data). Static `account`/`channel`
// inputs select the destination. A `sent` trigger fires after dispatch. A
// trailing empty slot is appended so the editor can name the next field.
// ──────────────────────────────────────────────────────────────────────────────

interface SendChatConfig {
  fields?: string[];
}

export const inferSendChat: InferPortsFn = (ctx: InferCtx): InferResult => {
  const cfg = (ctx.config ?? {}) as SendChatConfig;
  const fields = (cfg.fields ?? []).filter((f) => f.length > 0);

  const inputPorts: ResolvedPort[] = [
    { name: 'fire', type: RT.event(RT.primitive('Trigger')) },
    { name: 'account', type: RT.primitive('Account') },
    { name: 'channel', type: RT.primitive('String') },
    { name: 'template', type: RT.primitive('String') },
  ];
  for (const name of fields) {
    inputPorts.push({ name, type: ctx.resolvedInputs[name] ?? RT.unknown() });
  }
  inputPorts.push({ name: TRAILING_SLOT, type: RT.unknown() });

  return {
    inputPorts,
    outputPorts: [{ name: 'sent', type: RT.event(RT.primitive('Trigger')) }],
  };
};

// ──────────────────────────────────────────────────────────────────────────────
// scene_entity — context node: outputs the id of the entity its graph is scoped
// to. The output TYPE follows the scope: `ComposeLayer` for a compose-layer-scoped
// graph, otherwise `SceneNode` (scene-node-scoped graphs + component graphs). The
// runtime value (a bare id string) is fed via config.nodeId by the host manager.
// ──────────────────────────────────────────────────────────────────────────────

export const inferSceneEntity: InferPortsFn = (ctx: InferCtx): InferResult => {
  const outType =
    ctx.ownerKind === 'compose_layer' ? 'ComposeLayer' : 'SceneNode';
  return {
    inputPorts: [],
    outputPorts: [{ name: 'nodeId', type: RT.primitive(outType) }],
  };
};

// ──────────────────────────────────────────────────────────────────────────────
// queue_events — FIFO passthrough; `popped` mirrors the enqueued payload type
// ──────────────────────────────────────────────────────────────────────────────

export const inferQueueEvents: InferPortsFn = (ctx: InferCtx): InferResult => {
  const enq = ctx.resolvedInputs['enqueue'];
  // enqueue is an event port; its resolved type is Event<payload>. Mirror it onto popped.
  const poppedType: ResolvedType =
    enq && enq.kind === 'event'
      ? RT.event(enq.payload)
      : RT.event(RT.unknown());
  return {
    inputPorts: [
      { name: 'enqueue', type: RT.event(RT.unknown()) },
      { name: 'pop', type: RT.event(RT.primitive('Trigger')) },
    ],
    outputPorts: [
      { name: 'popped', type: poppedType },
      { name: 'size', type: RT.primitive('Float') },
    ],
  };
};

// ──────────────────────────────────────────────────────────────────────────────
// show_sequencer — `show` mirrors the payload type of `item` (like a queue), so
// an unpack downstream still sees the queued record's fields.
// ──────────────────────────────────────────────────────────────────────────────

export const inferShowSequencer: InferPortsFn = (
  ctx: InferCtx
): InferResult => {
  const item = ctx.resolvedInputs['item'];
  const showType: ResolvedType =
    item && item.kind === 'event'
      ? RT.event(item.payload)
      : RT.event(RT.unknown());
  const any = RT.event(RT.unknown());
  return {
    inputPorts: [
      { name: 'kick', type: any },
      { name: 'item', type: any },
      { name: 'claim', type: any },
      { name: 'ready', type: any },
      { name: 'done', type: any },
      { name: 'pending', type: RT.primitive('Float') },
      { name: 'clipId', type: RT.primitive('String') },
      { name: 'holdAt', type: RT.primitive('Float') },
      { name: 'gap', type: RT.primitive('Float') },
      { name: 'readyTimeout', type: RT.primitive('Float') },
      { name: 'overrun', type: RT.primitive('String') },
    ],
    outputPorts: [
      { name: 'next', type: RT.event(RT.primitive('Trigger')) },
      { name: 'prepare', type: any },
      { name: 'show', type: showType },
      { name: 'started', type: any },
      { name: 'stop', type: any },
      { name: 'finished', type: any },
    ],
  };
};

// ──────────────────────────────────────────────────────────────────────────────
// unpack_event — one typed output port per field of the resolved event payload
//
// If the input resolves to Event<record>, emit one output per record field. Else
// fall back to a single `value: unknown` output (preserves pre-Phase-2 behaviour).
// A `trigger` event output always fires alongside.
// ──────────────────────────────────────────────────────────────────────────────

export const inferUnpackEvent: InferPortsFn = (ctx: InferCtx): InferResult => {
  const inT = ctx.resolvedInputs['event'];
  // `trigger` is the only EVENT (push) output; field outputs are VALUE (pull) outputs
  // read from the stored payload — this preserves the push→pull bridge that the
  // VMC/lipsync/mediapipe pipelines depend on.
  const outputPorts: ResolvedPort[] = [
    { name: 'trigger', type: RT.event(RT.primitive('Trigger')) },
  ];
  if (inT && inT.kind === 'event' && inT.payload.kind === 'record') {
    for (const [name, fieldType] of Object.entries(inT.payload.fields)) {
      outputPorts.push({ name, type: fieldType });
    }
  } else {
    outputPorts.push({ name: 'value', type: RT.unknown() });
  }
  return {
    inputPorts: [{ name: 'event', type: RT.event(RT.unknown()) }],
    outputPorts,
  };
};

// ──────────────────────────────────────────────────────────────────────────────
// cycle — one Event<T> in → N Event<T> outs, advancing per fire (N=2 = toggle)
//
// The output COUNT comes from config.count (>= 2). Every output mirrors the
// resolved `in` payload type, so the payload passes through unchanged (cf.
// queue_events enqueue→popped). Outputs are dynamic (out0..outN-1), emitted by
// name via this.emitOn in the backend class.
// ──────────────────────────────────────────────────────────────────────────────

interface CycleConfig {
  count?: number;
}

export const inferCycle: InferPortsFn = (ctx: InferCtx): InferResult => {
  const cfg = (ctx.config ?? {}) as CycleConfig;
  const rawCount = Math.floor(Number(cfg.count ?? 2));
  const n = Number.isFinite(rawCount) && rawCount >= 2 ? rawCount : 2;

  const inT = ctx.resolvedInputs['in'];
  const payload: ResolvedType =
    inT && inT.kind === 'event' ? inT.payload : RT.unknown();

  const outputPorts: ResolvedPort[] = [];
  for (let i = 0; i < n; i++) {
    outputPorts.push({ name: `out${i}`, type: RT.event(payload) });
  }
  return {
    inputPorts: [{ name: 'in', type: RT.event(RT.unknown()) }],
    outputPorts,
  };
};

// ──────────────────────────────────────────────────────────────────────────────
// Pass-through gates — one Event<T> in → named Event<T> outs (if_else, cooldown)
//
// Every output mirrors the resolved `in` payload type, like cycle. The extra
// (static) value inputs are listed after `in`.
// ──────────────────────────────────────────────────────────────────────────────

function passThroughGate(
  outputs: string[],
  valueInputs: ResolvedPort[]
): InferPortsFn {
  return (ctx: InferCtx): InferResult => {
    const inT = ctx.resolvedInputs['in'];
    const payload: ResolvedType =
      inT && inT.kind === 'event' ? inT.payload : RT.unknown();
    return {
      inputPorts: [
        { name: 'in', type: RT.event(RT.unknown()) },
        ...valueInputs,
      ],
      outputPorts: outputs.map((name) => ({ name, type: RT.event(payload) })),
    };
  };
}

export const inferIfElse = passThroughGate(
  ['then', 'else'],
  [{ name: 'condition', type: RT.primitive('Bool') }]
);

export const inferCooldown = passThroughGate(
  ['out', 'blocked'],
  [
    { name: 'seconds', type: RT.primitive('Float') },
    { name: 'group', type: RT.primitive('String') },
  ]
);

// ──────────────────────────────────────────────────────────────────────────────
// regex — capture groups become String outputs, derived from the pattern
//
// The group outputs exist only while the pattern is an inline literal
// (config.pattern, `pattern` input unwired): a wired pattern is unknown until
// it is pulled. Named groups get their name, unnamed ones `group<n>` with n the
// capture index (the same numbering as `$n` in a JS replacement). `groups` is a
// record of the named groups, whatever the pattern — fixed templates read it.
// ──────────────────────────────────────────────────────────────────────────────

/** One capture group of a pattern, in capture-index order. */
export interface RegexGroup {
  /** 1-based capture index. */
  index: number;
  /** The group's name for `(?<name>…)`, else null. */
  name: string | null;
  /** The output port it is exposed on: the name, else `group<index>`. */
  port: string;
}

/** Output ports every regex node has; a group never shadows them. */
const REGEX_FIXED_OUTPUTS = new Set(['matched', 'groups']);

/** Flags a regex node accepts. `g` and `y` make a RegExp stateful between
 *  calls (lastIndex), and the node only ever reports the first match, so they
 *  are dropped rather than rejected. */
export function regexFlags(flags: unknown): string {
  const s = typeof flags === 'string' ? flags : '';
  return [...new Set(s.replace(/[gy\s]/g, ''))].join('');
}

/**
 * The capture groups of `pattern`, or null when it does not compile (with the
 * given flags). The groups are found by scanning the source — escapes and
 * character classes skipped, `(?:`, lookarounds and other `(?` forms not
 * counted — and cross-checked against the engine's own count; if the scan and
 * the engine disagree (an exotic syntax the scan doesn't know), every group
 * falls back to its positional `group<n>` port.
 */
export function regexGroups(pattern: string, flags = ''): RegexGroup[] | null {
  let re: RegExp;
  try {
    re = new RegExp(pattern, regexFlags(flags));
  } catch {
    return null;
  }
  // `(?:pattern)|` always matches the empty string, so exec returns an array
  // with one slot per capture group.
  const count =
    (new RegExp(`(?:${re.source})|`, re.flags).exec('')?.length ?? 1) - 1;

  const scanned: Array<string | null> = [];
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (inClass) {
      if (c === ']') inClass = false;
      continue;
    }
    if (c === '[') {
      inClass = true;
      continue;
    }
    if (c !== '(') continue;
    if (pattern[i + 1] !== '?') {
      scanned.push(null);
    } else if (
      pattern[i + 2] === '<' &&
      pattern[i + 3] !== '=' &&
      pattern[i + 3] !== '!'
    ) {
      const end = pattern.indexOf('>', i + 3);
      if (end > i + 3) scanned.push(pattern.slice(i + 3, end));
    }
  }
  const trustScan = scanned.length === count;

  const out: RegexGroup[] = [];
  const used = new Set(REGEX_FIXED_OUTPUTS);
  for (let index = 1; index <= count; index++) {
    const name = trustScan ? scanned[index - 1] : null;
    let port = name ?? `group${index}`;
    if (used.has(port)) port = `group${index}`;
    if (used.has(port)) continue;
    used.add(port);
    out.push({ index, name, port });
  }
  return out;
}

interface RegexConfig {
  pattern?: unknown;
  flags?: unknown;
}

export const inferRegex: InferPortsFn = (ctx: InferCtx): InferResult => {
  const cfg = (ctx.config ?? {}) as RegexConfig;
  const literal =
    ctx.resolvedInputs['pattern'] === undefined &&
    ctx.resolvedInputs['flags'] === undefined &&
    typeof cfg.pattern === 'string' &&
    cfg.pattern.length > 0;
  const groups = literal
    ? (regexGroups(cfg.pattern as string, regexFlags(cfg.flags)) ?? [])
    : [];

  const named: Record<string, ResolvedType> = {};
  for (const g of groups) if (g.name) named[g.name] = RT.primitive('String');

  return {
    inputPorts: [
      { name: 'text', type: RT.primitive('String') },
      { name: 'pattern', type: RT.primitive('String') },
      { name: 'flags', type: RT.primitive('String') },
    ],
    outputPorts: [
      { name: 'matched', type: RT.primitive('Bool') },
      ...groups.map((g) => ({ name: g.port, type: RT.primitive('String') })),
      // A literal pattern's named groups are known; otherwise any record.
      { name: 'groups', type: literal ? RT.record(named) : RT.unknown() },
    ],
  };
};

// ──────────────────────────────────────────────────────────────────────────────
// text_format — `${field}` template over user-defined labeled input ports (the
// same dynamic-field mechanism as overlive_send_chat) plus an optional `values`
// record whose fields are usable in the template too. Pure: `text` is a value
// output computed on pull.
// ──────────────────────────────────────────────────────────────────────────────

interface TextFormatConfig {
  fields?: string[];
}

/** The ports of a formatter: its static inputs, `values`, the labeled
 *  `config.fields` inputs and a trailing slot; one output. */
const formatterPorts =
  (head: ResolvedPort[], out: ResolvedPort): InferPortsFn =>
  (ctx: InferCtx): InferResult => {
    const cfg = (ctx.config ?? {}) as TextFormatConfig;
    const fields = (cfg.fields ?? []).filter((f) => f.length > 0);
    const inputPorts: ResolvedPort[] = [
      ...head,
      // Any record (width subtyping: `{}` accepts every record), or a wildcard.
      { name: 'values', type: RT.record({}) },
    ];
    for (const name of fields) {
      inputPorts.push({ name, type: ctx.resolvedInputs[name] ?? RT.unknown() });
    }
    inputPorts.push({ name: TRAILING_SLOT, type: RT.unknown() });
    return { inputPorts, outputPorts: [out] };
  };

export const inferTextFormat: InferPortsFn = formatterPorts(
  [{ name: 'template', type: RT.primitive('String') }],
  { name: 'text', type: RT.primitive('String') }
);

/** format_number — an arithmetic expression over the same placeholders. */
export const inferFormatNumber: InferPortsFn = formatterPorts(
  [{ name: 'template', type: RT.primitive('String') }],
  { name: 'value', type: RT.primitive('Float') }
);

/** format_record — rows of key → template, optionally over a base record. */
export const inferFormatRecord: InferPortsFn = formatterPorts(
  [
    { name: 'templates', type: RT.unknown() },
    { name: 'base', type: RT.unknown() },
    { name: 'forward', type: RT.primitive('Bool') },
  ],
  { name: 'record', type: RT.unknown() }
);

// ──────────────────────────────────────────────────────────────────────────────
// Registry — kind → inferPorts. Imported by both engine and editor.
// ──────────────────────────────────────────────────────────────────────────────

export const INFER_BY_KIND: Record<string, InferPortsFn> = {
  pack_event: inferPackEvent,
  set_data: inferSetData,
  overlive_send_chat: inferSendChat,
  scene_entity: inferSceneEntity,
  queue_events: inferQueueEvents,
  show_sequencer: inferShowSequencer,
  unpack_event: inferUnpackEvent,
  cycle: inferCycle,
  if_else: inferIfElse,
  cooldown: inferCooldown,
  regex: inferRegex,
  text_format: inferTextFormat,
  format_number: inferFormatNumber,
  format_record: inferFormatRecord,
};

export function inferForKind(kind: string): InferPortsFn | undefined {
  return INFER_BY_KIND[kind];
}

/** Convenience: resolve a kind's ports given ctx, using its inferPorts or the default. */
export function inferPortsFor(
  kind: string,
  ctx: InferCtx,
  staticPorts: PortMeta[]
): InferResult {
  const fn = INFER_BY_KIND[kind];
  return fn ? fn(ctx, staticPorts) : defaultInfer(staticPorts);
}

// Re-export so consumers can import typeTag lifting from one place if needed.
export { typeTagToResolved };
