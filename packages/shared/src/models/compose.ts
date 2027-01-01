/** Compose document types: compose scenes and their layers. */
import { field, model } from '@fennsorenn/mesh';

/** A compose scene (the root) hangs off its project, every other layer off a
 *  layer of its scene: a top-level one (parentId null) off the scene. */
@model('compose_layer', {
  parents: ['project', 'compose_layer'],
  ordered: false,
})
export class ComposeLayerModel {
  @field('uuid') id!: string;
  @field('uuid') parentId!: string | null;
  @field('uuid') rootComposeSceneId!: string;
  @field('uuid') projectId!: string;
}
