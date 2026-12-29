/** Logic graphs and their owners. Re-exported from `types.ts`. */

// --- Logic (user-built signal graphs with owner scoping) ---

export type LogicOwnerKind =
  | 'project'
  | 'scene_node'
  | 'compose_layer'
  /** An Action's graph (dev-notes/modules/actions.md). */
  | 'action'
  /** A Behavior's graph (dev-notes/modules/component-managers.md). Stored
   *  as Logic so the canvas, mesh sync and undo are shared, but run by the
   *  behavior's manager, never by LogicManager. */
  | 'behavior';

export interface Logic {
  id: string;
  ownerKind: LogicOwnerKind;
  ownerId: string;
  name: string;
  enabled: boolean;
  descriptor: unknown;
  nodeState?: unknown;
  createdAt: string;
  updatedAt: string;
}
