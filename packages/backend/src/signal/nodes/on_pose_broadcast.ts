import { SignalNode, mkEvent } from '@vspark/shared/signal';
import { Node, type Emitter } from '@vspark/shared/node';
import { eventOut, valueIn, valueOut } from '@vspark/shared/node_decorators';
import type { NormalizedPose, InterceptorFrame } from '@vspark/shared/signal';
import { poseInterceptorRegistry } from '../pose_interceptor_registry.js';

interface OnPoseBroadcastState {
  frame: InterceptorFrame | null;
}

/**
 * Intercepts the pose before broadcast. The interceptor registry injects an
 * InterceptorFrame into node state and fires `trigger`; downstream pulls `frame` / `pose`
 * (value outputs read from that state). It joins the pose chain of the scene
 * node wired into `node` (This Entity for the graph's own) once the graph starts.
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

  /** The scene node whose pose chain it joins — wire This Entity for the
   *  graph's own node. Nothing joined while unset. */
  @valueIn('node', 'SceneNode') node!: () => string | undefined;

  private unregister: (() => void) | null = null;
  private joined = '';

  protected override onGraphStart(): void {
    this.join();
  }

  /** The node or the priority may have changed: rejoin if either did. */
  protected override onInputsChanged(): void {
    this.join();
  }

  private join(): void {
    const sceneNodeId = this.node() || '';
    const priority = Number(this.config.priority ?? 5);
    const key = sceneNodeId && `${sceneNodeId}\x00${priority}`;
    if (key === this.joined) return;
    this.unregister?.();
    this.unregister = null;
    this.joined = key;
    if (!sceneNodeId) return;
    this.unregister = poseInterceptorRegistry.register(sceneNodeId, {
      priority,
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
    this.joined = '';
  }
}
