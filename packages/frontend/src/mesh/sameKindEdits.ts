/**
 * Same-kind edits (multi-select step 7, dev-notes/plans/multi-select.md):
 * when every selected scene node or compose layer has the primary's kind, an
 * edit made in the Properties panel goes to all of them. Only what the edit
 * changes is copied — the panel often writes a whole object back
 * (`config: { ...layer.config, opacity }`), and copying that would overwrite
 * the other items' own settings — and the whole edit is ONE undo step.
 */
import { useEditorStore } from '../store/editorStore';
import { collectionOf } from './docs';
import { meshBatch } from './peer';

type Rtype = 'scene_node' | 'compose_layer';

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The leaves of `next` that differ from `prev`, as dotted paths. Plain
 *  objects are compared field by field; anything else as a whole. */
export function changedLeaves(
  prev: unknown,
  next: Record<string, unknown>,
  prefix = ''
): [string, unknown][] {
  const out: [string, unknown][] = [];
  const before = isPlainObject(prev) ? prev : {};
  for (const [k, v] of Object.entries(next)) {
    const path = prefix + k;
    if (isPlainObject(v) && isPlainObject(before[k]))
      out.push(...changedLeaves(before[k], v, `${path}.`));
    else if (JSON.stringify(before[k]) !== JSON.stringify(v))
      out.push([path, v]);
  }
  return out;
}

/** The other selected items an edit of `primaryId` also goes to: all of
 *  them when every selected item has the primary's kind, else none. */
export function sameKindPeers(
  ids: readonly string[] | undefined,
  primaryId: string,
  kindOf: (id: string) => string | undefined
): string[] {
  if (!ids || ids.length < 2 || !ids.includes(primaryId)) return [];
  const kind = kindOf(primaryId);
  if (kind === undefined) return [];
  return ids.every((id) => kindOf(id) === kind)
    ? ids.filter((id) => id !== primaryId)
    : [];
}

/** The peers of the primary in the live selection of `rtype`. */
export function selectedPeers(rtype: Rtype, primaryId: string): string[] {
  const col = collectionOf<{ kind?: string }>(rtype);
  return sameKindPeers(
    useEditorStore.getState().selections[rtype]?.ids,
    primaryId,
    (id) => col.get(id)?.kind
  );
}

/** Commit `writePrimary` and copy the changes `patch` makes over `before`
 *  (the primary's current values) to the same-kind peers, as one undo
 *  step. Without peers it is just `writePrimary`. */
export function commitWithPeers(
  rtype: Rtype,
  primaryId: string,
  before: unknown,
  patch: Record<string, unknown>,
  writePrimary: () => void,
  writePath: (id: string, path: string, value: unknown) => void
): void {
  const peers = selectedPeers(rtype, primaryId);
  if (peers.length === 0) {
    writePrimary();
    return;
  }
  const leaves = changedLeaves(before, patch);
  meshBatch(() => {
    writePrimary();
    for (const id of peers)
      for (const [path, value] of leaves) writePath(id, path, value);
  });
}
