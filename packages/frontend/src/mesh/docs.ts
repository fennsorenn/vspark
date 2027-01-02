/**
 * The tab's documents, used like a store: read, create, edit, delete — straight
 * on the mesh collections (plans/mesh-store-surface.md step 3).
 *
 * There is no copy to keep in sync and no REST fallback. A write applies to
 * this tab's replica at once (so every component reading it re-renders), goes
 * to whoever decides it, and is logged on this tab's undo stack. When it is
 * refused it rolls back on its own, and the user is told (see
 * {@link ./writeFeedback}). Components read through the `@fennsorenn/mesh-react`
 * hooks; this module is for the imperative side (event handlers, actions).
 */
import {
  type Collection,
  type NodeRef,
  type PlaceOpts,
  type WriteHandle,
  type WriteOpts,
  withParent,
} from '@fennsorenn/mesh';
import { typedCollection } from '@vspark/shared/models';
import { getMeshHandles, meshBatch } from './peer';
import { parentElementId, parentOf } from './tree';
import { ReportedError, stands } from './writeFeedback';

type Doc = { id: string };

/** The collection for `rtype`. The peer exists before the app renders. */
export function collectionOf<T extends object = Record<string, unknown>>(
  rtype: string
): Collection<T> {
  const handles = getMeshHandles();
  if (!handles) throw new Error('mesh: the tab peer is not up');
  return typedCollection<T>(handles.peer, rtype);
}

// --- where a document sits ---------------------------------------------------
//
// No field says it: a create names the parent, a move changes it, and
// `parentOf(doc)` reads it (./tree).

/** Where among its siblings a document goes: before or after one of them, or
 *  first or last (the default for a new one). Lists come in sibling order. */
export type SlotOpts = Omit<PlaceOpts, 'parent'>;

/** The slot that puts documents at `index` of `siblings` (in order, without
 *  the ones that go there). */
export function slotAt(
  siblings: readonly { id: string }[],
  index: number
): SlotOpts {
  const at = Math.max(0, Math.min(index, siblings.length));
  if (at > 0) return { after: siblings[at - 1]!.id };
  return siblings.length ? { before: siblings[0]!.id } : { at: 'end' };
}

/** Create `doc` under `parent` (this tab's own home when none is given). */
export const createUnder = <T extends object>(
  col: Collection<T>,
  doc: T,
  parent?: NodeRef,
  opts: WriteOpts & SlotOpts = {}
): WriteHandle => col.create(doc, { ...opts, ...(parent ? { parent } : {}) });

/** Write a whole document: replace it where it is, or create it under
 *  `parent`. */
export const putDoc = <T extends Doc>(
  col: Collection<T>,
  doc: T,
  parent?: NodeRef,
  opts: WriteOpts = {}
): WriteHandle =>
  col.get(doc.id)
    ? col.set(doc.id, '', doc, opts)
    : createUnder(col, doc, parent, opts);

/** The kinds of element a scene is made of. */
export type ElementRtype = 'scene_node' | 'compose_layer';

/** The root of the scene element `id` is in (its own id for a root). */
export function sceneRootOf(rtype: ElementRtype, id: string): string {
  const col = collectionOf(rtype);
  let at = id;
  for (let n = 0; n < 1000; n++) {
    const up = parentElementId(col.get(at));
    if (up === null) break;
    at = up;
  }
  return at;
}

/** The project a document of a scene is in. Undefined for a scene another home
 *  shares with us: what is above its root is not here. */
export function projectIdOf(doc: object | undefined): string | undefined {
  const p = parentOf(doc);
  if (p?.rtype === 'project') return p.id;
  const root =
    p?.rtype === 'scene'
      ? p
      : p?.rtype === 'scene_node'
        ? elementRef(p.rtype, sceneRootOf(p.rtype, p.id))
        : p?.rtype === 'compose_layer'
          ? { rtype: p.rtype, id: sceneRootOf(p.rtype, p.id) }
          : null;
  const above = root && parentOf(collectionOf(root.rtype).get(root.id));
  return above?.rtype === 'project' ? above.id : undefined;
}

/** What `id` names: an element, or the scene (`scene`, its own type) that
 *  scene nodes are in. */
export const elementRef = (rtype: ElementRtype, id: string): NodeRef => ({
  rtype:
    rtype === 'scene_node' && collectionOf('scene').get(id) ? 'scene' : rtype,
  id,
});

/** Where a move puts element `id`: under `parentId`, or at the top of its
 *  scene for null. */
export const elementPlace = (
  rtype: ElementRtype,
  id: string,
  parentId: string | null
): NodeRef => elementRef(rtype, parentId ?? sceneRootOf(rtype, id));

/** Move an element ({@link elementPlace}), to `slot` among its siblings there
 *  (default: after them), with the fields that change along with it: one undo
 *  step. The handle stands for both, as a set is decided whole. Without a slot,
 *  an element that is there already only has its fields changed. */
export function moveElement(
  rtype: ElementRtype,
  id: string,
  parentId: string | null,
  patch: object = {},
  slot?: SlotOpts
): WriteHandle | undefined {
  const col = collectionOf(rtype);
  const doc = col.get(id);
  if (!doc) return undefined;
  const parent = elementPlace(rtype, id, parentId);
  const moves = !!slot || parentOf(doc)?.id !== parent.id;
  const edits = Object.keys(patch).length > 0;
  if (!moves) return edits ? col.update(id, patch) : undefined;
  return meshBatch(() => {
    const moved = col.move(id, { parent, ...slot });
    return edits ? col.update(id, patch) : moved;
  });
}

/** {@link moveElement} as an action of its own. */
export function commitMove(
  rtype: ElementRtype,
  id: string,
  parentId: string | null,
  patch?: object,
  slot?: SlotOpts
): void {
  moveElement(rtype, id, parentId, patch, slot);
}

/** One document, or undefined. */
export function readDoc<T extends object>(
  rtype: string,
  id: string
): T | undefined {
  return collectionOf<T>(rtype).get(id);
}

/** One document as committed: without the previews laid over it (a drag or
 *  a typed value in flight shows in `readDoc`, not here). */
export function committedDoc<T extends object>(
  rtype: string,
  id: string
): T | undefined {
  const handles = getMeshHandles();
  if (!handles) throw new Error('mesh: the tab peer is not up');
  return handles.peer.store().get(rtype, id) as T | undefined;
}

/** Edit one field (a dotted path) — one undo step, unless `opts.undo` is
 *  `false`. */
export function setField(
  rtype: string,
  id: string,
  path: string,
  value: unknown,
  opts?: { undo?: boolean }
): WriteHandle | undefined {
  const col = collectionOf(rtype);
  if (!col.get(id)) return undefined;
  return opts ? col.set(id, path, value, opts) : col.set(id, path, value);
}

/** Minimum ms between previews of one field (about 30 per second): a slider
 *  calls this at pointer rate. The commit carries the final value. */
const PREVIEW_INTERVAL_MS = 33;
const lastPreview = new Map<string, number>();

/** In-flight value of one field, on the lossy `preview` channel: everyone sees
 *  it as an overlay over the document, nothing persists, nothing is logged for
 *  undo, and the overlay clears when the committed write lands. */
export function previewField(
  rtype: string,
  id: string,
  path: string,
  value: unknown
): void {
  const col = collectionOf(rtype);
  if (!col.get(id)) return;
  const key = `${rtype}\0${id}\0${path}`;
  const now = Date.now();
  if (now - (lastPreview.get(key) ?? 0) < PREVIEW_INTERVAL_MS) return;
  lastPreview.set(key, now);
  col.set(id, path, value, { channel: 'preview' });
}

/** Edit several fields as one op (a merge-patch, flattened to leaves) — one
 *  undo step. Siblings of a nested leaf survive. */
export function patchDoc(
  rtype: string,
  id: string,
  patch: object
): WriteHandle | undefined {
  const col = collectionOf(rtype);
  if (!col.get(id)) return undefined;
  return col.update(id, patch);
}

/** Create a document the caller has built (id included) under `parent`, after
 *  the ones there unless `slot` says otherwise.
 *  Resolves with it once it is decided; throws when it is refused
 *  (the user has been told then). */
export async function createDoc<T extends Doc>(
  rtype: string,
  doc: T,
  parent: NodeRef,
  slot?: SlotOpts
): Promise<T> {
  const outcome = await createUnder(collectionOf<T>(rtype), doc, parent, slot)
    .ack;
  if (!stands(outcome)) throw new ReportedError(`${rtype} create refused`);
  return withParent(doc, parent);
}

/** Delete a document and everything contained in it (child documents, and
 *  the behaviors, effects, clips and graphs hanging off them) as one undo
 *  action. Resolves false when it was refused. */
export async function removeDoc(rtype: string, id: string): Promise<boolean> {
  const col = collectionOf(rtype);
  if (!col.get(id)) return false;
  return stands(await col.remove(id).ack);
}
