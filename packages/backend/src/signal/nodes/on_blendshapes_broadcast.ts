import { SignalNode, mkEvent } from '@vspark/shared/signal';
import { Node, type Emitter } from '@vspark/shared/node';
import { eventOut, valueOut } from '@vspark/shared/node_decorators';
import type {
  Blendshapes,
  BlendshapeInterceptorFrame,
} from '@vspark/shared/signal';
import { blendshapeInterceptorRegistry } from '../blendshape_interceptor_registry.js';

interface OnBlendshapesBroadcastState {
  frame: BlendshapeInterceptorFrame | null;
}

/**
 * Intercepts the merged blendshape frame before broadcast — the blendshape twin
 * of `on_pose_broadcast`. The interceptor registry injects a
 * `BlendshapeInterceptorFrame` into node state and fires `trigger`; downstream
 * pulls `frame` / `blendshapes` (value outputs read from that state). The node
 * joins its graph host's scene node chain itself, on bind.
 */
@SignalNode({
  label: 'Intercept Blendshapes',
  description:
    'Intercepts VRM expression weights before they are broadcast. Wire trigger into your processing pipeline and frame into a Send Intercepted Blendshapes node at the end. Priority controls order; higher runs first.',
  tags: ['output'],
  color: '#7a3a6a',
})
export class OnBlendshapesBroadcast extends Node {
  static readonly kind = 'on_blendshapes_broadcast';

  @eventOut('trigger', 'Trigger') trigger!: Emitter<void>;

  @valueOut('frame', 'BlendshapeInterceptorFrame')
  frame = (): BlendshapeInterceptorFrame | undefined =>
    this.getState<OnBlendshapesBroadcastState>()?.frame ?? undefined;

  @valueOut('blendshapes', 'Blendshapes')
  blendshapes = (): Blendshapes | undefined =>
    this.getState<OnBlendshapesBroadcastState>()?.frame?.blendshapes ??
    undefined;

  private unregister: (() => void) | null = null;

  /** Joins its scene node's blendshape interceptor chain (the graph's host)
   *  at its priority, wherever the graph runs; leaves it on dispose. */
  protected override onBind(): void {
    const sceneNodeId = this.graphHost.sceneNodeId;
    if (!sceneNodeId) return;
    this.unregister = blendshapeInterceptorRegistry.register(sceneNodeId, {
      priority: Number(this.config.priority ?? 5),
      fire: (_nodeId: string, blendshapes: Blendshapes, prio: number) => {
        this.setState({
          frame: { nodeId: sceneNodeId, blendshapes, priority: prio },
        } satisfies OnBlendshapesBroadcastState);
        this.trigger.emit(undefined);
      },
    });
  }

  protected override onUnbind(): void {
    this.unregister?.();
    this.unregister = null;
  }
}
