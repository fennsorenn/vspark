/**
 * Where documents sit, read off the documents themselves: every one the mesh
 * hands out carries its parent (`parentOf`). Nothing here needs the peer, so it
 * works on any list a component holds, spawned copies and projected nodes
 * included.
 *
 * An element (scene node or compose layer) at the top of its scene has the
 * scene's root as its parent, like an element in a group has the group. Most
 * lists leave the scene roots out.
 */
import { parentOf } from '@fennsorenn/mesh';

export { parentOf };

type Doc = { id: string };
const ELEMENTS = new Set(['scene', 'scene_node', 'compose_layer']);

/** The element or scene root a document sits directly under; null for a scene
 *  root (and for what isn't under an element). */
export function parentElementId(doc: object | null | undefined): string | null {
  const p = parentOf(doc);
  return p && ELEMENTS.has(p.rtype) ? p.id : null;
}

/** For each of `docs`, the root of the scene it is in: its own id for a root.
 *  The roots themselves needn't be listed. */
export function rootsIn<T extends Doc>(docs: readonly T[]): (d: T) => string {
  const byId = new Map<string, T>(docs.map((d) => [d.id, d]));
  const known = new Map<string, string>();
  return (d) => {
    const path: string[] = [];
    let at: T | undefined = d;
    let root = d.id;
    while (at && !path.includes(at.id)) {
      const have = known.get(at.id);
      if (have !== undefined) {
        root = have;
        break;
      }
      path.push(at.id);
      const up = parentElementId(at);
      root = up ?? at.id;
      at = up === null ? undefined : byId.get(up);
    }
    for (const id of path) known.set(id, root);
    return root;
  };
}

/** For each of `docs`, the element it is in; null at the top of its scene (and
 *  for a scene root). The roots themselves needn't be listed. */
export function groupsIn<T extends Doc>(
  docs: readonly T[]
): (d: T) => string | null {
  const rootOf = rootsIn(docs);
  return (d) => {
    const up = parentElementId(d);
    return up === rootOf(d) ? null : up;
  };
}

/** The ones of `docs` in the scene with root `rootId` (the root itself, if it
 *  is listed, included). */
export function inScene<T extends Doc>(
  docs: readonly T[],
  rootId: string | null | undefined
): T[] {
  if (!rootId) return [];
  const rootOf = rootsIn(docs);
  return docs.filter((d) => rootOf(d) === rootId);
}

/** The ones of `docs` directly under `parentId`. */
export const childrenIn = <T extends object>(
  docs: readonly T[],
  parentId: string | null | undefined
): T[] => (parentId ? docs.filter((d) => parentOf(d)?.id === parentId) : []);

/** Whether `doc` sits directly under document `id` of type `rtype`. */
export function isUnder(doc: object, rtype: string, id: string): boolean {
  const p = parentOf(doc);
  return p?.rtype === rtype && p.id === id;
}

/** The id of what a document hangs off (a behavior's node); '' for none. */
export const parentIdOf = (doc: object | null | undefined): string =>
  parentOf(doc)?.id ?? '';
