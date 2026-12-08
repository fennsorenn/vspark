import { SignalNode, mkEvent } from '@vspark/shared/signal';
import type { Blendshapes } from '@vspark/shared/signal';
import { Node, type Emitter } from '@vspark/shared/node';
import { eventOut, valueOut } from '@vspark/shared/node_decorators';
import { arkitShapesRegistry } from '../arkit_shapes_registry.js';

interface OnArkitShapesState {
  arkit: Blendshapes | null;
  behaviorId: string | null;
}

/**
 * Receives the raw ARKit shapes a tracker publishes for an avatar
 * (`arkit_shapes_broadcast`), before any mapping to expressions. The registry
 * injects the frame into node state (via the manager's setNodeState) and fires
 * `trigger`; downstream pulls `arkit` / `behaviorId`. Wiring is set up
 * out-of-band by `OnArkitShapes.register(...)`, like `on_blendshapes_broadcast`.
 */
@SignalNode({
  label: 'On ARKit Shapes',
  description:
    'Fires whenever a tracker publishes raw ARKit face shapes for the avatar, before they are mapped to its expressions. Source is the id of the tracker behavior the shapes came from.',
  tags: ['input'],
  color: '#c47a20',
})
export class OnArkitShapes extends Node {
  static readonly kind = 'on_arkit_shapes';

  @eventOut('trigger', 'Trigger') trigger!: Emitter<void>;

  @valueOut('arkit', 'ArkitBlendshapes')
  arkit = (): Blendshapes | undefined =>
    this.getState<OnArkitShapesState>()?.arkit ?? undefined;

  @valueOut('behaviorId', 'String')
  behaviorId = (): string | undefined =>
    this.getState<OnArkitShapesState>()?.behaviorId ?? undefined;

  /**
   * Listen for the raw ARKit shapes of the given scene node. The host passes
   * setNodeState (to inject the frame before firing trigger) and fireEvent.
   * Returns an unsubscribe function for graph teardown.
   */
  static register(
    sceneNodeId: string,
    graphNodeId: string,
    setNodeState: (graphNodeId: string, state: unknown) => void,
    fireEvent: (graphNodeId: string, port: string, value: unknown) => void
  ): () => void {
    return arkitShapesRegistry.subscribe(
      sceneNodeId,
      (_nodeId, behaviorId, arkit) => {
        setNodeState(graphNodeId, {
          arkit,
          behaviorId,
        } satisfies OnArkitShapesState);
        fireEvent(graphNodeId, 'trigger', mkEvent(undefined));
      }
    );
  }
}
