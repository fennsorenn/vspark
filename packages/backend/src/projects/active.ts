/** Whether a project is switched on (./activation.ts does the switching). On
 *  its own, for modules that activation.ts itself imports. */
import { getDb } from '../db/index.js';

/** Is the project switched on? Unknown projects are not. */
export function isProjectActive(projectId: string): boolean {
  const row = getDb()
    .prepare('SELECT active FROM projects WHERE id = ?')
    .get(projectId) as { active: number } | undefined;
  return !!row && row.active !== 0;
}
