/**
 * Active and inactive projects (plan: dev-notes/plans/project-activation.md).
 *
 * An inactive project keeps its data and can be edited, but nothing of it
 * runs: each runtime asks `isProjectActive` (or filters on
 * `ACTIVE_PROJECT_NODES`) before it starts something, and `setProjectActive`
 * makes every runtime reconcile that project when the switch changes.
 * Any number of projects may be active at once (decided by the user,
 * 2026-12-14).
 *
 * Runtimes that live outside this module's imports (Overlive, OBS) register
 * a reconciler with `onProjectActivation` when they start, so this module
 * does not import them.
 */
import { getDb } from '../db/index.js';
import { refreshAllBehaviorManagers } from '../behaviors/refresh.js';
import {
  emitProjectLoaded,
  emitProjectUnloaded,
} from '../plugins/projectEvents.js';

export { ACTIVE_PROJECT_NODES } from './activeSql.js';

/** Is the project switched on? Unknown projects are not. */
export function isProjectActive(projectId: string): boolean {
  const row = getDb()
    .prepare('SELECT active FROM projects WHERE id = ?')
    .get(projectId) as { active: number } | undefined;
  return !!row && row.active !== 0;
}

/** The user's projects that are switched on. (The owner_peer_id filter is
 *  historical: peer-owned rows, migration 040, are gone since 076.) */
export function activeProjectIds(): string[] {
  return (
    getDb()
      .prepare(
        'SELECT id FROM projects WHERE active = 1 AND owner_peer_id IS NULL'
      )
      .all() as { id: string }[]
  ).map((r) => r.id);
}

type Reconciler = (projectId: string, active: boolean) => void | Promise<void>;
const reconcilers = new Set<Reconciler>();

/** Run `fn` whenever a project is switched on or off. */
export function onProjectActivation(fn: Reconciler): () => void {
  reconcilers.add(fn);
  return () => reconcilers.delete(fn);
}

/**
 * The project's switch changed (the row already says so): bring every
 * runtime in line. Idempotent — each runtime re-reads what it should run.
 */
export function projectActivationChanged(projectId: string): void {
  const active = isProjectActive(projectId);
  refreshAllBehaviorManagers();
  for (const fn of reconcilers) {
    try {
      const r = fn(projectId, active);
      if (r && typeof (r as Promise<void>).catch === 'function')
        (r as Promise<void>).catch((e) =>
          console.error('[projects] activation reconcile failed:', e)
        );
    } catch (e) {
      console.error('[projects] activation reconcile failed:', e);
    }
  }
  if (active) emitProjectLoaded(projectId);
  else emitProjectUnloaded(projectId);
}

/** Tests: drop registered reconcilers. */
export function resetProjectActivation(): void {
  reconcilers.clear();
}
