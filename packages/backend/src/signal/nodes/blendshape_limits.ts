import { SignalNode, Blendshapes } from '@vspark/shared/signal';
import { Node } from '@vspark/shared/node';
import { valueIn, valueOut } from '@vspark/shared/node_decorators';
import {
  applyBlendshapeLimits,
  normalizeBlendshapeLimits,
  type ShapeModel,
} from '@vspark/shared/blendshapeLimits';

/**
 * Applies expression-limit rules to a blendshape frame: exclusive groups (only
 * the strongest of a set of competing expressions survives), the emotion
 * overlap rule (an emotion lowers the tracked mouth shapes by what it already
 * shows of them and caps the others — needs the model's shape data, from a
 * Model Shape Overlap node), then clamp rules
 * (a driver expression caps the range of a set of target shapes).
 *
 * The rule engine itself is the pure `applyBlendshapeLimits` in
 * `@vspark/shared/blendshapeLimits`; this node is only the graph wrapper. The
 * `limits` input is wired in from a `settings` (Settings) node
 * reading the behavior's `limits` field, so the config is visible on the graph
 * rather than read behind the node's back — and because node config resolves
 * live per access, UI edits hot-apply without a graph rebuild.
 *
 * Designed to sit inside a blendshape interceptor chain: wire `blendshapes`
 * from an `on_blendshapes_broadcast` node and the output into a
 * `blendshapes_interceptor_broadcast`.
 */
@SignalNode({
  label: 'Expression Limits',
  description:
    "Keeps expressions from stacking into broken faces: exclusive groups suppress competing expressions, emotions hold back the shapes they already show (with the model's shape data), clamp rules cap target shapes while a driver expression is active.",
  tags: ['calibration'],
  color: '#9f4a7a',
})
export class BlendshapeLimits extends Node {
  static readonly kind = 'blendshape_limits';

  @valueIn('blendshapes', 'Blendshapes')
  blendshapesIn!: () => Blendshapes | undefined;
  // The rule set, wired in from a `settings` node reading the behavior's
  // `limits` field. Read live on each pull so UI edits apply immediately.
  @valueIn('limits', 'Any') limitsIn!: () => unknown;
  // The avatar model's shape data (Model Shape Overlap). Optional: without
  // it the emotion overlap rule does nothing.
  @valueIn('overlap', 'Any') overlapIn!: () => unknown;

  @valueOut('blendshapes', 'Blendshapes')
  blendshapes = (): Blendshapes | undefined => {
    const input = this.blendshapesIn();
    if (!input) return undefined;

    const config = normalizeBlendshapeLimits(this.limitsIn());
    if (
      config.enabled === false ||
      ((config.groups?.length ?? 0) === 0 &&
        (config.clamps?.length ?? 0) === 0 &&
        config.overlap?.enabled === false)
    )
      return input;

    const overlap = this.overlapIn();
    return Blendshapes.fromRecord(
      applyBlendshapeLimits(
        input.toRecord(),
        config,
        overlap && typeof overlap === 'object' && 'overlap' in overlap
          ? (overlap as ShapeModel)
          : null
      )
    );
  };
}
