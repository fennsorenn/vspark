/**
 * Projects as `project` documents (name, description, the active switch),
 * bound to the backend's projects table.
 *
 * Project writes are not undoable: creating, deleting or switching a project
 * on or off is not an edit inside the project, and the tab's undo stack spans
 * pages — Ctrl+Z in an editor must not delete the project it was opened from.
 */
import { useSyncExternalStore } from 'react';
import { useMeshAll, useMeshDoc } from '@fennsorenn/mesh-react';
import { useCollection } from './useCollection';
import { randomUUID } from '@fennsorenn/mesh';
import { collectionOf, putDoc } from './docs';
import { getMeshHandles, onProjectsLoaded, projectsLoaded } from './peer';
import {
  actionLabel,
  reportRejected,
  ReportedError,
  watch,
} from './writeFeedback';

export interface ProjectDoc {
  id: string;
  name: string;
  description: string;
  /** Off: the data stays and can be edited, but nothing in it runs. */
  active: boolean;
  createdAt?: string;
  /** The home (peer id) of the server the project lives on: its parent in
   *  the mesh tree. The server sets it on create whatever the tab sends. */
  home?: string;
}

const OPTS = { undo: false } as const;
const col = () => collectionOf<ProjectDoc>('project');

/** Every project, newest first. */
export function useProjects(): ProjectDoc[] {
  const all = useMeshAll(useCollection<ProjectDoc>('project'));
  return [...all].sort((a, b) =>
    (b.createdAt ?? '').localeCompare(a.createdAt ?? '')
  );
}

/** One project, or undefined while unknown. */
export function useProjectDoc(
  id: string | null | undefined
): ProjectDoc | undefined {
  return useMeshDoc(useCollection<ProjectDoc>('project'), id ?? '');
}

/** True once this tab has the server's project list, so a project that is
 *  not in it does not exist (rather than not having arrived yet). */
export function useProjectsLoaded(): boolean {
  return useSyncExternalStore(onProjectsLoaded, projectsLoaded);
}

/** Create a project; resolves with it once the backend accepted it, throws
 *  (after telling the user) when it was refused. */
export async function createProject(
  name: string,
  description = ''
): Promise<ProjectDoc> {
  const home = getMeshHandles()?.serverPeerId;
  const doc: ProjectDoc = {
    id: randomUUID(),
    name,
    description,
    active: true,
    ...(home ? { home } : {}),
  };
  const outcome = await putDoc(col(), doc, OPTS).ack;
  if (outcome.status === 'rejected') {
    reportRejected(actionLabel('project'), outcome.reason);
    throw new ReportedError(outcome.reason ?? 'project create refused');
  }
  return doc;
}

/** Switch a project on or off. */
export function setProjectActive(id: string, active: boolean): void {
  if (!col().get(id)) return;
  watch(col().set(id, 'active', active, OPTS).ack, actionLabel('project'));
}

/** Rename a project and/or change its description. Empty names are
 *  ignored (the server refuses a project without one). */
export function updateProject(
  id: string,
  changes: { name?: string; description?: string }
): void {
  if (!col().get(id)) return;
  const name = changes.name?.trim();
  if (name)
    watch(col().set(id, 'name', name, OPTS).ack, actionLabel('project'));
  if (changes.description !== undefined)
    watch(
      col().set(id, 'description', changes.description.trim(), OPTS).ack,
      actionLabel('project')
    );
}

/** Delete a project and everything in it. Resolves false when refused. */
export async function deleteProject(id: string): Promise<boolean> {
  if (!col().get(id)) return false;
  const outcome = await col().remove(id, OPTS).ack;
  if (outcome.status === 'rejected') {
    reportRejected(actionLabel('project'), outcome.reason);
    return false;
  }
  return true;
}
