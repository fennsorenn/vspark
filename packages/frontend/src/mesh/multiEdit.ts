/**
 * Editing several scene nodes or compose layers of one kind through the
 * Properties panel (multi-select step 8, dev-notes/plans/multi-select.md).
 *
 * The panel for a kind is the ordinary single-item panel, filled from one of
 * the selected items (the representative). While it is open, the multi-edit
 * scope is set, and the commit helpers below — the panel files import them
 * in place of mesh/writes and mesh/layerWrites — copy every write aimed at
 * the representative to the other items of the scope: only the values the
 * write changes (the panel often writes a whole object back, e.g.
 * `config: { ...layer.config, opacity }`, and copying that would overwrite the
 * other items' own settings), all of it as ONE undo step. Fields that belong
 * to one item (name, place in the tree) are never copied.
 */
import { getPath } from '@vspark/shared/composites';
import {
  commitNodePatch as nodePatch,
  commitNodePath as nodePath,
} from './writes';
import {
  commitLayerPatch as layerPatch,
  commitLayerPath as layerPath,
} from './layerWrites';
import { committedDoc } from './docs';
import { meshBatch } from './peer';
import type { StageObject } from '../store/editorStore';
import type { ComposeLayerRecord } from '../api/client';

export type MultiRtype = 'scene_node' | 'compose_layer';

export interface MultiEditScope {
  rtype: MultiRtype;
  /** Every item the edits go to, the representative among them. */
  ids: readonly string[];
  representativeId: string;
}

let scope: MultiEditScope | null = null;

/** Set while a multi-edit panel is open (MultiSelectionProperties). */
export function setMultiEditScope(next: MultiEditScope | null): void {
  scope = next;
}

export function multiEditScope(): MultiEditScope | null {
  return scope;
}

/** Top-level fields that belong to one item and are never copied. */
const OWN_FIELDS = new Set([
  'id',
  'name',
  'kind',
  'parentId',
  'boneAttachment',
  'orderKey',
  'rootSceneNodeId',
  'rootComposeSceneId',
]);

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const hasKeys = (v: Record<string, unknown>) => Object.keys(v).length > 0;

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
    // An object the representative lacks is compared against nothing, so only
    // its own leaves are copied: copying it as one value would replace the
    // other items' object, with their own fields in it.
    if (isPlainObject(v) && (isPlainObject(before[k]) || hasKeys(v)))
      out.push(...changedLeaves(before[k], v, `${path}.`));
    else if (JSON.stringify(before[k]) !== JSON.stringify(v))
      out.push([path, v]);
  }
  return out;
}

/** The leaves a path write changes on `doc`. */
export function pathLeaves(
  doc: unknown,
  path: string,
  value: unknown
): [string, unknown][] {
  const before = getPath(doc, path);
  if (isPlainObject(value) && (isPlainObject(before) || hasKeys(value)))
    return changedLeaves(before, value, `${path}.`);
  return JSON.stringify(before) === JSON.stringify(value)
    ? []
    : [[path, value]];
}

const ownField = (path: string) => OWN_FIELDS.has(path.split('.')[0]!);

/** The value a write of `value` at `path` puts at `target` (undefined when
 *  the write does not reach it). */
function valueUnder(path: string, value: unknown, target: string): unknown {
  if (target === path) return value;
  return target.startsWith(`${path}.`)
    ? getPath(value, target.slice(path.length + 1))
    : undefined;
}

/** The other items a write to `id` goes to (none outside a scope). */
function peersOf(rtype: MultiRtype, id: string): string[] {
  if (!scope || scope.rtype !== rtype || scope.representativeId !== id)
    return [];
  return scope.ids.filter((x) => x !== id);
}

/** The path of a value the user typed into a field showing "mixed", while
 *  that field commits (see {@link commitTyped}). */
let typedPath: string | null = null;

/** Run a commit from a control that shows "mixed" and was given a value by
 *  the user: the value at `path` goes to every item, even where it equals the
 *  representative's own (the diff below would skip it). Such a control starts
 *  empty and commits nothing when left untouched (NumInput), so only a value
 *  the user entered gets here. */
export function commitTyped(path: string, commit: () => void): void {
  const prev = typedPath;
  typedPath = path;
  try {
    commit();
  } finally {
    typedPath = prev;
  }
}

function fanOut(
  rtype: MultiRtype,
  id: string,
  leaves: () => [string, unknown][],
  writeOwn: () => void,
  writeLeaf: (id: string, path: string, value: unknown) => void,
  valueAt: (path: string) => unknown
): void {
  const peers = peersOf(rtype, id);
  if (peers.length === 0) {
    writeOwn();
    return;
  }
  // Computed before the own write lands: the diff is against the values the
  // representative had, i.e. what the user changed.
  const copy = leaves().filter(([p]) => !ownField(p));
  if (
    typedPath &&
    !ownField(typedPath) &&
    !copy.some(([p]) => p === typedPath)
  ) {
    const typed = valueAt(typedPath);
    if (typed !== undefined) copy.push([typedPath, typed]);
  }
  meshBatch(() => {
    writeOwn();
    for (const peer of peers) for (const [p, v] of copy) writeLeaf(peer, p, v);
  });
}

// The diff is against the committed document: a control previews its value
// while it is being typed or dragged, so the replica already shows the new
// value when the commit comes, and diffing against it would copy nothing.
const docOf = (rtype: MultiRtype, id: string) => committedDoc(rtype, id);

export function commitNodePath(
  nodeId: string,
  path: string,
  value: unknown
): void {
  fanOut(
    'scene_node',
    nodeId,
    () => pathLeaves(docOf('scene_node', nodeId), path, value),
    () => nodePath(nodeId, path, value),
    nodePath,
    (p) => valueUnder(path, value, p)
  );
}

export function commitNodePatch(
  nodeId: string,
  patch: Partial<StageObject>
): void {
  fanOut(
    'scene_node',
    nodeId,
    () =>
      changedLeaves(
        docOf('scene_node', nodeId),
        patch as Record<string, unknown>
      ),
    () => nodePatch(nodeId, patch),
    nodePath,
    (p) => getPath(patch, p)
  );
}

export function commitLayerPath(
  id: string,
  path: string,
  value: unknown
): void {
  fanOut(
    'compose_layer',
    id,
    () => pathLeaves(docOf('compose_layer', id), path, value),
    () => layerPath(id, path, value),
    layerPath,
    (p) => valueUnder(path, value, p)
  );
}

export function commitLayerPatch(
  id: string,
  patch: Partial<ComposeLayerRecord>
): void {
  fanOut(
    'compose_layer',
    id,
    () =>
      changedLeaves(
        docOf('compose_layer', id),
        patch as Record<string, unknown>
      ),
    () => layerPatch(id, patch),
    layerPath,
    (p) => getPath(patch, p)
  );
}

/** Write one value to every item (the basic fields of a multi-selection,
 *  e.g. position): ONE undo step. */
export function commitAll(
  rtype: MultiRtype,
  ids: readonly string[],
  path: string,
  value: unknown
): void {
  const write = rtype === 'scene_node' ? nodePath : layerPath;
  meshBatch(() => {
    for (const id of ids) write(id, path, value);
  });
}

/** For controls that commit on their own (text drafts bound with
 *  useLayerField / useMeshField): run their commit, and copy `value` to the
 *  other items of the scope when it differs from what the representative
 *  had — all ONE undo step. */
export function commitWithScope(
  rtype: MultiRtype,
  id: string,
  path: string,
  value: unknown,
  commitOwn: () => void
): void {
  const peers = peersOf(rtype, id);
  const changed = pathLeaves(docOf(rtype, id), path, value).length > 0;
  if (peers.length === 0 || !changed || ownField(path)) {
    commitOwn();
    return;
  }
  const write = rtype === 'scene_node' ? nodePath : layerPath;
  meshBatch(() => {
    commitOwn();
    for (const peer of peers) write(peer, path, value);
  });
}
