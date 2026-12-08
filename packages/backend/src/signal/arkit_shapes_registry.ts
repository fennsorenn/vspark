import type { Blendshapes } from '@vspark/shared/signal';

export type ArkitShapesListener = (
  nodeId: string,
  behaviorId: string,
  arkit: Blendshapes
) => void;

/**
 * Raw ARKit shapes of a scene node, before any mapping to the avatar's
 * expressions. The tracker graphs publish here (`arkit_shapes_broadcast`, next
 * to their `arkit_vrm_mapper` trio); behaviors that need the unmapped 52-shape
 * vector listen (`on_arkit_shapes`).
 *
 * A tap, not an interceptor chain: listeners cannot change what the mappers
 * see, and publishing with nobody listening does nothing. Each frame carries
 * the id of the behavior that produced it, since several trackers can drive
 * one avatar and their shapes are not interchangeable.
 */
class ArkitShapesRegistry {
  private readonly _listeners = new Map<string, Set<ArkitShapesListener>>();

  subscribe(nodeId: string, listener: ArkitShapesListener): () => void {
    let set = this._listeners.get(nodeId);
    if (!set) this._listeners.set(nodeId, (set = new Set()));
    set.add(listener);
    return () => {
      const s = this._listeners.get(nodeId);
      if (!s) return;
      s.delete(listener);
      if (s.size === 0) this._listeners.delete(nodeId);
    };
  }

  publish(nodeId: string, behaviorId: string, arkit: Blendshapes): void {
    const set = this._listeners.get(nodeId);
    if (!set) return;
    for (const listener of [...set]) listener(nodeId, behaviorId, arkit);
  }
}

export const arkitShapesRegistry = new ArkitShapesRegistry();
