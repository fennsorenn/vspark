import { join } from 'path';
import { SignalNode } from '@vspark/shared/signal';
import { Node } from '@vspark/shared/node';
import { valueIn, valueOut } from '@vspark/shared/node_decorators';
import type { ShapeModel } from '@vspark/shared/blendshapeLimits';
import { getMeshCollection } from '../../mesh/index.js';
import { shapeOverlapSoon } from '../../vrm/shapeOverlap.js';

/**
 * An avatar's model file measured (vrm/shapeOverlap.ts): how much of each face
 * shape each of its expressions already shows, and the shapes as vectors to
 * fit an emotion out of the tracked ones — once per file, in the background.
 * Feeds Expression Limits' emotion overlap rule.
 *
 * Outputs nothing until the file is measured, and nothing for a node without
 * a model file or a file that can't be read.
 */
@SignalNode({
  label: 'Model Shape Overlap',
  description:
    "How much of each face shape each expression of the avatar's model already shows, measured from the model file. Wire into Expression Limits.",
  tags: ['calibration'],
  color: '#9f4a7a',
})
export class ModelShapeOverlap extends Node {
  static readonly kind = 'model_shape_overlap';

  @valueIn('nodeId', 'SceneNode') nodeId!: () => string | undefined;

  @valueOut('overlap', 'Any')
  overlap = (): ShapeModel | undefined => {
    const id = this.nodeId();
    if (!id) return undefined;
    const doc = getMeshCollection('scene_node')?.get(id) as
      | { filePath?: string | null }
      | undefined;
    if (!doc?.filePath) return undefined;
    return shapeOverlapSoon(join(process.cwd(), doc.filePath)) ?? undefined;
  };
}
