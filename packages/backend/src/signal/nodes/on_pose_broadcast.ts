import { SignalNode, mkEvent } from '@vspark/shared/signal';
import { Node, type Emitter } from '@vspark/shared/node';
import { eventOut, valueOut } from '@vspark/shared/node_decorators';
import type { NormalizedPose, InterceptorFrame } from '@vspark/shared/signal';
import { poseInterceptorRegistry } from '../pose_interceptor_registry.js';

interface OnPoseBroadcastState {
  frame: InterceptorFrame | null;
}

/**
 * Intercepts the pose before broadcast. The interceptor registry injects an
 * InterceptorFrame into node state and fires `trigger`; downstream pulls `frame` / `pose`
 * (value outputs read from that state). The node joins its graph host's scene node
 * chain itself, on bind.
 */
@SignalNode({
  label: 'Intercept Pose',
  description:
    'Intercepts the pose before it is broadcast. Wire trigger into your processing pipeline and frame into a Pose Interceptor Broadcast node at the end. Priority controls order; higher runs first.',
  tags: ['output'],
  color: '#4a6a9f',
})
export class OnPoseBroadcast extends Node {
  static readonly kind = 'on_pose_broadcast';

  @eventOut('trigger', 'Trigger') trigger!: Emitter<void>;

  @valueOut('frame', 'InterceptorFrame')
  frame = (): InterceptorFrame | undefined =>
    this.getState<OnPoseBroadcastState>()?.frame ?? undefined;

  @valueOut('pose', 'NormalizedPose')
  pose = (): NormalizedPose | undefined =>
    this.getState<OnPoseBroadcastState>()?.frame?.pose ?? undefined;

  private unregister: (() => void) | null = null;

  /** Joins its scene node's pose interceptor chain (the graph's host) at
   *  its priority, wherever the graph runs; leaves it on dispose. A graph
   *  with no scene node has no chain to join. */
  protected override onBind(): void {
    const sceneNodeId = this.graphHost.sceneNodeId;
    if (!sceneNodeId) return;
    this.unregister = poseInterceptorRegistry.register(sceneNodeId, {
      priority: Number(this.config.priority ?? 5),
      fire: (_nodeId: string, pose: NormalizedPose, prio: number) => {
        this.setState({
          frame: { nodeId: sceneNodeId, pose, priority: prio },
        } satisfies OnPoseBroadcastState);
        this.trigger.emit(undefined);
      },
    });
  }

  protected override onUnbind(): void {
    this.unregister?.();
    this.unregister = null;
  }
}
