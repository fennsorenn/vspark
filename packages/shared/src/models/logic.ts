/** Logic document types: signal graphs and the project-level actions that
 *  own some of them. */
import { field, model } from '@fennsorenn/mesh';

/** Owned polymorphically by a project, a scene node, a compose layer, an
 *  action or a behavior, and hangs off its owner (ownerKind is the owner's
 *  rtype), so removing the owner removes its graph in the same undo step. */
@model('logic', {
  parents: ['project', 'scene_node', 'compose_layer', 'action', 'behavior'],
  ordered: false,
})
export class LogicModel {
  @field('uuid') id!: string;
  @field('string') ownerKind!: string;
  @field('uuid') ownerId!: string;
}

/** A project-level workflow (dev-notes/modules/actions.md); hangs off its
 *  project, and its graph off it. */
@model('action', { parents: ['project'], ordered: false })
export class ActionModel {
  @field('uuid') id!: string;
  @field('uuid') projectId!: string;
}
