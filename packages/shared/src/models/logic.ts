/** Logic document types: signal graphs and the project-level actions that
 *  own some of them. */
import { field, model, parent } from '@fennsorenn/mesh';
import type { Dto, ParentRef } from './parents.js';

/** Owned polymorphically by a project, a scene node, a compose layer, an
 *  action or a behavior, and hangs off its owner (ownerKind is the owner's
 *  rtype), so removing the owner (removeTree) removes its graph in the same
 *  undo step. */
@model('logic')
export class LogicModel {
  @field('uuid') id!: string;
  @field('string') ownerKind!: string;
  @field('uuid') ownerId!: string;

  static parent(d: Dto): ParentRef {
    return typeof d.ownerId !== 'string'
      ? null
      : d.ownerKind === 'project' ||
          d.ownerKind === 'scene_node' ||
          d.ownerKind === 'compose_layer' ||
          d.ownerKind === 'action' ||
          d.ownerKind === 'behavior'
        ? { rtype: d.ownerKind, id: d.ownerId }
        : null;
  }
}

/** A project-level workflow (dev-notes/modules/actions.md); hangs off its
 *  project, and its graph off it. */
@model('action')
export class ActionModel {
  @field('uuid') id!: string;
  @parent('project') @field('uuid') projectId!: string;
}
