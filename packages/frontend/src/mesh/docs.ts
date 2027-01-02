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
  type DocPatch,
  type NodeRef,
  setPath,
  type WriteHandle,
  type WriteOpts,
} from '@fennsorenn/mesh';
import { parentFromFields, typedCollection } from '@vspark/shared/models';
import { getMeshHandles, meshBatch } from './peer';
import {
  actionLabel,
  reportRejected,
  ReportedError,
  watch,
} from './writeFeedback';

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
// TEMP(mesh-0.4, V1b): the mesh manages a document's parent, but the documents
// still name it in fields of their own too. These write both, in one set: the
// server refuses a write that leaves them apart.

const fieldsParent = (rtype: string, doc: object): NodeRef | null =>
  parentFromFields(rtype, doc as Record<string, unknown>, (id) =>
    collectionOf('spawn').get(id) ? 'spawn' : undefined
  );

/** Create `doc` where its fields say it sits. */
export function createUnder<T extends object>(
  col: Collection<T>,
  doc: T,
  opts: WriteOpts = {}
): WriteHandle {
  const parent = fieldsParent(col.rtype, doc);
  return col.create(doc, { ...opts, ...(parent ? { parent } : {}) });
}

/** Make a change that leaves document `id` as `next`; when that names another
 *  parent, move the document there with it. The change's handle: a set is
 *  decided whole, so it stands for both. */
function moving<T extends object>(
  col: Collection<T>,
  id: string,
  next: (doc: T) => object,
  write: () => WriteHandle,
  opts?: WriteOpts
): WriteHandle {
  const doc = col.get(id);
  const from = doc && fieldsParent(col.rtype, doc);
  const to = doc && fieldsParent(col.rtype, next(doc));
  if (!to || (from?.id === to.id && from.rtype === to.rtype)) return write();
  return meshBatch(() => {
    col.move(id, { parent: to }, opts);
    return write();
  });
}

/** Write a whole document: replace it, moving it when its fields name another
 *  parent, or create it where they say. */
export const putDoc = <T extends { id: string }>(
  col: Collection<T>,
  doc: T,
  opts: WriteOpts = {}
): WriteHandle =>
  col.get(doc.id)
    ? moving(
        col,
        doc.id,
        () => doc,
        () => col.set(doc.id, '', doc, opts),
        opts
      )
    : createUnder(col, doc, opts);

/** Set one field, and move the document when that names another parent. */
export const setAndMove = <T extends object>(
  col: Collection<T>,
  id: string,
  path: string,
  value: unknown,
  opts?: { undo?: boolean }
): WriteHandle =>
  moving(
    col,
    id,
    (d) => setPath(d, path, value) as object,
    () => (opts ? col.set(id, path, value, opts) : col.set(id, path, value)),
    opts
  );

/** Set several fields, and move the document when they name another parent. */
export const updateAndMove = <T extends object>(
  col: Collection<T>,
  id: string,
  patch: object
): WriteHandle =>
  moving(
    col,
    id,
    (d) => ({ ...d, ...patch }),
    () => col.update(id, patch as DocPatch<T>)
  );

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
  const h = setAndMove(col, id, path, value, opts);
  watch(h.ack, actionLabel(rtype));
  return h;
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
  const h = updateAndMove(col, id, patch);
  watch(h.ack, actionLabel(rtype));
  return h;
}

/** Create a document the caller has built (id included). Resolves once it is
 *  decided; throws, after telling the user, when it is refused. */
export async function createDoc<T extends Doc>(
  rtype: string,
  doc: T
): Promise<T> {
  const outcome = await createUnder(collectionOf<T>(rtype), doc).ack;
  if (outcome.status === 'rejected') {
    reportRejected(actionLabel(rtype), outcome.reason);
    throw new ReportedError(outcome.reason ?? `${rtype} create refused`);
  }
  return doc;
}

/** Delete a document and everything contained in it (child documents, and
 *  the behaviors, effects, clips and graphs hanging off them) as one undo
 *  action. Resolves false when it was refused. */
export async function removeDoc(rtype: string, id: string): Promise<boolean> {
  const col = collectionOf(rtype);
  if (!col.get(id)) return false;
  const outcome = await col.remove(id).ack;
  if (outcome.status !== 'rejected') return true;
  reportRejected(actionLabel(rtype), outcome.reason);
  return false;
}
