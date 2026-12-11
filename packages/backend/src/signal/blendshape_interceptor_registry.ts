import type { Blendshapes } from '@vspark/shared/signal';

export interface BlendshapeInterceptorEntry {
  priority: number;
  /** Stable secondary sort key — behavior registration order. */
  registeredAt: number;
  fire: (nodeId: string, blendshapes: Blendshapes, priority: number) => void;
}

/**
 * Registry of active blendshape interceptors, keyed by scene node ID.
 *
 * The exact mirror of `poseInterceptorRegistry`, for the blendshape half of the
 * broadcast frame. The BroadcastBus queries this after composing a scene node's
 * blendshape slots; if interceptors exist it hands the merged frame to the
 * highest-priority one instead of emitting directly, and
 * `BlendshapesInterceptorBroadcast` calls `advance()` to continue or terminate
 * the chain.
 */
class BlendshapeInterceptorRegistry {
  private readonly _chains = new Map<string, BlendshapeInterceptorEntry[]>();
  private _seq = 0;
  /** Index in the node's chain of the interceptor that is running now. The
   *  terminal reports only a priority, and two interceptors may share one —
   *  finding "the first with a lower priority" skipped the second of a pair
   *  (two calibration behaviors on one avatar: one silently did nothing). */
  private readonly _running = new Map<string, number>();

  register(
    nodeId: string,
    entry: Omit<BlendshapeInterceptorEntry, 'registeredAt'>
  ): () => void {
    const full: BlendshapeInterceptorEntry = {
      ...entry,
      registeredAt: this._seq++,
    };
    let chain = this._chains.get(nodeId);
    if (!chain) {
      chain = [];
      this._chains.set(nodeId, chain);
    }
    chain.push(full);
    chain.sort(_byPriorityDesc);
    return () => {
      const c = this._chains.get(nodeId);
      if (!c) return;
      const idx = c.indexOf(full);
      if (idx !== -1) c.splice(idx, 1);
      if (c.length === 0) this._chains.delete(nodeId);
    };
  }

  /**
   * Start the chain for a given nodeId + blendshapes.
   * Returns true if at least one interceptor was fired (caller should NOT broadcast).
   * Returns false if no interceptors are registered (caller should broadcast normally).
   */
  start(nodeId: string, blendshapes: Blendshapes): boolean {
    const chain = this._chains.get(nodeId);
    if (!chain || chain.length === 0) return false;
    this._fire(nodeId, chain, 0, blendshapes);
    return true;
  }

  /**
   * Called by BlendshapesInterceptorBroadcast to advance to the next interceptor
   * in the chain after `currentPriority`, or perform the final broadcast.
   */
  advance(
    nodeId: string,
    currentPriority: number,
    blendshapes: Blendshapes,
    broadcast: (nodeId: string, blendshapes: Blendshapes) => void
  ): void {
    const chain = this._chains.get(nodeId);
    const at = this._running.get(nodeId);
    // The running entry is known unless the chain changed mid-run; then fall
    // back to "the next lower priority".
    const nextIdx =
      chain && at !== undefined && chain[at]?.priority === currentPriority
        ? at + 1
        : (chain?.findIndex((e) => e.priority < currentPriority) ?? -1);
    if (chain && nextIdx >= 0 && nextIdx < chain.length) {
      this._fire(nodeId, chain, nextIdx, blendshapes);
    } else {
      this._running.delete(nodeId);
      broadcast(nodeId, blendshapes);
    }
  }

  private _fire(
    nodeId: string,
    chain: {
      priority: number;
      fire: (n: string, v: never, p: number) => void;
    }[],
    idx: number,
    value: unknown
  ): void {
    this._running.set(nodeId, idx);
    const e = chain[idx]!;
    e.fire(nodeId, value as never, e.priority);
  }
}

function _byPriorityDesc(
  a: BlendshapeInterceptorEntry,
  b: BlendshapeInterceptorEntry
): number {
  if (b.priority !== a.priority) return b.priority - a.priority;
  return a.registeredAt - b.registeredAt;
}

export const blendshapeInterceptorRegistry =
  new BlendshapeInterceptorRegistry();
