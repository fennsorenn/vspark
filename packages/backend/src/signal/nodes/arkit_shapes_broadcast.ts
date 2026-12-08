import { SignalNode } from '@vspark/shared/signal';
import type { Blendshapes } from '@vspark/shared/signal';
import { Node } from '@vspark/shared/node';
import { eventIn, valueIn } from '@vspark/shared/node_decorators';
import { arkitShapesRegistry } from '../arkit_shapes_registry.js';

/**
 * Publishes a tracker's raw ARKit shapes for the avatar, before they are mapped
 * to its expressions. Sits next to the `arkit_vrm_mapper` trio in the tracker
 * graphs; `on_arkit_shapes` receives the frames. Does nothing while no behavior
 * listens for that avatar.
 */
@SignalNode({
  label: 'Publish ARKit Shapes',
  description:
    "Publishes the raw ARKit face shapes for the avatar, before they are mapped to its expressions. Other behaviors read them with an On ARKit Shapes node. Does not change the avatar's face.",
  tags: ['output'],
  color: '#c47a20',
})
export class ArkitShapesBroadcast extends Node {
  static readonly kind = 'arkit_shapes_broadcast';

  @valueIn('arkit', 'ArkitBlendshapes') arkit!: () => Blendshapes | undefined;
  @valueIn('nodeId', 'SceneNode') nodeId!: () => string | undefined;
  @valueIn('behaviorId', 'String') behaviorId!: () => string | undefined;

  @eventIn('trigger', 'Trigger')
  onTrigger(): void {
    const nodeId = this.nodeId();
    const behaviorId = this.behaviorId();
    const arkit = this.arkit();
    if (!nodeId || !behaviorId || !arkit) return;
    arkitShapesRegistry.publish(nodeId, behaviorId, arkit);
  }
}
