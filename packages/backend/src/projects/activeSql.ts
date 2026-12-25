/** Scene nodes of active projects, as a sub-select (plan:
 *  dev-notes/plans/project-activation.md). Behavior managers run only the
 *  behaviors on these. (A scene mounted from another server is not a row
 *  here: its behaviors run at its author.) Kept free of imports: behaviors/refresh.ts and
 *  projects/activation.ts both use it. */
export const ACTIVE_PROJECT_NODES =
  'SELECT n.id FROM scene_nodes n JOIN projects p ON p.id = n.project_id WHERE p.active = 1';
