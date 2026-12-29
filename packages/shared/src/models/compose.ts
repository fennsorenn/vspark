/** Compose document types: compose scenes and their layers. */
import { field, model } from '@fennsorenn/mesh';
import { type Dto, inProject, type ParentRef } from './parents.js';

/** Same fallback shape as scene_node, through rootComposeSceneId; a compose
 *  scene (the root) hangs off its project. */
@model('compose_layer')
export class ComposeLayerModel {
  @field('uuid') id!: string;
  @field('uuid') parentId!: string | null;
  @field('uuid') rootComposeSceneId!: string;
  @field('uuid') projectId!: string;

  static parent(d: Dto): ParentRef {
    return typeof d.parentId === 'string'
      ? { rtype: 'compose_layer', id: d.parentId }
      : typeof d.rootComposeSceneId === 'string' &&
          d.rootComposeSceneId !== d.id
        ? { rtype: 'compose_layer', id: d.rootComposeSceneId }
        : inProject()(d);
  }
}
