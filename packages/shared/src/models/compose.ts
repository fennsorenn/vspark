/** Compose document types: compose scenes and their layers. */
import { field, model } from '@fennsorenn/mesh';

/** A compose scene (the root) hangs off its project, every other layer off a
 *  layer of its scene: a top-level one (parentId null) off the scene. */
/** Siblings are in paint order, back to front. */
@model('compose_layer', { parents: ['project', 'compose_layer'] })
export class ComposeLayerModel {
  @field('uuid') id!: string;
}
