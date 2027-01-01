/**
 * Spawned copies, expanded from `spawn` documents (@vspark/shared/spawn).
 *
 * A spawn is not a node or a layer: it names a source and what its copy shows
 * differently. What draws a scene asks for its documents WITH the copies
 * (`useWithSpawns`, `withSpawnsNow`); the scene tree, the inspector and every
 * write path read the plain lists from `mesh/nodes.ts` / `mesh/compose.ts` and
 * never see them. A copy's id is its spawn's (`__spawn:…`), so runtime
 * overrides, media playback and the spawn's clip address it like any entity.
 */
import { useMemo } from 'react';
import { useMeshSelector } from '@fennsorenn/mesh-react';
import { useCollection } from './useCollection';
import {
  SPAWN_RTYPE,
  withSpawnedCopies,
  type SpawnDoc,
  type SpawnKind,
} from '@vspark/shared/spawn';
import { collectionOf } from './docs';

/** The spawns this tab holds (every project's: a copy is only added where
 *  its source is listed, so the list itself needs no project filter). */
export function useSpawns(): SpawnDoc[] {
  return useMeshSelector(useCollection<SpawnDoc>(SPAWN_RTYPE), '**', (c) =>
    c.all()
  );
}

export const spawnsNow = (): SpawnDoc[] =>
  collectionOf<SpawnDoc>(SPAWN_RTYPE).all();

/** `docs` plus the copies of the spawns of `kind` whose source is in them.
 *  Returns `docs` itself while there is nothing to add. */
export function useWithSpawns<T extends { id: string }>(
  kind: SpawnKind,
  docs: T[]
): T[] {
  const spawns = useSpawns();
  return useMemo(
    () => withSpawnedCopies(docs, spawns, kind),
    [docs, spawns, kind]
  );
}

/** Imperative form (frame loops). */
export const withSpawnsNow = <T extends { id: string }>(
  kind: SpawnKind,
  docs: T[]
): T[] => withSpawnedCopies(docs, spawnsNow(), kind);
