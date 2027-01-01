/**
 * A collection of the tab's peer in a component, its documents typed `T`.
 *
 * TEMP(mesh-0.4, decision 6): goes with `typedCollection`
 * (@vspark/shared/models), once the model classes declare every field of their
 * documents and mesh-react's `useCollection(Class)` is typed by itself.
 */
import type { Collection } from '@fennsorenn/mesh';
import { useMesh } from '@fennsorenn/mesh-react';
import { typedCollection } from '@vspark/shared/models';

export const useCollection = <T extends object = Record<string, unknown>>(
  rtype: string
): Collection<T> => typedCollection<T>(useMesh(), rtype);
