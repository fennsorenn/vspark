/**
 * Parent helpers of vspark's model classes (./*.ts): where a document hangs
 * in the tree when a `@parent` field can't say it (the parent depends on the
 * document, or the field may hold an empty string).
 */
import { HOME_RTYPE } from '@fennsorenn/mesh';

export type Dto = Record<string, unknown>;
export type ParentRef = { rtype: string; id: string } | null;

/** Channels beyond the mesh's default pair (`committed`, `preview`). */
export const RUNTIME = 'runtime';
export const CONTROL = 'control';

/** The mesh's built-in home type: each peer's home document, named by its
 *  peer address, is the root of its tree. */
export const HOME = HOME_RTYPE;

export const nonEmpty = (v: unknown): v is string =>
  typeof v === 'string' && v !== '';

/** Hangs off the home whose peer id is in `field`. */
export const homeOf =
  (field: string) =>
  (d: Dto): ParentRef =>
    nonEmpty(d[field]) ? { rtype: HOME, id: d[field] } : null;

/** Hangs off the project whose id is in `field`. */
export const inProject =
  (field = 'projectId') =>
  (d: Dto): ParentRef =>
    nonEmpty(d[field]) ? { rtype: 'project', id: d[field] } : null;

/** The first parent one of `fs` finds. */
export const either =
  (...fs: ((d: Dto) => ParentRef)[]) =>
  (d: Dto): ParentRef => {
    for (const f of fs) {
      const p = f(d);
      if (p) return p;
    }
    return null;
  };

/** Hangs off the document of type `rtype` whose id is in `field`, if the
 *  field holds a string (an empty one included, unlike `@parent`). */
export const stringRef =
  (rtype: string, field: string) =>
  (d: Dto): ParentRef =>
    typeof d[field] === 'string' ? { rtype, id: d[field] as string } : null;

/** A document scoped to a scene node or compose layer by a (kind, id) pair. */
export const scopedTo =
  (kindField: string, idField: string) =>
  (d: Dto): ParentRef =>
    (d[kindField] === 'scene_node' || d[kindField] === 'compose_layer') &&
    typeof d[idField] === 'string' &&
    d[idField] !== ''
      ? { rtype: d[kindField] as string, id: d[idField] as string }
      : null;
