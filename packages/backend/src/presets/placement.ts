/**
 * What a fresh placement from the library needs to know about the project:
 * its themes and the names already in use, read from the mesh store — the
 * same documents a tab reads them from, handed to the shared
 * placementDefaults (@vspark/shared/placement).
 */
import { parentOf } from '@fennsorenn/mesh';
import { placementDefaults, type ProjectDocs } from '@vspark/shared/placement';
import type { Theme } from '@vspark/shared/looks';
import { getMeshCollection } from '../mesh/index.js';

type Doc = Record<string, unknown>;

const all = (rtype: string): Doc[] =>
  (getMeshCollection(rtype)?.all() ?? []) as Doc[];

/** The project's documents the names come from. */
export function projectDocs(): ProjectDocs {
  return {
    variables: [...all('variable'), ...all('runtime_variable')],
    logic: all('logic'),
    actions: all('action'),
    lookup: (rtype, id) => getMeshCollection(rtype)?.get(id) as Doc | undefined,
  };
}

/** `payload` placed into `projectId` as a new widget: unique names, the
 *  themes' looks and frames. */
export function placeFresh<P>(payload: P, projectId: string): P {
  const themes = (all('theme') as unknown as Theme[]).filter(
    (t) => parentOf(t)?.id === projectId
  );
  return placementDefaults(payload, {
    projectId,
    themes,
    docs: projectDocs(),
  });
}
