/** The logic (signal graph) document type this server stores (`@stored`,
 *  mesh/stored.ts). */
import type { ValidateContext } from '@fennsorenn/mesh';
import { LogicModel } from '@vspark/shared/models';
import {
  toGraphDescriptor,
  type GraphDescriptorDoc,
} from '@vspark/shared/signal';
import { getDb } from '../db/index.js';
import { type Dto, rowExists, stored, TAB_AUTHORED } from '../mesh/stored.js';
import { behaviorGraphLifecycle } from '../behaviors/graphLifecycle.js';
import { validateBehaviorGraph } from '../behaviors/storedGraph.js';
import { logicLifecycle } from './lifecycle.js';
import { validateDescriptor } from './manager.js';

/** Behavior-owned graphs being removed (onRemoving → onRemoved). */
const removingBehaviorGraphs = new Set<string>();

@stored({ table: 'logic', clients: TAB_AUTHORED })
export class StoredLogic extends LogicModel {
  /** A graph's descriptor IS its program: committing one starts, restarts
   *  or stops the running instance. A behavior's graph runs in its
   *  behavior's manager, not in LogicManager, so its manager rebuilds it
   *  instead. */
  static onSaved(d: Dto): void {
    if (d.ownerKind === 'behavior') behaviorGraphLifecycle.onGraphCommitted();
    else logicLifecycle.onCommitted(d.id as string);
  }

  /** The row is gone by onRemoved; note whose graph it was while it
   *  exists. */
  static onRemoving(id: string): void {
    if (
      getDb()
        .prepare("SELECT 1 FROM logic WHERE id = ? AND owner_kind = 'behavior'")
        .get(id)
    )
      removingBehaviorGraphs.add(id);
  }

  static onRemoved(id: string): void {
    if (removingBehaviorGraphs.delete(id))
      behaviorGraphLifecycle.onGraphCommitted();
    else logicLifecycle.onRemoved(id);
  }

  /** A project-owned graph hangs off its project in the tree. Our tabs reach
   *  it through their grant rooted at this server's home; no grant to
   *  another peer is rooted at a project, so the placement gives no one
   *  else access. The descriptor IS the program, so an unrunnable one is
   *  refused rather than persisted and left to fail at reconcile. This is
   *  the mesh equivalent of the 400 the PUT route used to return, and the
   *  only place the check lives, since REST and tabs both write through
   *  here. The canvas commits `set(id, 'descriptor', …)`; the check sees the
   *  whole document. A behavior's graph is checked on its own terms (it must
   *  also be buildable); both hold the nodes to their kind's `owners`
   *  metadata. */
  static validate(data: unknown, { prev }: ValidateContext<Dto>): Dto {
    const d = data as Dto;
    if (d.descriptor) {
      const descriptor = toGraphDescriptor(d.descriptor as GraphDescriptorDoc);
      const prevDoc = (prev as Dto | undefined)?.descriptor;
      if (d.ownerKind === 'behavior')
        validateBehaviorGraph(
          descriptor,
          prevDoc ? toGraphDescriptor(prevDoc as GraphDescriptorDoc) : undefined
        );
      else
        validateDescriptor(
          descriptor,
          String(d.ownerKind),
          prevDoc ? toGraphDescriptor(prevDoc as GraphDescriptorDoc) : undefined
        );
    }
    return d;
  }

  static persists(d: Dto): boolean {
    return d.ownerKind === 'project'
      ? rowExists('projects', d.ownerId)
      : d.ownerKind === 'scene_node'
        ? rowExists('scene_nodes', d.ownerId)
        : d.ownerKind === 'action'
          ? rowExists('actions', d.ownerId)
          : d.ownerKind === 'behavior'
            ? rowExists('behaviors', d.ownerId)
            : rowExists('compose_layers', d.ownerId);
  }
}
