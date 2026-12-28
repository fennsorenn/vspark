import { useEffect, useMemo, useCallback, useState, useRef } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  useReactFlow,
  ReactFlowProvider,
  applyNodeChanges,
  type Node,
  type Edge,
  type NodeTypes,
  type EdgeTypes,
  type Connection,
  type NodeChange,
  type EdgeChange,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { SIGNAL_TYPE_COLORS, edgeKey } from '@vspark/shared/signal';
import type {
  GraphDescriptor,
  NodeKindMeta,
  NodePortMeta,
  NodeStateSnapshot,
  GraphStateSnapshot,
  GraphNodeDescriptor,
  GraphEdgeDescriptor,
} from '@vspark/shared/signal';
import { InferGraph } from '@vspark/shared/inference';
import { refusalText } from './connectRefusal';
import { inferForKind } from '@vspark/shared/infer_nodes';
import {
  transportOf,
  typeTagToResolved,
  type ResolvedPort,
} from '@vspark/shared/signal_types';
import type { PortMeta } from '@vspark/shared/node';
import type { LogicOwnerKind } from '@vspark/shared/types';
import {
  commitGraphEdge,
  commitGraphEdgeDelete,
  commitGraphNode,
  commitGraphNodePosition,
  commitGraphNodeConfig,
  commitGraphNodeDelete,
  commitGraphPaste,
  previewGraphNodePosition,
} from '../../../mesh/logicWrites';
import { SignalNodeCard } from './SignalNodeCard';
import type { InputSource, SignalNodeData } from './SignalNodeCard';
import { FlashEdge } from './FlashEdge';
import type { FlashEdgeData } from './FlashEdge';
import { useEditorStore } from '../../../store/editorStore';
import { api, getSignalGraphStates } from '../../../api/client';
import {
  OWN_CLIPBOARD_KEYS_CLASS,
  copyToClipboard,
  pasteFromClipboard,
} from '../../../clipboard';
import { HelpButton } from '../../../help/HelpButton';
import { useLogicRecord } from '../../../mesh/hooks';
import { LogicGraphHeader } from './LogicGraphHeader';
import { GraphLegend } from './GraphLegend';
import { StartPrompt } from './StartPrompt';

import { randomUUID } from '@fennsorenn/mesh';
/** Mint a short, unique-enough node id for pasted nodes. Graph descriptor
 *  node ids are arbitrary strings (not constrained to UUIDs); using a
 *  short random keeps the canvas readable when inspecting via dev tools. */
function randomNodeId(): string {
  return `n_${Math.random().toString(36).slice(2, 10)}`;
}

// ──────────────────────────────────────────────────────────────────────────────
// Stable type registries (must be outside component to avoid identity changes)
// ──────────────────────────────────────────────────────────────────────────────

const NODE_TYPES: NodeTypes = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  signalNode: SignalNodeCard as any,
};

const EDGE_TYPES: EdgeTypes = {
  flashEdge: FlashEdge,
};

/** MIME-ish key used by the NodePalette drag-source → canvas drop-target wiring. */
export const PALETTE_DRAG_KIND = 'application/x-vspark-signal-node-kind';

// ──────────────────────────────────────────────────────────────────────────────
// Descriptor → React Flow conversion
// ──────────────────────────────────────────────────────────────────────────────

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
function buildMirror(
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
function resolvedToPortMeta(p: ResolvedPort): NodePortMeta {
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

function buildNodes(
  descriptor: GraphDescriptor,
  kindMap: Map<string, NodeKindMeta>,
  mirror: InferGraph,
  nodeStates: Record<string, NodeStateSnapshot>,
  graphId: string
): Node<SignalNodeData>[] {
  // Pre-compute which input ports have an incoming edge per node, and what
  // feeds each (the card shows "← source" where the field would be).
  const kindOf = new Map(descriptor.nodes.map((n) => [n.id, n.kind]));
  const connectedInputs = new Map<string, Set<string>>();
  const inputSources = new Map<string, Record<string, InputSource>>();
  for (const e of descriptor.edges) {
    if (!connectedInputs.has(e.toNodeId))
      connectedInputs.set(e.toNodeId, new Set());
    connectedInputs.get(e.toNodeId)!.add(e.toPort);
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
        inputSources: inputSources.get(n.id) ?? {},
        scopeSource: scopeSource.get(n.id),
        readonly: descriptor.readonly,
        lastExecutedAt: state?.lastExecutedAt ?? null,
        portValues: state?.portValues ?? {},
        config: state?.config ?? n.defaultConfig ?? null,
      },
    };
  });
}

/** Merge a freshly-built node list into the existing React Flow node list,
 *  preserving the prior node object (and therefore React Flow's internal
 *  `selected` / `dragging` / measured `width|height` flags) when no
 *  user-visible field changed. New ids append at the end of `prev`'s order
 *  for stability; removed ids drop out. */
function mergeNodes<T extends Node>(prev: T[], next: T[]): T[] {
  const nextById = new Map(next.map((n) => [n.id, n] as const));
  const out: T[] = [];
  const seen = new Set<string>();
  for (const p of prev) {
    const n = nextById.get(p.id);
    if (!n) continue; // removed
    seen.add(p.id);
    // Reuse the prior object unless data / position / type changed.
    const dataSame = shallowEqual(
      p.data as Record<string, unknown>,
      n.data as Record<string, unknown>
    );
    // A node the user is dragging keeps ITS position: the descriptor's is a
    // frame behind (the drag previews, it does not commit until release), so
    // taking `next`'s here would snap the node back under the pointer on any
    // unrelated rebuild — the 500ms state poll, or another tab's edit.
    const posSame =
      p.dragging === true ||
      (p.position?.x === n.position?.x && p.position?.y === n.position?.y);
    if (dataSame && posSame && p.type === n.type) {
      out.push(p);
    } else {
      // Preserve selected/dragging by spreading prev first, then overwriting
      // the changed fields.
      out.push({
        ...p,
        ...n,
        // selected lives on the React Flow side; explicitly carry it.
        selected: p.selected,
      } as T);
    }
  }
  for (const n of next) {
    if (!seen.has(n.id)) out.push(n);
  }
  return out;
}

/** Edge counterpart of mergeNodes. Same selection-preservation goal. */
function mergeEdges<T extends Edge>(prev: T[], next: T[]): T[] {
  const nextById = new Map(next.map((e) => [e.id, e] as const));
  const out: T[] = [];
  const seen = new Set<string>();
  for (const p of prev) {
    const n = nextById.get(p.id);
    if (!n) continue;
    seen.add(p.id);
    const dataSame = shallowEqual(
      p.data as Record<string, unknown>,
      n.data as Record<string, unknown>
    );
    if (
      dataSame &&
      p.source === n.source &&
      p.target === n.target &&
      p.sourceHandle === n.sourceHandle &&
      p.targetHandle === n.targetHandle &&
      p.type === n.type
    ) {
      out.push(p);
    } else {
      out.push({ ...p, ...n, selected: p.selected } as T);
    }
  }
  for (const e of next) {
    if (!seen.has(e.id)) out.push(e);
  }
  return out;
}

/** Single-level value compare. Good enough for the data objects in
 *  buildNodes/buildEdges, which are flat records of scalars + small arrays. */
function shallowEqual(
  a: Record<string, unknown> | undefined,
  b: Record<string, unknown> | undefined
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    const av = a[k];
    const bv = b[k];
    if (av === bv) continue;
    // Arrays of scalars and tiny objects: compare via JSON. Worst-case the
    // node carries portValues (could be big); accept the cost — these are
    // single-graph rates, not per-frame.
    if (typeof av === 'object' || typeof bv === 'object') {
      if (JSON.stringify(av) !== JSON.stringify(bv)) return false;
    } else {
      return false;
    }
  }
  return true;
}

function buildEdges(
  descriptor: GraphDescriptor,
  mirror: InferGraph,
  flashingEdges: ReadonlySet<string>,
  edgeValues: Record<string, unknown>
): Edge<FlashEdgeData>[] {
  return descriptor.edges.map((e) => {
    const srcType = mirror.outputType(e.fromNodeId, e.fromPort);
    const srcPort = srcType
      ? resolvedToPortMeta({ name: e.fromPort, type: srcType })
      : undefined;
    const color = srcPort
      ? SIGNAL_TYPE_COLORS[srcPort.typeTag as keyof typeof SIGNAL_TYPE_COLORS]
      : '#888';
    const isValue = srcPort?.transport !== 'event';
    const edgeKey = `${e.fromNodeId}:${e.fromPort}:${e.toNodeId}:${e.toPort}`;
    return {
      id: edgeKey,
      source: e.fromNodeId,
      sourceHandle: `out-${e.fromPort}`,
      target: e.toNodeId,
      targetHandle: `in-${e.toPort}`,
      type: 'flashEdge',
      data: {
        color,
        isValue,
        flashing: flashingEdges.has(edgeKey),
        lastValue: edgeValues[edgeKey],
      } satisfies FlashEdgeData,
    };
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// Canvas
// ──────────────────────────────────────────────────────────────────────────────

interface Props {
  graphId: string;
  kindMeta: NodeKindMeta[];
}

export function SignalGraphCanvas(props: Props) {
  // React Flow's screenToFlowPosition needs to run inside the provider.
  return (
    <ReactFlowProvider>
      <SignalGraphCanvasInner {...props} />
    </ReactFlowProvider>
  );
}

function SignalGraphCanvasInner({ graphId, kindMeta }: Props) {
  const { t } = useTranslation('signalGraph');
  const setSelectedSignalNode = useEditorStore((s) => s.setSelectedSignalNode);
  const setActiveLogicWritable = useEditorStore(
    (s) => s.setActiveLogicWritable
  );
  const { screenToFlowPosition } = useReactFlow();

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [descriptor, setDescriptor] = useState<GraphDescriptor | null>(null);
  const [nodeStates, setNodeStates] = useState<
    Record<string, NodeStateSnapshot>
  >({});
  const [flashingEdges, setFlashingEdges] = useState<ReadonlySet<string>>(
    new Set()
  );
  const [edgeValues, setEdgeValues] = useState<Record<string, unknown>>({});
  // Local mirror of writable so JSX re-renders when the descriptor source resolves.
  const [writable, setWritable] = useState(false);
  // Owner scope of the loaded graph — threaded into inference so scope-aware
  // nodes (scene_entity) resolve the right port types in the editor.
  const [ownerKind, setOwnerKind] = useState<LogicOwnerKind | undefined>(
    undefined
  );
  // Transient banner shown when a drag connection is refused by type inference.
  const [rejectMsg, setRejectMsg] = useState<{
    text: string;
    raw: string;
  } | null>(null);

  const writableRef = useRef(false);
  // The rendered descriptor, for the change handlers: React Flow hands back ids
  // and positions, and the element write needs the rest of the record.
  const descriptorRef = useRef<GraphDescriptor | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  // Track previous edge timestamps to detect new firings
  const prevEdgeFiredAt = useRef<Record<string, number | null>>({});
  // Keep timers for clearing individual flashes
  const flashTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
  );

  const kindMap = useMemo(
    () => new Map(kindMeta.map((m) => [m.kind, m])),
    [kindMeta]
  );

  // Inference mirror — rebuilt whenever the descriptor changes. Drives dynamic
  // port rendering (buildNodes/buildEdges) and drag-time validation (handleConnect),
  // using the same shared inference the backend engine runs.
  const mirror = useMemo(
    () => (descriptor ? buildMirror(descriptor, kindMap, ownerKind) : null),
    [descriptor, kindMap, ownerKind]
  );
  descriptorRef.current = descriptor;

  // Show the connection-rejected banner (fired by handleConnect). It stays
  // until the next action on the canvas (a press anywhere on it, or its ×):
  // a reason that vanishes while being read teaches nothing.
  useEffect(() => {
    const onReject = (e: Event) => {
      const detail = (e as CustomEvent<{ reason: string; text?: string }>)
        .detail;
      if (detail?.reason)
        setRejectMsg({
          text: detail.text ?? detail.reason,
          raw: detail.reason,
        });
    };
    window.addEventListener('vspark:graph-connect-rejected', onReject);
    return () =>
      window.removeEventListener('vspark:graph-connect-rejected', onReject);
  }, []);

  // A logic graph is READ FROM THE REPLICA, which the mesh keeps current:
  // another tab's edit — a moved node, a new edge — lands here without a
  // refetch, which is the point of keying the descriptor's elements.
  const storeRecord = useLogicRecord(graphId);

  // A running graph with no document (none should remain since behaviors
  // store theirs, migration 047): fetched from the managers, read-only.
  const [behaviorDescriptor, setBehaviorDescriptor] =
    useState<GraphDescriptor | null>(null);
  useEffect(() => {
    if (!graphId || storeRecord) return;
    let cancelled = false;
    void api
      .getSignalGraphs()
      .then((all) => {
        const match = all.find((g) => g.id === graphId);
        if (match && !cancelled) setBehaviorDescriptor(match);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [graphId, storeRecord]);

  useEffect(() => {
    if (storeRecord) {
      writableRef.current = true;
      setWritable(true);
      setActiveLogicWritable(true);
      // A behavior's graph runs attached to its scene node (scene_entity is
      // a SceneNode there), like the manager's own inference.
      setOwnerKind(
        storeRecord.ownerKind === 'behavior'
          ? 'scene_node'
          : (storeRecord.ownerKind as LogicOwnerKind) || undefined
      );
      setDescriptor({
        ...storeRecord.descriptor,
        id: storeRecord.id,
        label: storeRecord.name,
        readonly: false,
      });
      return;
    }
    if (behaviorDescriptor) {
      writableRef.current = false;
      setWritable(false);
      setActiveLogicWritable(false);
      setOwnerKind('scene_node');
      setDescriptor(behaviorDescriptor);
    }
  }, [storeRecord, behaviorDescriptor, setActiveLogicWritable]);

  // Clear writable flag on unmount (so leaving the graph view also clears).
  useEffect(
    () => () => {
      setActiveLogicWritable(false);
    },
    [setActiveLogicWritable]
  );

  // Poll graph states at ~500ms for live monitoring.
  useEffect(() => {
    if (!graphId) return;
    let cancelled = false;

    const poll = async () => {
      let snapshot: GraphStateSnapshot;
      try {
        snapshot = await getSignalGraphStates(graphId);
      } catch {
        return;
      }
      if (cancelled) return;

      setNodeStates(snapshot.nodes);

      const newValues: Record<string, unknown> = {};
      const toFlash: string[] = [];

      for (const [key, state] of Object.entries(snapshot.edges)) {
        newValues[key] = state.lastValue;
        const prev = prevEdgeFiredAt.current[key];
        if (state.lastFiredAt !== null && state.lastFiredAt !== prev) {
          toFlash.push(key);
          prevEdgeFiredAt.current[key] = state.lastFiredAt;
        }
      }

      setEdgeValues(newValues);

      if (toFlash.length > 0) {
        setFlashingEdges((prev) => {
          const next = new Set(prev);
          for (const k of toFlash) {
            next.add(k);
            const existing = flashTimers.current.get(k);
            if (existing) clearTimeout(existing);
            flashTimers.current.set(
              k,
              setTimeout(() => {
                setFlashingEdges((s) => {
                  const n = new Set(s);
                  n.delete(k);
                  return n;
                });
                flashTimers.current.delete(k);
              }, 600)
            );
          }
          return next;
        });
      }
    };

    poll();
    const iv = setInterval(poll, 500);
    return () => {
      cancelled = true;
      clearInterval(iv);
      // eslint-disable-next-line react-hooks/exhaustive-deps
      for (const t of flashTimers.current.values()) clearTimeout(t);
    };
  }, [graphId]);

  // Rebuild React Flow nodes whenever descriptor or states change.
  //
  // Naïve setNodes(buildNodes(...)) here clobbers React Flow's internal
  // per-node `selected` / `dragging` flags every time the 500ms poll
  // updates nodeStates — selecting a noodle then mousing away would clear
  // the selection on the next tick. Instead merge by id: keep the existing
  // node object (preserving selected/etc.) and only replace `data` /
  // `position` when those actually changed.
  useEffect(() => {
    if (!descriptor || !mirror) return;
    setNodes((prev) =>
      mergeNodes(
        prev,
        buildNodes(descriptor, kindMap, mirror, nodeStates, graphId) as Node[]
      )
    );
  }, [descriptor, kindMap, mirror, nodeStates, setNodes, graphId]);

  // Rebuild edges whenever flashing or values change (separate from nodes for perf).
  // Same selection-preservation rationale as nodes above: merge by id rather
  // than rebuild, so React Flow's per-edge selected flag survives the poll.
  useEffect(() => {
    if (!descriptor || !mirror) return;
    setEdges((prev) =>
      mergeEdges(
        prev,
        buildEdges(descriptor, mirror, flashingEdges, edgeValues) as Edge[]
      )
    );
  }, [descriptor, mirror, flashingEdges, edgeValues, setEdges]);

  // ── persistence ─────────────────────────────────────────────────────────
  //
  // There is none here any more. Every edit below commits the ELEMENT it
  // changes (`descriptor.nodes.<id>`, `descriptor.edges.<key>`) through
  // mesh/logicWrites, and the replica hands it straight back. The old
  // shape — mutate a local copy, debounce a PUT of the whole descriptor — is
  // what made two people editing one graph overwrite each other, and it needed
  // a flush-on-unmount to avoid losing the last edit.

  // ── React Flow event handlers ───────────────────────────────────────────

  /**
   * onNodesChange handles selection + dragging in-place. For drags we let
   * React Flow update the visual node first, then mirror the new position
   * into the descriptor on dragend (the 'position' change with dragging=false).
   */
  const handleNodesChange = useCallback(
    (changes: NodeChange[]) => {
      onNodesChange(changes);
      if (!writableRef.current) return;
      const positionEnds = changes.filter(
        (c) => c.type === 'position' && c.dragging === false && c.position
      ) as Array<
        NodeChange & { id: string; position: { x: number; y: number } }
      >;
      const removals = changes.filter((c) => c.type === 'remove') as Array<
        NodeChange & { id: string }
      >;
      // Mid-drag positions ride the preview channel: other tabs watch the node
      // move, and only the release is model state (one undo step per drag).
      const dragging = changes.filter(
        (c) => c.type === 'position' && c.dragging === true && c.position
      ) as Array<
        NodeChange & { id: string; position: { x: number; y: number } }
      >;
      const cur = descriptorRef.current;
      const known = (id: string) => !!cur?.nodes.some((n) => n.id === id);
      // Position only: re-sending the whole node would write back a literal
      // another tab changed during the drag.
      for (const c of dragging)
        if (known(c.id)) previewGraphNodePosition(graphId, c.id, c.position);
      if (positionEnds.length === 0 && removals.length === 0) return;
      for (const c of positionEnds)
        if (known(c.id)) commitGraphNodePosition(graphId, c.id, c.position);
      if (removals.length > 0)
        commitGraphNodeDelete(
          graphId,
          removals.map((c) => c.id),
          cur?.edges ?? []
        );
    },
    [onNodesChange, graphId]
  );

  const handleEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      onEdgesChange(changes);
      if (!writableRef.current) return;
      const removals = changes.filter((c) => c.type === 'remove') as Array<
        EdgeChange & { id: string }
      >;
      if (removals.length === 0) return;
      const removeIds = new Set(removals.map((c) => c.id));
      // React Flow's edge id IS the derived key, so a removal names its element.
      for (const e of descriptorRef.current?.edges ?? [])
        if (removeIds.has(edgeKey(e))) commitGraphEdgeDelete(graphId, e);
    },
    [onEdgesChange, graphId]
  );

  const handleConnect = useCallback(
    (conn: Connection) => {
      if (!writableRef.current) return;
      if (
        !conn.source ||
        !conn.target ||
        !conn.sourceHandle ||
        !conn.targetHandle
      )
        return;
      // sourceHandle looks like "out-portName", targetHandle "in-portName".
      const fromPort = conn.sourceHandle.replace(/^out-/, '');
      const toPort = conn.targetHandle.replace(/^in-/, '');

      // Validate the connection through the same shared inference the backend uses.
      // tryAddEdge on a throwaway clone so a rejection leaves no state behind; on
      // success we still mutate the descriptor (the mirror is rebuilt from it).
      if (mirror) {
        const res = mirror.tryAddEdge({
          fromNodeId: conn.source,
          fromPort,
          toNodeId: conn.target,
          toPort,
        });
        if (!res.ok) {
          // Surface the reason; reject the drop (no descriptor mutation).
          window.dispatchEvent(
            new CustomEvent('vspark:graph-connect-rejected', {
              detail: {
                reason: res.reason,
                text: refusalText(
                  mirror.outputType(conn.source, fromPort),
                  mirror.inputType(conn.target, toPort),
                  res.reason,
                  t
                ),
              },
            })
          );
          console.warn(`[SignalGraphCanvas] connection refused: ${res.reason}`);
          return;
        }
      }

      // Edge transport derives from the target input port's resolved type
      // (list target → 'list' fan-in), else the source output's transport.
      const srcType = mirror?.outputType(conn.source, fromPort);
      const dstType = mirror?.inputType(conn.target, toPort);
      const edgeKind: GraphEdgeDescriptor['kind'] =
        dstType && transportOf(dstType) === 'list'
          ? 'list'
          : srcType && transportOf(srcType) === 'event'
            ? 'event'
            : 'value';

      const edge: GraphEdgeDescriptor = {
        fromNodeId: conn.source,
        fromPort,
        toNodeId: conn.target,
        toPort,
        kind: edgeKind,
      };
      // No duplicate check needed: the key is derived from the endpoints, so
      // re-drawing the same connection writes the same path.
      commitGraphEdge(graphId, edge);
    },
    [graphId, mirror, t]
  );

  /**
   * Inline-literal edits from SignalNodeCard arrive here via a window-level
   * custom event because the card is rendered by React Flow and can't easily
   * receive a fresh closure without a re-render storm. The mutateDescriptor
   * call already short-circuits when the graph isn't writable, so attaching
   * unconditionally is safe.
   */
  useEffect(() => {
    const onLiteralChange = (e: Event) => {
      const ce = e as CustomEvent<{
        graphId: string;
        nodeId: string;
        portName: string;
        value: unknown;
      }>;
      const d = ce.detail;
      if (!d || d.graphId !== graphId) return;
      if (!writableRef.current) return;
      commitGraphNodeConfig(graphId, d.nodeId, d.portName, d.value);
    };
    window.addEventListener(
      'vspark:project-graph-literal',
      onLiteralChange as EventListener
    );
    return () =>
      window.removeEventListener(
        'vspark:project-graph-literal',
        onLiteralChange as EventListener
      );
  }, [graphId]);

  // ── Drop from palette ──────────────────────────────────────────────────

  const handleDragOver = useCallback((e: React.DragEvent) => {
    if (!writableRef.current) return;
    if (e.dataTransfer.types.includes(PALETTE_DRAG_KIND)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    }
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      if (!writableRef.current) return;
      const kind = e.dataTransfer.getData(PALETTE_DRAG_KIND);
      if (!kind) return;
      e.preventDefault();
      const meta = kindMap.get(kind);
      if (!meta) return;
      const position = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      const id = `${kind}_${cryptoRandom()}`;
      const newNode: GraphNodeDescriptor = {
        id,
        kind,
        position,
        defaultConfig: {},
      };
      commitGraphNode(graphId, newNode);
    },
    [kindMap, graphId, screenToFlowPosition]
  );

  // ── click to place (palette card, start prompt) ────────────────────────
  //
  // The node lands in the middle of the visible canvas; repeated clicks step
  // it down-right a little so they don't stack on one spot.
  const flowAreaRef = useRef<HTMLDivElement>(null);
  const placeCount = useRef(0);
  const placeNode = useCallback(
    (kind: string) => {
      if (!writableRef.current || !kindMap.has(kind)) return;
      const box = flowAreaRef.current?.getBoundingClientRect();
      if (!box) return;
      const step = (placeCount.current++ % 6) * 24;
      const centre = screenToFlowPosition({
        x: box.left + box.width / 2,
        y: box.top + box.height / 2,
      });
      commitGraphNode(graphId, {
        id: `${kind}_${cryptoRandom()}`,
        kind,
        // Roughly centre the card (about 200×60) on that point.
        position: { x: centre.x - 100 + step, y: centre.y - 30 + step },
        defaultConfig: {},
      });
    },
    [kindMap, graphId, screenToFlowPosition]
  );
  const placeRequest = useEditorStore((s) => s.placeSignalNodeRequest);
  const requestPlace = useEditorStore((s) => s.requestPlaceSignalNode);
  useEffect(() => {
    if (!placeRequest) return;
    placeNode(placeRequest.kind);
    requestPlace(null);
  }, [placeRequest, placeNode, requestPlace]);
  useEffect(() => {
    placeCount.current = 0;
  }, [graphId]);

  // ── selection ──────────────────────────────────────────────────────────

  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => setSelectedSignalNode(node.id),
    [setSelectedSignalNode]
  );

  const onPaneClick = useCallback(
    () => setSelectedSignalNode(null),
    [setSelectedSignalNode]
  );

  // The selected wire goes to the side panel (with Remove), so a selected
  // wire is visible as such and its removal discoverable.
  const setSelectedGraphWire = useEditorStore((s) => s.setSelectedGraphWire);
  const selectedEdge = edges.find((e) => e.selected) ?? null;
  const selectedWireKey = selectedEdge?.id ?? null;
  useEffect(() => {
    const e = selectedWireKey
      ? descriptorRef.current?.edges.find((d) => edgeKey(d) === selectedWireKey)
      : undefined;
    if (!e) {
      setSelectedGraphWire(null);
      return;
    }
    const labelOf = (id: string) => {
      const n = nodes.find((x) => x.id === id);
      const d = n?.data as Partial<SignalNodeData> | undefined;
      return d?.display?.label ?? d?.kind ?? id;
    };
    const kindOf = (id: string) => {
      const d = nodes.find((x) => x.id === id)?.data as
        | Partial<SignalNodeData>
        | undefined;
      return d?.labelKind ?? { kind: d?.kind ?? '' };
    };
    setSelectedGraphWire({
      graphId,
      edge: {
        fromNodeId: e.fromNodeId,
        fromPort: e.fromPort,
        toNodeId: e.toNodeId,
        toPort: e.toPort,
      },
      fromLabel: labelOf(e.fromNodeId),
      toLabel: labelOf(e.toNodeId),
      fromKind: kindOf(e.fromNodeId),
      toKind: kindOf(e.toNodeId),
      writable,
    });
    // Labels only matter when the selection changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedWireKey, graphId, writable, setSelectedGraphWire]);
  useEffect(() => () => setSelectedGraphWire(null), [setSelectedGraphWire]);

  // ── copy / paste ────────────────────────────────────────────────────────
  //
  // Cmd/Ctrl+C copies the React Flow selection (nodes + edges-between-them)
  // to the clipboard. Cmd/Ctrl+V mints fresh ids, offsets positions by
  // +(40, 40), appends to the active descriptor, and re-selects the pasted
  // nodes. Listens on window so the user doesn't need to focus the canvas
  // div first, but guards on the active element being inside the wrapper
  // (and not a text input) so the shortcut doesn't fire while editing
  // a property panel field.
  const clipboardPayload = useEditorStore((s) => s.clipboardPayload);
  const setClipboard = useEditorStore((s) => s.setClipboard);
  useEffect(() => {
    const isEditableTarget = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT')
        return true;
      if (el.isContentEditable) return true;
      return false;
    };

    const onKey = (ev: KeyboardEvent) => {
      if (!writable) return;
      const meta = ev.metaKey || ev.ctrlKey;
      if (!meta) return;
      const wrapper = wrapperRef.current;
      if (!wrapper) return;
      // Active element must be inside the canvas wrapper, and must NOT be a
      // text input (so editing a literal field with Ctrl+V still pastes
      // text into the input).
      const active = document.activeElement;
      if (!active || !wrapper.contains(active)) return;
      if (isEditableTarget(active)) return;

      const key = ev.key.toLowerCase();
      if (key === 'c') {
        const selectedNodes = nodes.filter((n) => n.selected);
        if (selectedNodes.length === 0) return;
        const selectedIds = new Set(selectedNodes.map((n) => n.id));
        const d = descriptorRef.current;
        if (!d) return;
        const copiedNodes = d.nodes.filter((n) => selectedIds.has(n.id));
        const copiedEdges = d.edges.filter(
          (e) => selectedIds.has(e.fromNodeId) && selectedIds.has(e.toNodeId)
        );
        ev.preventDefault();
        void copyToClipboard(
          { kind: 'graph-nodes', nodes: copiedNodes, edges: copiedEdges },
          setClipboard
        );
        return;
      }
      if (key === 'v') {
        ev.preventDefault();
        void pasteFromClipboard(clipboardPayload).then((payload) => {
          if (!payload || payload.kind !== 'graph-nodes') return;
          // Mint a fresh id for every pasted node; rewrite edge endpoints
          // to the new ids. Offset positions by a fixed delta so the paste
          // doesn't overlap the source. Existing ids in the descriptor are
          // never touched.
          const idMap = new Map<string, string>();
          for (const n of payload.nodes) idMap.set(n.id, randomNodeId());
          const newNodes = payload.nodes.map((n) => ({
            ...n,
            id: idMap.get(n.id)!,
            position: {
              x: (n.position?.x ?? 0) + 40,
              y: (n.position?.y ?? 0) + 40,
            },
          }));
          const newEdges = payload.edges.map((e) => ({
            ...e,
            fromNodeId: idMap.get(e.fromNodeId) ?? e.fromNodeId,
            toNodeId: idMap.get(e.toNodeId) ?? e.toNodeId,
          }));
          commitGraphPaste(graphId, newNodes, newEdges);
          // Re-select the pasted nodes (and only those). The next build
          // pass picks this up via mergeNodes' selected pass-through.
          const newIds = new Set(idMap.values());
          setNodes((ns) =>
            ns.map((n) => ({ ...n, selected: newIds.has(n.id) }))
          );
        });
        return;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [writable, nodes, clipboardPayload, setClipboard, graphId, setNodes]);

  // Suppress noisy React Flow change-application when the graph is read-only,
  // so accidental keypresses or drags don't update visual state we can't persist.
  const handleReadonlyNodesChange = useCallback(
    (changes: NodeChange[]) => {
      // Keep selection toggles, drop everything else (drag, remove, etc.).
      const allowed = changes.filter((c) => c.type === 'select');
      if (allowed.length > 0) setNodes((ns) => applyNodeChanges(allowed, ns));
    },
    [setNodes]
  );

  return (
    <div
      ref={wrapperRef}
      // Marks the canvas as handling Cmd/Ctrl+C / V itself (Editor.tsx's
      // element copy / paste skips keys from inside it).
      className={OWN_CLIPBOARD_KEYS_CLASS}
      // tabIndex makes the wrapper focusable so Cmd/Ctrl+C/V land inside
      // it (the window-level keydown handler requires document.activeElement
      // to be within the wrapper). outline:none so the focus ring doesn't
      // show — the React Flow background is the visual focus indicator.
      tabIndex={-1}
      style={{
        width: '100%',
        height: '100%',
        background: '#0d0d0d',
        outline: 'none',
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
      }}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      onMouseEnter={() => wrapperRef.current?.focus()}
      // The next press on the canvas is the next action: the refusal banner
      // has been seen by then.
      onPointerDownCapture={() => setRejectMsg(null)}
    >
      <LogicGraphHeader
        graphId={graphId}
        record={storeRecord}
        descriptorLabel={descriptor?.label}
        writable={writable}
        loaded={!!descriptor}
      />
      <div
        ref={flowAreaRef}
        style={{ flex: 1, minHeight: 0, position: 'relative' }}
      >
        <div
          style={{
            position: 'absolute',
            top: 8,
            right: 8,
            zIndex: 10,
          }}
        >
          <HelpButton topic="logic" anchor="nodes" tip={t('help.nodes')} />
        </div>
        {rejectMsg && (
          <div
            className="vs-graph-connect-refused"
            role="alert"
            title={rejectMsg.raw}
            style={{
              position: 'absolute',
              top: 10,
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 10,
              background: '#3a1a1a',
              border: '1px solid #c87070',
              color: '#f0b0b0',
              borderRadius: 6,
              padding: '6px 12px',
              fontSize: 12,
              maxWidth: '80%',
              display: 'flex',
              alignItems: 'flex-start',
              gap: 6,
            }}
          >
            <TriangleAlert size={14} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              {t('canvas.connectionRefused', { reason: rejectMsg.text })}
            </span>
            <button
              className="vs-graph-connect-refused-dismiss"
              aria-label={t('canvas.dismiss')}
              title={t('canvas.dismiss')}
              onClick={() => setRejectMsg(null)}
              style={{
                background: 'none',
                border: 'none',
                color: '#f0b0b0',
                cursor: 'pointer',
                padding: 0,
                lineHeight: 1,
                fontSize: 14,
              }}
            >
              ×
            </button>
          </div>
        )}
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          onNodesChange={
            writable ? handleNodesChange : handleReadonlyNodesChange
          }
          onEdgesChange={writable ? handleEdgesChange : undefined}
          onConnect={writable ? handleConnect : undefined}
          onNodeClick={onNodeClick}
          onPaneClick={onPaneClick}
          nodesDraggable={writable}
          nodesConnectable={writable}
          edgesReconnectable={writable}
          elementsSelectable
          deleteKeyCode={writable ? ['Backspace', 'Delete'] : null}
          fitView
          fitViewOptions={{ padding: 0.3 }}
          proOptions={{ hideAttribution: true }}
          colorMode="dark"
        >
          <Background color="#1e1e2e" gap={20} size={1} />
          <Controls
            style={{
              background: '#1a1a2a',
              border: '1px solid #2a2a4a',
              borderRadius: 6,
            }}
          />
          <MiniMap
            nodeColor={(n) =>
              (n.data as SignalNodeData).display?.color ?? '#2a2a4a'
            }
            maskColor="#0d0d0d99"
            style={{
              background: '#111',
              border: '1px solid #2a2a4a',
              borderRadius: 6,
            }}
          />
          <GraphLegend />
        </ReactFlow>
        {writable && descriptor && descriptor.nodes.length === 0 && (
          <StartPrompt kindMap={kindMap} onPlace={placeNode} />
        )}
      </div>
    </div>
  );
}

function cryptoRandom(): string {
  try {
    return randomUUID().slice(0, 8);
  } catch {
    return Math.random().toString(36).slice(2, 10);
  }
}
