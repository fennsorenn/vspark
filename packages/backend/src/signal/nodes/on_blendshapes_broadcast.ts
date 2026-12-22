import { SignalNode, mkEvent } from '@vspark/shared/signal';
import { Node, type Emitter } from '@vspark/shared/node';
import { eventOut, valueIn, valueOut } from '@vspark/shared/node_decorators';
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
 * pulls `frame` / `blendshapes` (value outputs read from that state). It joins the blendshape
 * chain of the scene node wired into `node` (This Entity for the graph's own)
 * once the graph starts.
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

  /** The scene node whose blendshape chain it joins — wire This Entity for
   *  the graph's own node. Nothing joined while unset. */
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
    this.unregister = blendshapeInterceptorRegistry.register(sceneNodeId, {
      priority,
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
    this.joined = '';
  }
}
