/** The node class shape the engine expects, the `@SignalNode` display
 *  decorator, port colours, and the logic-owner check on display metadata.
 *  Re-exported from `signal.ts`. */
import type { Node, InferCtx, InferResult } from '../node.js';
import { harvestPorts } from '../node.js';
import type { SignalTypeName } from './ports.js';

// ──────────────────────────────────────────────────────────────────────────────
// SignalNodeClass — structural interface expected by the engine (Phase 2)
//
// A node class is a constructor for a `Node` subclass (see node.ts), carrying a
// static `kind`. Ports are declared as decorated members and harvested at
// class-definition time by `@SignalNode` (no static inputPorts/outputPorts arrays).
// An optional static `inferPorts` lets a node compute its resolved ports from its
// connected inputs; ordinary nodes omit it and fall back to lifting their static
// port declarations.
// ──────────────────────────────────────────────────────────────────────────────

export interface SignalNodeClass {
  readonly kind: string;
  /**
   * Opt in to DURABLE state: `this.setState(...)` is written through to the graph
   * owner's store (a behavior's `config._nodeState` / a logic row's `node_state`)
   * and restored on the next boot. Only for state a user deliberately produced and
   * expects to survive a restart — calibration offsets, captured neutral poses.
   *
   * Omitted (the default) means SCRATCH state: it lives in the running graph and is
   * dropped on teardown. Every per-frame node belongs here. Scratch state must never
   * be persisted, for two reasons: it churns a DB write per frame, and it round-trips
   * through JSON, which strips class identity — a `Blendshapes`/`NormalizedPose`
   * comes back as a plain object and blows up the first consumer that calls a method
   * on it.
   */
  readonly persistState?: boolean;
  /** Construct a fresh node instance (the engine then calls `instance.bind(...)`). */
  new (): Node;
  /** Optional shape inference from connected inputs (pack/unpack/queue). */
  inferPorts?(ctx: InferCtx): InferResult;
}

// ──────────────────────────────────────────────────────────────────────────────
// @SignalNode decorator — attaches display metadata to a node class
//
// Metadata is stored in a module-level WeakMap keyed by the class constructor.
// getNodeDisplay(cls) retrieves it without any Symbol.metadata dependency.
// ──────────────────────────────────────────────────────────────────────────────

/** Display properties rendered in the React Flow graph editor. */
export interface NodeDisplay {
  /** Human-readable node label shown in the canvas. */
  label: string;
  /** Short description shown in the node palette tooltip. */
  description?: string;
  /** Category tags — a node appears in every tab whose tag it carries. */
  tags: string[];
  /** Hex fill colour for the node header in the canvas. */
  color: string;
  /** If true the node is placed and fired by the system (a behavior
   *  manager's fixed source node), so the node palette leaves it out. */
  internal?: boolean;
  /** Which logic owners a graph of this kind may sit in (see
   *  {@link logicKindAllowed}); absent = every owner. For a node that reads
   *  context only some owners provide: the behavior it belongs to, an
   *  Action's settings, the owning entity. */
  owners?: readonly import('../types.js').LogicOwnerKind[];
  /** Which plugin account provider (`<pluginId>:<provider>`) its `Account`
   *  inputs list — one for all of them, or per input port name; absent (or
   *  a port not in the map) = Overlive accounts. */
  accountProvider?: string | Record<string, string>;
  /** Plain names for the kind's ports, by port name, as the editor shows
   *  them (plugin kinds; English). Built-in kinds leave this out: their
   *  names are translated in the editor (`signalNodes` namespace). A port
   *  not in the map shows its name humanized. */
  portLabels?: Record<string, string>;
  /** Plain names for the kind's settings (config keys that are not ports),
   *  like {@link portLabels}. */
  settingLabels?: Record<string, string>;
}

/** Per-SignalTypeName edge/handle colour used in the React Flow canvas. */
export const SIGNAL_TYPE_COLORS: Record<SignalTypeName, string> = {
  BoneRotations: '#6a9fb5',
  NormalizedPose: '#5ba45b',
  Blendshapes: '#b58a3a',
  ArkitBlendshapes: '#c47a20',
  PoseFrame: '#7a5baf',
  Float: '#a0a0a0',
  Bool: '#c87070',
  Trigger: '#888888',
  String: '#7ab8c8',
  BehaviorConfig: '#8a6aaf',
  SceneNode: '#6a8aaf',
  ComposeLayer: '#6aaf9a',
  MappingTable: '#a07050',
  InterceptorFrame: '#9a5a8a',
  BlendshapeInterceptorFrame: '#b5708a',
  Quaternion: '#5a9a7a',
  StyleDrivers: '#b06a9a',
  LandmarkList: '#7a9a6a',
  IkTargets: '#a06a9a',
  BoneConfidence: '#8aa05a',
  Account: '#9146ff',
  SpawnRef: '#c97a3a',
  SceneEntity: '#4aa0a0',
  Any: '#888888',
};

const _displayMap = new WeakMap<object, NodeDisplay>();

/**
 * Class decorator. Co-locates display metadata with the node definition AND harvests
 * the port declarations buffered by the member decorators (`@eventIn`/`@valueIn`/…).
 * It must run after the member decorators (class decorators always do) and shares the
 * same `ctx.metadata` buffer, so by the time it runs every port is registered.
 *
 * ```ts
 * @SignalNode({ label: 'Body Calibration', tags: ['calibration'], color: '#4a6a9f' })
 * export class BodyCalibration extends Node { ... }
 * ```
 */
export function SignalNode(display: NodeDisplay) {
  return function (cls: object, ctx: ClassDecoratorContext): void {
    _displayMap.set(cls, display);
    harvestPorts(cls, ctx.metadata);
  };
}

/** Returns the NodeDisplay attached by @SignalNode, or undefined if not decorated. */
export function getNodeDisplay(cls: object): NodeDisplay | undefined {
  return _displayMap.get(cls);
}

/** Whether a logic graph owned by `ownerKind` may hold a node whose
 *  display metadata is `display` (its {@link NodeDisplay.owners}; a kind
 *  without the field, or with no metadata at all, e.g. a plugin kind not
 *  installed, fits every owner). Shared by the backend check on logic writes
 *  and the node palette, which leaves such nodes out. No owner is exempt:
 *  a behavior graph is held to the list too, so a kind left out of
 *  behaviors would be refused there as well. */
export function logicKindAllowed(
  display: Pick<NodeDisplay, 'owners'> | undefined,
  ownerKind: string
): boolean {
  const owners = display?.owners as readonly string[] | undefined;
  return !owners || owners.includes(ownerKind);
}
