/**
 * The open graph's descriptor as the canvas and the node inspector show it:
 * the inference mirror (resolved, dynamic ports — the same shared inference the
 * backend engine runs) and the per-node card data. Pure; moved out of
 * SignalGraphCanvas so the node inspector in Properties (SignalNodeProperties)
 * builds the same data from the document.
 */
import { InferGraph } from '@vspark/shared/inference';
import { inferForKind } from '@vspark/shared/infer_nodes';
import {
  transportOf,
  typeTagToResolved,
  type ResolvedPort,
} from '@vspark/shared/signal_types';
import type { PortMeta } from '@vspark/shared/node';
import type { LogicOwnerKind } from '@vspark/shared/types';
import type {
  GraphDescriptor,
  NodeKindMeta,
  NodePortMeta,
  NodeStateSnapshot,
} from '@vspark/shared/signal';
import type { Node } from '@xyflow/react';
import type { InputSource, SignalNodeData } from './SignalNodeCard';

/** Reconstruct a kind's static PortMeta list from its served NodeKindMeta. */
function staticPortsOf(meta: NodeKindMeta | undefined): PortMeta[] {
  if (!meta) return [];
  const mk = (p: NodePortMeta, direction: 'in' | 'out'): PortMeta => ({
    name: p.name,
    direction,
    transport: p.transport,
    typeTag: p.typeTag,
    member: p.name,
  });
  return [
    ...meta.inputPorts.map((p) => mk(p, 'in')),
    ...meta.outputPorts.map((p) => mk(p, 'out')),
  ];
}

/**
 * Build an inference mirror of the descriptor so the editor can render resolved
 * (dynamic) ports and validate drags with the SAME shared logic the backend engine
 * uses. Edges that fail validation are skipped (mirrors the backend's load behaviour).
 */
export function buildMirror(
  descriptor: GraphDescriptor,
  kindMap: Map<string, NodeKindMeta>,
  ownerKind?: LogicOwnerKind
): InferGraph {
  const g = new InferGraph(
    inferForKind,
    (kind) => staticPortsOf(kindMap.get(kind)),
    ownerKind
  );
  for (const n of descriptor.nodes)
    g.addNode(n.id, n.kind, n.defaultConfig ?? {});
  // Fixpoint replay (see engine.fromDescriptor): adding an edge can materialise
  // dynamic ports a later edge needs, so retry the pending set until no progress.
  let pending = descriptor.edges.slice();
  for (;;) {
    const stillPending: typeof pending = [];
    let progressed = false;
    for (const e of pending) {
      const res = g.tryAddEdge({
        fromNodeId: e.fromNodeId,
        fromPort: e.fromPort,
        toNodeId: e.toNodeId,
        toPort: e.toPort,
      });
      if (res.ok) progressed = true;
      else stillPending.push(e);
    }
    pending = stillPending;
    if (pending.length === 0 || !progressed) break;
  }
  return g;
}

/** Convert a resolved port into the NodePortMeta shape the card renders. */
export function resolvedToPortMeta(p: ResolvedPort): NodePortMeta {
  const transport = transportOf(p.type);
  // Leaf tag for colour: primitive name, or 'Any' for unknown/records/events.
  let typeTag: NodePortMeta['typeTag'] = 'Any';
  let t = p.type;
  if (t.kind === 'event') t = t.payload;
  if (t.kind === 'list') t = t.element;
  if (t.kind === 'primitive') typeTag = t.name;
  return { name: p.name, resolved: p.type, typeTag, transport };
}

/** Ports for a node of an unknown kind: whatever its stored edges use, typed
 *  Any (nothing is known about them). */
export function missingKindPorts(
  descriptor: GraphDescriptor,
  nodeId: string
): { inputPorts: ResolvedPort[]; outputPorts: ResolvedPort[] } {
  const any = (name: string, transport: 'event' | 'value'): ResolvedPort => ({
    name,
    type: typeTagToResolved('Any', transport),
  });
  const ins = new Map<string, ResolvedPort>();
  const outs = new Map<string, ResolvedPort>();
  for (const e of descriptor.edges) {
    if (e.toNodeId === nodeId && !ins.has(e.toPort))
      ins.set(e.toPort, any(e.toPort, 'value'));
    if (e.fromNodeId === nodeId && !outs.has(e.fromPort))
      outs.set(e.fromPort, any(e.fromPort, 'value'));
  }
  return { inputPorts: [...ins.values()], outputPorts: [...outs.values()] };
}

/** A behavior's `config.nodeConfig`: per node, the settings the managers lay
 *  over the node's `defaultConfig`. */
export type NodeConfigOverrides = Record<
  string,
  Record<string, unknown> | undefined
>;

/** The `config.nodeConfig` of a behavior document, if it has one. */
export function nodeConfigOverridesOf(
  behavior: { config?: unknown } | undefined | null
): NodeConfigOverrides | undefined {
  const nc = (behavior?.config as { nodeConfig?: unknown } | undefined)
    ?.nodeConfig;
  return nc && typeof nc === 'object' ? (nc as NodeConfigOverrides) : undefined;
}

/**
 * The card data per node. `nodeConfigOverrides` is the owning behavior's
 * `config.nodeConfig` for a behavior's graph: its entry for a node is laid
 * over the running node's config (or, with no running graph, its
 * `defaultConfig`), so the card and the inspector show the document value
 * commitNodeSetting writes.
 */
export function buildNodes(
  descriptor: GraphDescriptor,
  kindMap: Map<string, NodeKindMeta>,
  mirror: InferGraph,
  nodeStates: Record<string, NodeStateSnapshot>,
  graphId: string,
  nodeConfigOverrides?: NodeConfigOverrides
): Node<SignalNodeData>[] {
  // Pre-compute which input ports have an incoming edge per node, and what
  // feeds each (the card shows "← source" where the field would be).
  const kindOf = new Map(descriptor.nodes.map((n) => [n.id, n.kind]));
  const connectedInputs = new Map<string, Set<string>>();
  const connectedOutputs = new Map<string, Set<string>>();
  const inputSources = new Map<string, Record<string, InputSource>>();
  for (const e of descriptor.edges) {
    if (!connectedInputs.has(e.toNodeId))
      connectedInputs.set(e.toNodeId, new Set());
    connectedInputs.get(e.toNodeId)!.add(e.toPort);
    if (!connectedOutputs.has(e.fromNodeId))
      connectedOutputs.set(e.fromNodeId, new Set());
    connectedOutputs.get(e.fromNodeId)!.add(e.fromPort);
    const srcKind = kindOf.get(e.fromNodeId);
    const sources = inputSources.get(e.toNodeId) ?? {};
    // A list input fed by several wires keeps the first.
    if (!sources[e.toPort])
      sources[e.toPort] = {
        port: e.fromPort,
        node:
          (srcKind && kindMap.get(srcKind)?.display?.label) ?? srcKind ?? '',
        kind: (srcKind && kindMap.get(srcKind)) || { kind: srcKind ?? '' },
      };
    inputSources.set(e.toNodeId, sources);
  }
  // Where each node's `scope` input comes from: This Logic (the graph's own
  // id) or something only known at run time — for name suggestions.
  const scopeSource = new Map<string, 'graph' | 'other'>();
  for (const e of descriptor.edges)
    if (e.toPort === 'scope')
      scopeSource.set(
        e.toNodeId,
        kindOf.get(e.fromNodeId) === 'logic_id' ? 'graph' : 'other'
      );

  return descriptor.nodes.map((n) => {
    const meta = kindMap.get(n.kind);
    const state = nodeStates[n.id];
    // Resolved (dynamic) ports from the inference mirror — so pack_event grows
    // named-field slots and unpack_event grows one output per record field live.
    // A kind the catalog does not know (a plugin that is not installed) has no
    // ports; it gets the ones its stored edges name, so they stay visible.
    const resolved = meta
      ? mirror.portsOf(n.id)
      : missingKindPorts(descriptor, n.id);
    const base = state?.config ?? n.defaultConfig ?? null;
    const override = nodeConfigOverrides?.[n.id];
    const config = override
      ? { ...((base as Record<string, unknown> | null) ?? {}), ...override }
      : base;
    return {
      id: n.id,
      type: 'signalNode',
      position: n.position,
      data: {
        nodeId: n.id,
        graphId,
        kind: n.kind,
        display: meta?.display,
        labelKind: meta ?? { kind: n.kind },
        missing: !meta,
        inputPorts: resolved.inputPorts.map(resolvedToPortMeta),
        outputPorts: resolved.outputPorts.map(resolvedToPortMeta),
        connectedInputPorts: [...(connectedInputs.get(n.id) ?? [])],
        connectedOutputPorts: [...(connectedOutputs.get(n.id) ?? [])],
        inputSources: inputSources.get(n.id) ?? {},
        scopeSource: scopeSource.get(n.id),
        readonly: descriptor.readonly,
        lastExecutedAt: state?.lastExecutedAt ?? null,
        portValues: state?.portValues ?? {},
        config,
      },
    };
  });
}
