/**
 * Signal graph runtime (Phase 2 — class-instance node model).
 *
 * The engine no longer dispatches a central `execute()`. Instead it WIRES live `Node`
 * instances: it provisions instrumented emitters for `@eventOut` ports, lazily-resolving
 * pull-thunks for `@valueIn`/`@listIn` ports, registers `@valueOut` thunks and `@eventIn`
 * handlers, and routes edges by their derived transport. The instrumented emitters/thunks
 * carry all the cross-cutting behaviour the old dispatcher provided: per-edge fire history
 * (`_edgeStates`) for the editor's live monitoring, the `enabled` gate, and per-node
 * try/catch error isolation.
 *
 * Topology is built by replaying a `GraphDescriptor`'s edges through an embedded
 * `InferGraph.tryAddEdge` (structural type validation). A rejected edge is skipped with a
 * warning (schema drift / hand-edited JSON). Cycles need no special handling — the
 * loop-closing edge is just another `tryAddEdge`, and runtime delivery is push/pull with
 * a re-entrancy guard on pulls.
 */

import type {
  SignalNodeClass,
  GraphDescriptor,
  NodeStateSnapshot,
  EdgeStateSnapshot,
  GraphStateSnapshot,
  Event,
} from '@vspark/shared/signal';
import { mkEvent } from '@vspark/shared/signal';
import {
  Node,
  getPortMeta,
  type GraphHost,
  type NodeBindContext,
  type Emitter,
  type Thunk,
  type PortMeta,
} from '@vspark/shared/node';
import { InferGraph } from '@vspark/shared/inference';
import { INFER_BY_KIND } from '@vspark/shared/infer_nodes';

interface RuntimeNode {
  id: string;
  kind: string;
  instance: Node;
  staticPorts: PortMeta[];
  /** @eventIn handlers by port name (set during bind). */
  handlers: Map<string, (payload: unknown) => void>;
  /** @valueOut thunks by port name (set during bind). */
  outputThunks: Map<string, Thunk<unknown>>;
  /** Resolver for dynamic value (pull) outputs (e.g. unpack_event fields), or null. */
  dynamicOutputs: ((portName: string) => unknown) | null;
  /** Node class opted into durable state (`static persistState`); else scratch. */
  persistState: boolean;
  lastInputs: Map<string, unknown>;
  lastOutputs: Map<string, unknown>;
  lastExecutedAt: number | null;
}

/** Stand-in for a node kind the registry does not know: no ports, no
 *  behaviour. See `SignalGraph.fromDescriptor`. */
class MissingNode extends Node {
  static readonly kind = '__missing__';
}

export class SignalGraph {
  /** Kinds in the descriptor the registry did not know (placeholders). */
  readonly missingKinds = new Set<string>();

  private _registry: ReadonlyMap<string, SignalNodeClass> = new Map();
  private readonly _nodes = new Map<string, RuntimeNode>();
  private readonly _infer: InferGraph;

  /** Event edges: `${fromId}\x00${fromPort}` → [{toNodeId, toPort}]. */
  private readonly _eventEdges = new Map<
    string,
    Array<{ toNodeId: string; toPort: string }>
  >();
  /** Value edges: `${toId}\x00${toPort}` → {fromId, fromPort} (single source). */
  private readonly _valueEdges = new Map<
    string,
    { fromId: string; fromPort: string }
  >();
  /** List edges: `${toId}\x00${toPort}` → [{fromId, fromPort}] (fan-in). */
  private readonly _listEdges = new Map<
    string,
    Array<{ fromId: string; fromPort: string }>
  >();
  private readonly _edgeStates = new Map<string, EdgeStateSnapshot>();

  /** Guard against infinite pull recursion (value cycles). */
  private readonly _pulling = new Set<string>();

  /**
   * Scratch state for nodes that did NOT opt into `static persistState`, keyed by
   * node id. It lives and dies with the graph and is never handed to the owner's
   * store, which keeps per-frame state (unpacked payloads, scaled visemes,
   * interceptor frames) out of SQLite — see `SignalNodeClass.persistState`.
   */
  private readonly _scratchState = new Map<string, unknown>();

  private _host: GraphHost = {};

  constructor(
    private readonly _getConfig: (nodeId: string) => unknown,
    private readonly _getState: (nodeId: string) => unknown,
    private readonly _onSetState: (nodeId: string, state: unknown) => void,
    ownerKind?: import('@vspark/shared/types').LogicOwnerKind
  ) {
    this._infer = new InferGraph(
      (kind) => INFER_BY_KIND[kind],
      (kind) => this._portsForKind(kind),
      ownerKind
    );
  }

  private _portsForKind(kind: string): PortMeta[] {
    const cls = this._registry.get(kind);
    return cls ? getPortMeta(cls) : [];
  }

  // ── construction ──────────────────────────────────────────────────────────

  static fromDescriptor(
    descriptor: GraphDescriptor,
    registry: ReadonlyMap<string, SignalNodeClass>,
    getConfig: (nodeId: string) => unknown,
    getState: (nodeId: string) => unknown,
    onSetState: (nodeId: string, state: unknown) => void,
    ownerKind?: import('@vspark/shared/types').LogicOwnerKind,
    /** Where it runs: boundary nodes (clock, interceptors) hook themselves
     *  into their host's streams on bind and leave on dispose. */
    host: GraphHost = {}
  ): SignalGraph {
    const graph = new SignalGraph(getConfig, getState, onSetState, ownerKind);
    graph._host = host;
    graph._registry = registry;

    // 1. Instantiate + bind every node. A kind the registry does not know —
    //    typically a plugin node whose plugin is not installed (or a node from
    //    a newer build) — becomes an inert placeholder with no ports, so the
    //    rest of the graph still runs. The descriptor is left untouched: once
    //    the kind is registered again the node and its edges work as before.
    const missingIds = new Set<string>();
    for (const n of descriptor.nodes) {
      const cls = registry.get(n.kind);
      if (cls) {
        graph._addNode(n.id, n.kind, cls);
      } else {
        graph._addNode(n.id, n.kind, MissingNode);
        missingIds.add(n.id);
        graph.missingKinds.add(n.kind);
      }
    }
    if (graph.missingKinds.size)
      console.warn(
        `[SignalGraph] ${descriptor.id}: unknown node kind(s) ${[
          ...graph.missingKinds,
        ]
          .map((k) => `"${k}"`)
          .join(', ')} — kept as inert placeholders (is a plugin missing?)`
      );

    // 2. Replay edges through inference; route accepted edges by derived transport.
    //    Iterate to a FIXPOINT: adding an edge can materialise new ports on the
    //    target (e.g. unpack_event grows per-field outputs once its event input
    //    resolves to a record), which a previously-unaddable edge then needs. So we
    //    retry the pending set until a full pass adds nothing. Edges still failing
    //    after that are genuinely invalid (schema drift / type mismatch) and dropped.
    // Edges touching a placeholder cannot attach (it has no ports); they stay
    // in the descriptor and are not reported as dropped.
    let pending = descriptor.edges.filter(
      (e) => !missingIds.has(e.fromNodeId) && !missingIds.has(e.toNodeId)
    );
    let lastResult = new Map<string, string>();
    for (;;) {
      const stillPending: typeof pending = [];
      let progressed = false;
      for (const e of pending) {
        const res = graph._infer.tryAddEdge({
          fromNodeId: e.fromNodeId,
          fromPort: e.fromPort,
          toNodeId: e.toNodeId,
          toPort: e.toPort,
        });
        if (res.ok) {
          graph._routeEdge(e.fromNodeId, e.fromPort, e.toNodeId, e.toPort);
          progressed = true;
        } else {
          lastResult.set(
            `${e.fromNodeId}.${e.fromPort}→${e.toNodeId}.${e.toPort}`,
            res.reason
          );
          stillPending.push(e);
        }
      }
      pending = stillPending;
      if (pending.length === 0 || !progressed) break;
    }
    for (const e of pending) {
      const key = `${e.fromNodeId}.${e.fromPort}→${e.toNodeId}.${e.toPort}`;
      console.warn(`[SignalGraph] dropped edge ${key}: ${lastResult.get(key)}`);
    }

    // 3. Start: every edge is wired, so a node may now read its inputs.
    graph._started = true;
    for (const rt of graph._nodes.values()) graph._call(rt, 'graphStarted');
    return graph;
  }

  private _started = false;

  /** Run a node lifecycle hook; one node's failure doesn't stop the rest. */
  private _call(rt: RuntimeNode, hook: 'graphStarted' | 'inputsChanged'): void {
    // A plugin that bundled its own copy of an older Node class lacks the
    // newer hooks: nothing to call.
    if (typeof rt.instance[hook] !== 'function') return;
    try {
      rt.instance[hook]();
    } catch (e) {
      console.error(`[SignalGraph] ${hook} failed for ${rt.id}:`, e);
    }
  }

  // ── change propagation ────────────────────────────────────────────────────
  //
  // Values are pulled, so nothing tells a node that an input it read earlier
  // has a new value. Most nodes don't care: they are pulled again. A node
  // that acquired something from an input (a socket on a port) does, and
  // implements `onInputsChanged`. Sources announce a change; the engine
  // follows value and list edges downstream and wakes every node it reaches.
  // Not a graph event: no port, no payload, nothing on the canvas.

  /** Value / list edges reversed: source node → the nodes that pull it. */
  private _readers: Map<string, Set<string>> | null = null;

  private _readersOf(id: string): Set<string> {
    if (!this._readers) {
      this._readers = new Map();
      const add = (from: string, key: string) => {
        const to = key.slice(0, key.indexOf('\x00'));
        let set = this._readers!.get(from);
        if (!set) this._readers!.set(from, (set = new Set()));
        set.add(to);
      };
      for (const [key, src] of this._valueEdges) add(src.fromId, key);
      for (const [key, srcs] of this._listEdges)
        for (const src of srcs) add(src.fromId, key);
    }
    return this._readers.get(id) ?? new Set();
  }

  /** Wake every node downstream of `sourceId` (not the source itself). */
  announceChange(sourceId: string): void {
    if (!this._started) return;
    const seen = new Set<string>();
    const queue = [...this._readersOf(sourceId)];
    while (queue.length) {
      const id = queue.shift()!;
      if (seen.has(id)) continue;
      seen.add(id);
      queue.push(...this._readersOf(id));
    }
    seen.delete(sourceId);
    for (const id of seen) {
      const rt = this._nodes.get(id);
      if (rt) this._call(rt, 'inputsChanged');
    }
  }

  /** The owner's config changed: any node's inline input values or a
   *  Settings field may differ, so every node is woken to re-check. */
  configChanged(): void {
    if (!this._started) return;
    for (const rt of this._nodes.values()) this._call(rt, 'inputsChanged');
  }

  private _addNode(id: string, kind: string, cls: SignalNodeClass): void {
    const instance = new cls();
    const rt: RuntimeNode = {
      id,
      kind,
      instance,
      staticPorts: getPortMeta(cls),
      handlers: new Map(),
      outputThunks: new Map(),
      dynamicOutputs: null,
      persistState: cls.persistState === true,
      lastInputs: new Map(),
      lastOutputs: new Map(),
      lastExecutedAt: null,
    };
    this._nodes.set(id, rt);
    this._infer.addNode(id, kind, this._getConfig(id) ?? {});
    instance.bind(this._makeBindContext(rt));
  }

  /** Record an accepted edge in the transport-specific routing map. */
  private _routeEdge(
    fromId: string,
    fromPort: string,
    toId: string,
    toPort: string
  ): void {
    const transport = this._inputTransport(toId, toPort);
    if (transport === 'event') {
      const key = `${fromId}\x00${fromPort}`;
      let arr = this._eventEdges.get(key);
      if (!arr) this._eventEdges.set(key, (arr = []));
      arr.push({ toNodeId: toId, toPort });
    } else if (transport === 'list') {
      const key = `${toId}\x00${toPort}`;
      let arr = this._listEdges.get(key);
      if (!arr) this._listEdges.set(key, (arr = []));
      arr.push({ fromId, fromPort });
    } else {
      this._valueEdges.set(`${toId}\x00${toPort}`, { fromId, fromPort });
    }
  }

  /** Transport of a target input port, from the resolved inference graph. */
  private _inputTransport(
    nodeId: string,
    port: string
  ): 'event' | 'value' | 'list' {
    const t = this._infer.inputType(nodeId, port);
    if (t?.kind === 'event') return 'event';
    if (t?.kind === 'list') return 'list';
    return 'value';
  }

  // ── bind context (per node) ──────────────────────────────────────────────

  private _makeBindContext(rt: RuntimeNode): NodeBindContext {
    const self = this;
    return {
      selfId: rt.id,
      host: self._host,
      announceChange: () => self.announceChange(rt.id),
      // Live getter (not a snapshot): node config resolves on every access, so a
      // `settings` node — and any node reading `this.config` — picks up
      // hot-applied edits to the owning behavior's config without a graph rebuild.
      get config() {
        return (self._getConfig(rt.id) ?? {}) as Record<string, unknown>;
      },
      getState: <T>() => self._readState(rt) as T,
      setState: (s) => self._writeState(rt, s),
      isEnabled: () =>
        (self._getConfig(rt.id) as Record<string, unknown> | null)?.enabled !==
        false,
      makeEmitter: (portName) => self._makeEmitter(rt, portName),
      makeDynamicEmitter: (portName) => self._makeEmitter(rt, portName),
      valueThunk: (portName) => self._valueThunk(rt.id, portName),
      listThunk: (portName) => self._listThunk(rt.id, portName),
      dynamicValueThunk: (portName) => self._valueThunk(rt.id, portName),
      registerOutputThunk: (portName, fn) => {
        rt.outputThunks.set(portName, fn);
      },
      registerHandler: (portName, fn) => {
        rt.handlers.set(portName, fn);
      },
      registerDynamicOutputs: (resolve) => {
        rt.dynamicOutputs = resolve;
      },
    };
  }

  /**
   * Instrumented emitter for an @eventOut port. Wraps the raw payload in an
   * `Event<T>` (the single wrapping point for node-produced events; external
   * producers/managers pass a pre-wrapped Event straight to `fire`). Then records
   * the output and pushes downstream. A node author writes `this.out.emit(payload)`;
   * downstream @eventIn handlers receive the `Event<T>`.
   */
  private _makeEmitter(rt: RuntimeNode, portName: string): Emitter<unknown> {
    return {
      emit: (value: unknown) => {
        const ev: Event<unknown> = _isEvent(value) ? value : mkEvent(value);
        rt.lastOutputs.set(portName, ev);
        this.fire(rt.id, portName, ev);
      },
    };
  }

  /** Pull thunk for a value input: lazily resolves the wired source (or config fallback). */
  private _valueThunk(toId: string, toPort: string): Thunk<unknown> {
    return () => {
      const src = this._valueEdges.get(`${toId}\x00${toPort}`);
      let v: unknown;
      if (src) v = this._pullFrom(src.fromId, src.fromPort);
      // Auto-fallback to config.<port> when unconnected or the source yields undefined.
      if (v === undefined) {
        const cfg = (this._getConfig(toId) ?? {}) as Record<string, unknown>;
        v = cfg[toPort];
      }
      const rt = this._nodes.get(toId);
      rt?.lastInputs.set(toPort, v);
      return v;
    };
  }

  /** Gather thunk for a list input: pulls every connected source into an array. */
  private _listThunk(toId: string, toPort: string): Thunk<unknown[]> {
    return () => {
      const sources = this._listEdges.get(`${toId}\x00${toPort}`) ?? [];
      const out = sources
        .map((s) => this._pullFrom(s.fromId, s.fromPort))
        .filter((v) => v !== undefined);
      const rt = this._nodes.get(toId);
      rt?.lastInputs.set(toPort, out);
      return out;
    };
  }

  /** Resolve one output value of a source node (its @valueOut thunk or dynamic resolver). */
  private _pullFrom(fromId: string, fromPort: string): unknown {
    const rt = this._nodes.get(fromId);
    if (!rt) return undefined;
    const thunk =
      rt.outputThunks.get(fromPort) ??
      (rt.dynamicOutputs ? () => rt.dynamicOutputs!(fromPort) : undefined);
    if (!thunk) return undefined;
    const guardKey = `${fromId}\x00${fromPort}`;
    if (this._pulling.has(guardKey)) return rt.lastOutputs.get(fromPort);
    this._pulling.add(guardKey);
    try {
      const v = thunk();
      rt.lastOutputs.set(fromPort, v);
      return v;
    } catch (err) {
      console.error(
        `[SignalGraph pull] ${fromId}.${fromPort} (${rt.kind}):`,
        err
      );
      return undefined;
    } finally {
      this._pulling.delete(guardKey);
    }
  }

  // ── teardown ──────────────────────────────────────────────────────────────

  /** Tear down the graph: call each node's `unbind()` so nodes can release
   *  external resources (e.g. `set_data` clears its data-channel entries).
   *  Called by graph hosts on stop / reconcile. Errors are isolated per node. */
  dispose(): void {
    for (const rt of this._nodes.values()) {
      try {
        rt.instance.unbind();
      } catch (e) {
        console.error(`[SignalGraph] unbind failed for ${rt.id}:`, e);
      }
    }
  }

  // ── execution ─────────────────────────────────────────────────────────────

  /** Push an event from `fromId.fromPort` to every subscribed @eventIn handler. */
  fire(fromId: string, fromPort: string, value: unknown): void {
    const key = `${fromId}\x00${fromPort}`;
    for (const { toNodeId, toPort } of this._eventEdges.get(key) ?? []) {
      const edgeKey = `${fromId}:${fromPort}:${toNodeId}:${toPort}`;
      this._edgeStates.set(edgeKey, {
        lastFiredAt: Date.now(),
        lastValue: _summarise(value),
      });
      this._deliverEvent(toNodeId, toPort, value);
    }
  }

  /**
   * Deliver a value directly to a node's event-input port from outside the topology
   * (external sources like OverliveManager that have no upstream edge).
   */
  deliverExternal(nodeId: string, portName: string, value: unknown): void {
    this._deliverEvent(nodeId, portName, value);
  }

  private _deliverEvent(
    toNodeId: string,
    toPort: string,
    value: unknown
  ): void {
    const rt = this._nodes.get(toNodeId);
    if (!rt) return;
    // Enabled gate (mirrors the old dispatcher's skip).
    const cfg = this._getConfig(toNodeId) as Record<string, unknown> | null;
    if (cfg?.enabled === false) return;

    rt.lastInputs.set(toPort, value);
    const handler = rt.handlers.get(toPort);
    if (!handler) return;
    try {
      handler(value);
      rt.lastExecutedAt = Date.now();
    } catch (err) {
      console.error(`[SignalGraph] ${toNodeId}.${toPort} (${rt.kind}):`, err);
    }
  }

  // ── state access ──────────────────────────────────────────────────────────

  setNodeState(nodeId: string, state: unknown): void {
    const rt = this._nodes.get(nodeId);
    if (!rt) return void this._onSetState(nodeId, state);
    this._writeState(rt, state);
  }

  getNodeState(nodeId: string): unknown {
    const rt = this._nodes.get(nodeId);
    return rt ? this._readState(rt) : this._getState(nodeId);
  }

  /** Durable nodes read from the owner's store; everything else from scratch. */
  private _readState(rt: RuntimeNode): unknown {
    return rt.persistState
      ? this._getState(rt.id)
      : this._scratchState.get(rt.id);
  }

  /** Counterpart of `_readState` — only durable nodes reach the owner's store. */
  private _writeState(rt: RuntimeNode, state: unknown): void {
    if (rt.persistState) this._onSetState(rt.id, state);
    else this._scratchState.set(rt.id, state);
  }

  // ── inspection ────────────────────────────────────────────────────────────

  /** Resolve a node's value input NOW — the wired source if any, else the
   *  config fallback — exactly as the node itself would pull it. For hosts that
   *  match external events against a node's inputs (the HotkeyManager reads a
   *  `system_hotkey`'s combo this way, so a combo wired from a `settings` node
   *  matches like an inline one). */
  pullInput(nodeId: string, portName: string): unknown {
    if (!this._nodes.has(nodeId)) return undefined;
    return this._valueThunk(nodeId, portName)();
  }

  peekInput(nodeId: string, portName: string): unknown {
    return this._nodes.get(nodeId)?.lastInputs.get(portName);
  }

  peekOutput(nodeId: string, portName: string): unknown {
    return this._nodes.get(nodeId)?.lastOutputs.get(portName);
  }

  getStates(): GraphStateSnapshot {
    const nodes: Record<string, NodeStateSnapshot> = {};
    for (const [id, node] of this._nodes) {
      const portValues: Record<string, unknown> = {};
      for (const [k, v] of node.lastOutputs)
        portValues[`out:${k}`] = _summarise(v);
      for (const [k, v] of node.lastInputs)
        portValues[`in:${k}`] = _summarise(v);
      nodes[id] = {
        lastExecutedAt: node.lastExecutedAt,
        portValues,
        config: this._getConfig(id),
      };
    }
    const edges: Record<string, EdgeStateSnapshot> = Object.fromEntries(
      this._edgeStates
    );
    return { nodes, edges };
  }
}

function _isEvent(v: unknown): v is Event<unknown> {
  return (
    typeof v === 'object' && v !== null && 'payload' in v && 'timestamp' in v
  );
}

function _summarise(v: unknown): unknown {
  if (v === null || v === undefined) return v;
  if (typeof v === 'object' && 'payload' in (v as object)) {
    const ev = v as { payload: unknown; timestamp: number };
    return {
      _event: true,
      timestamp: ev.timestamp,
      kind:
        (ev.payload as { constructor?: { name?: string } })?.constructor
          ?.name ?? typeof ev.payload,
    };
  }
  if (typeof v === 'object')
    return { _object: true, keys: Object.keys(v as object).slice(0, 8) };
  return v;
}
