/**
 * Tells a running behavior graph that its owner's config was edited, so
 * nodes holding something acquired from an input (a socket on a port) can
 * re-check it (`Node.onInputsChanged`, via `SignalGraph.configChanged`).
 *
 * Managers re-sync every behavior whenever any of them changes, so this
 * remembers the config each graph last saw and wakes it only on a real
 * difference. `_nodeState` is left out: the graph writes it itself.
 */
import type { SignalGraph } from '../signal/engine.js';

const lastSeen = new WeakMap<SignalGraph, string>();

export function noticeConfig(
  graph: SignalGraph | undefined,
  config: Record<string, unknown>
): void {
  if (!graph) return;
  const { _nodeState: _ignored, ...live } = config;
  const key = JSON.stringify(live);
  const prev = lastSeen.get(graph);
  lastSeen.set(graph, key);
  if (prev !== undefined && prev !== key) graph.configChanged();
}
