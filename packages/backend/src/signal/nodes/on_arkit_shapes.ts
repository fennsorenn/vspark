import { SignalNode, mkEvent } from '@vspark/shared/signal';
import type { Blendshapes } from '@vspark/shared/signal';
import { Node, type Emitter } from '@vspark/shared/node';
import { eventOut, valueIn, valueOut } from '@vspark/shared/node_decorators';
import { arkitShapesRegistry } from '../arkit_shapes_registry.js';

interface OnArkitShapesState {
  arkit: Blendshapes | null;
  behaviorId: string | null;
}

/**
 * Receives the raw ARKit shapes a tracker publishes for an avatar
 * (`arkit_shapes_broadcast`), before any mapping to expressions. The registry
 * injects the frame into node state and fires `trigger`; downstream pulls
 * `arkit` / `behaviorId`. It taps the scene node wired into `node`
 * (This Entity for the graph's own) once the graph starts, like
 * `on_blendshapes_broadcast`.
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

  /** The scene node whose raw shapes it taps — wire This Entity for the
   *  graph's own node. Nothing tapped while unset. */
  @valueIn('node', 'SceneNode') node!: () => string | undefined;

  private unsubscribe: (() => void) | null = null;
  private tapped = '';

  protected override onGraphStart(): void {
    this.tap();
  }

  /** The node may have changed: re-tap if it did. */
  protected override onInputsChanged(): void {
    this.tap();
  }

  private tap(): void {
    const sceneNodeId = this.node() || '';
    if (sceneNodeId === this.tapped) return;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.tapped = sceneNodeId;
    if (!sceneNodeId) return;
    this.unsubscribe = arkitShapesRegistry.subscribe(
      sceneNodeId,
      (_nodeId, behaviorId, arkit) => {
        this.setState({ arkit, behaviorId } satisfies OnArkitShapesState);
        this.trigger.emit(undefined);
      }
    );
  }

  protected override onUnbind(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.tapped = '';
  }
}
