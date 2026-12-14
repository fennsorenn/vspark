/** Scene nodes of active projects, as a sub-select (plan:
 *  dev-notes/plans/project-activation.md). Behavior managers run only the
 *  behaviors on these. Peer-owned projects keep `active = 1`, so mounted
 *  collab scenes run as before. Kept free of imports: behaviors/refresh.ts and
 *  projects/activation.ts both use it. */
export const ACTIVE_PROJECT_NODES =
  'SELECT n.id FROM scene_nodes n JOIN projects p ON p.id = n.project_id WHERE p.active = 1';
