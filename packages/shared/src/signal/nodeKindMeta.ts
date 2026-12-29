/** Serialisable node kind metadata and graph monitoring snapshots, as served
 *  by the API. Re-exported from `signal.ts`. */
import type { ResolvedType, Transport } from '../signal_types.js';
import type { NodeDisplay } from './nodeClass.js';
import type { SignalTypeName } from './ports.js';

// ──────────────────────────────────────────────────────────────────────────────
// NodeKindMeta — serialisable node kind descriptor served by the API
// Used by the frontend node palette and canvas to render without importing
// backend node classes directly.
// ──────────────────────────────────────────────────────────────────────────────

/** Live state of a single node, returned by the monitoring API. */
export interface NodeStateSnapshot {
  lastExecutedAt: number | null;
  /** Last pulled / emitted scalar values (value ports + small event payloads). */
  portValues: Record<string, unknown>;
  /** Current config object for the node. */
  config: unknown;
}

/** Live state of a single event edge. Key format: `fromId:fromPort:toId:toPort`. */
export interface EdgeStateSnapshot {
  lastFiredAt: number | null;
  lastValue: unknown;
}

/** Combined graph monitoring snapshot. */
export interface GraphStateSnapshot {
  nodes: Record<string, NodeStateSnapshot>;
  edges: Record<string, EdgeStateSnapshot>;
}

/**
 * A node port as served to the frontend. Carries the port's STATIC declared shape:
 * its resolved type (transport folded in) plus the leaf type tag + transport for
 * rendering. The editor recomputes per-instance dynamic ports via shared inference;
 * this is the per-kind baseline (what `defaultInfer` would produce).
 */
export interface NodePortMeta {
  name: string;
  /** Resolved structural type (transport folded into the constructor). */
  resolved: ResolvedType;
  /** Leaf data-type tag (for colour lookup in SIGNAL_TYPE_COLORS). */
  typeTag: SignalTypeName;
  /** Derived transport: 'event' | 'value' | 'list'. */
  transport: Transport;
}

export interface NodeKindMeta {
  kind: string;
  inputPorts: NodePortMeta[];
  outputPorts: NodePortMeta[];
  display: NodeDisplay | undefined;
  /** True if the kind has a custom inferPorts (ports may grow/shrink at edit time). */
  dynamic?: boolean;
  /** The plugin that registered the kind; absent for built-in kinds. */
  plugin?: string;
}
