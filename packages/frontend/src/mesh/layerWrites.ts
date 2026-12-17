/**
 * Compose-layer writes on the mesh (see ./docs for the primitives).
 *
 * Two things differ from scene nodes:
 *
 *   - **Sibling order is a fractional key.** A move writes ONE layer's
 *     `orderKey`, generated strictly between its new neighbours, so concurrent
 *     moves by two peers commute. {@link orderKeyForIndex} is the one place
 *     that computes it.
 *   - **A compose scene is itself a compose_layer document** — the root of its
 *     tree. Deleting one is a subtree delete, like deleting a node with
 *     children.
 */
import {
  keyBetween,
  keysBetween,
  compareByOrder,
} from '@vspark/shared/fracIndex';
import { topmostIds } from '../store/listSelection';
import { getMeshHandles, meshBatch } from './peer';
import { actionLabel, reportRejected } from './writeFeedback';
import {
  collectionOf,
  createDoc,
  patchDoc,
  previewField,
  removeDoc,
  setField,
} from './docs';
import { composeAllNow, composeScenesNow } from './compose';
import {
  isCompositeRoot,
  markerPath,
  owningCompositeId,
  partDeleteBlocked,
  partMoveBlocked,
  refusePartMove,
} from './composites';
import { useEditorStore, type StageObject } from '../store/editorStore';
import type { ComposeLayerRecord } from '../api/client';

import { randomUUID } from '@vspark/shared/sync';
const RTYPE = 'compose_layer';
const all = composeAllNow;

/** Siblings of a layer in paint order (ascending key = back→front). Two peers
 *  inserting into the same gap can generate the same key, so `id` breaks the
 *  tie — identically on every peer. */
export function orderedSiblingsOf(
  layer: Pick<ComposeLayerRecord, 'id' | 'rootComposeSceneId' | 'parentId'>
): ComposeLayerRecord[] {
  return all()
    .filter(
      (l) =>
        l.rootComposeSceneId === layer.rootComposeSceneId &&
        (l.parentId ?? null) === (layer.parentId ?? null)
    )
    .sort(compareByOrder);
}

/** The key that lands `layerId` at `index` in the back→front sequence of
 *  `siblings` (which may still contain the layer itself). */
export function orderKeyForIndex(
  siblings: ComposeLayerRecord[],
  layerId: string,
  index: number
): string {
  const rest = siblings.filter((l) => l.id !== layerId);
  const at = Math.max(0, Math.min(index, rest.length));
  return keyBetween(rest[at - 1]?.orderKey ?? null, rest[at]?.orderKey ?? null);
}

/** In-flight gesture value, on the mesh's lossy `preview` channel: one
 *  overlay per path, so other tabs watch the gesture without it becoming model
 *  state, and the overlay clears when the committed write lands. A pathless
 *  ephemeral write would be a root overlay that replaces the whole document. */
export function previewLayerFields(
  id: string,
  patch: Record<string, unknown>
): void {
  const col = collectionOf(RTYPE);
  if (!col.get(id)) return;
  for (const [path, value] of Object.entries(patch))
    col.set(id, path, value, { channel: 'preview' });
}

/** In-flight value of one field (a colour being dragged), throttled like a
 *  slider: shown to everyone, not committed; the commit clears it. */
export function previewLayerPath(
  id: string,
  path: string,
  value: unknown
): void {
  previewField(RTYPE, id, path, value);
}

// A composite's part stays in its container and goes only with the composite
// (mesh/composites.ts): every move and delete below checks first.

export function commitLayerPath(
  id: string,
  path: string,
  value: unknown
): void {
  if (
    path === 'parentId' &&
    partMoveBlocked(RTYPE, id, (value as string | null) ?? null)
  )
    return;
  setField(RTYPE, id, path, value);
}

export function commitLayerPatch(
  id: string,
  patch: Partial<ComposeLayerRecord>
): void {
  if ('parentId' in patch && partMoveBlocked(RTYPE, id, patch.parentId ?? null))
    return;
  patchDoc(RTYPE, id, patch);
}

/** Delete a layer and everything under it as ONE undo action. A compose scene
 *  is just a layer with children, so this covers deleting a whole scene. */
export const commitLayerDelete = (id: string): Promise<boolean> =>
  partDeleteBlocked(RTYPE, id) ? Promise.resolve(false) : removeDoc(RTYPE, id);

/** Detach a layer's direct children onto `newParentId`, then delete it — one
 *  undo action, so the reparents don't unwind separately. */
export async function commitLayerDeleteKeepChildren(
  id: string,
  newParentId: string | null
): Promise<boolean> {
  const col = collectionOf(RTYPE);
  if (!col.get(id)) return false;
  if (partDeleteBlocked(RTYPE, id)) return false;
  const children = all().filter((l) => (l.parentId ?? null) === id);
  // Keeping a composite's parts means dissolving it first, in the same undo
  // action — otherwise its parts couldn't leave it.
  const composite = isCompositeRoot(RTYPE, id);
  const acks = meshBatch(() => [
    ...(composite ? [col.set(id, markerPath(RTYPE), null).ack] : []),
    ...children.map((c) => col.set(c.id, 'parentId', newParentId).ack),
    col.remove(id).ack,
  ]);
  const outcomes = await Promise.all(acks);
  const refused = outcomes.find((o) => o.status === 'rejected');
  if (refused && refused.status === 'rejected')
    reportRejected(actionLabel(RTYPE), refused.reason);
  return !refused;
}

// ── Several layers at once (multi-select, dev-notes/plans/multi-select.md) ──

const parentOfLayer = (id: string) =>
  all().find((l) => l.id === id)?.parentId ?? null;

/** What deleting `ids` would do: the layers that go (composite parts are
 *  skipped and counted), and how many of them have children of their own
 *  that are not being deleted too. */
export function layersDeletePlan(ids: readonly string[]): {
  ids: string[];
  skippedParts: number;
  withChildren: number;
} {
  const layers = all();
  const ok = ids.filter(
    (id) => layers.some((l) => l.id === id) && !owningCompositeId(RTYPE, id)
  );
  const set = new Set(ok);
  const withChildren = ok.filter((id) =>
    layers.some((l) => l.parentId === id && !set.has(l.id))
  ).length;
  return { ids: ok, skippedParts: ids.length - ok.length, withChildren };
}

/** Delete several layers as ONE undo action (`ids` from
 *  {@link layersDeletePlan}). With `keepChildren`, the children of a deleted
 *  layer that aren't deleted themselves move up to its nearest ancestor that
 *  stays (a composite among the deleted is dissolved first, as for one
 *  layer); without, a layer's subtree goes with it. */
export async function commitLayersDelete(
  ids: readonly string[],
  keepChildren: boolean
): Promise<boolean> {
  const col = collectionOf(RTYPE);
  const dead = new Set(ids.filter((id) => col.get(id)));
  if (dead.size === 0) return false;
  const handles = getMeshHandles();
  const acks = meshBatch(() => {
    const out: Promise<{ status: string; reason?: unknown }>[] = [];
    if (!keepChildren) {
      for (const id of topmostIds([...dead], parentOfLayer))
        for (const h of handles?.peer.removeTree(id) ?? []) out.push(h.ack);
      return out;
    }
    const layers = all();
    const keeper = (id: string): string | null => {
      let p = parentOfLayer(id);
      while (p && dead.has(p)) p = parentOfLayer(p);
      return p;
    };
    for (const id of dead) {
      if (isCompositeRoot(RTYPE, id))
        out.push(col.set(id, markerPath(RTYPE), null).ack);
      const to = keeper(id);
      for (const c of layers)
        if (c.parentId === id && !dead.has(c.id))
          out.push(col.set(c.id, 'parentId', to).ack);
    }
    for (const id of dead) out.push(col.remove(id).ack);
    return out;
  });
  const outcomes = await Promise.all(acks);
  const refused = outcomes.find((o) => o.status === 'rejected');
  if (refused)
    reportRejected(actionLabel(RTYPE), refused.reason as string | undefined);
  return !refused;
}

/** Move several layers of one compose scene under `parentId`, into the slot
 *  `index` among its children listed front-first (as the tree shows them),
 *  keeping their order — ONE undo action. `ids` are taken front-first; a
 *  layer inside another of them goes along with it; composite parts and a
 *  move into a layer's own subtree are left out. Returns the moved ids. */
export function commitLayersMove(
  ids: readonly string[],
  parentId: string | null,
  index: number
): string[] {
  const layers = all();
  const byId = new Map(layers.map((l) => [l.id, l]));
  const insideMoved = (id: string, cand: string | null): boolean => {
    for (
      let p = cand, n = 0;
      p && n < 1000;
      p = byId.get(p)?.parentId ?? null, n++
    )
      if (p === id) return true;
    return false;
  };
  const moving = topmostIds(ids, parentOfLayer).filter((id) => {
    const l = byId.get(id);
    if (!l || insideMoved(id, parentId)) return false;
    if ((l.parentId ?? null) !== parentId && owningCompositeId(RTYPE, id))
      return false;
    return true;
  });
  if (moving.length === 0) return [];
  const movingSet = new Set(moving);
  // Siblings at the target, front-first, without the moved ones.
  // Top-level layers have no parent, like the compose scenes themselves:
  // stay within the moved layers' scene.
  const scene = byId.get(moving[0]!)!.rootComposeSceneId;
  const rest = layers
    .filter(
      (l) =>
        (l.parentId ?? null) === parentId &&
        l.rootComposeSceneId === scene &&
        l.id !== scene &&
        !movingSet.has(l.id)
    )
    .sort((a, b) => compareByOrder(b, a));
  const at = Math.max(0, Math.min(index, rest.length));
  const above = rest[at - 1] ?? null; // nearer the front: the larger key
  const below = rest[at] ?? null;
  // Keys ascend back→front; the first of `moving` is the front-most.
  const keys = keysBetween(
    below?.orderKey ?? null,
    above?.orderKey ?? null,
    moving.length
  ).reverse();
  meshBatch(() =>
    moving.forEach((id, i) => {
      const patch: Partial<ComposeLayerRecord> = { orderKey: keys[i] };
      if ((byId.get(id)!.parentId ?? null) !== parentId)
        patch.parentId = parentId;
      patchDoc(RTYPE, id, patch);
    })
  );
  return moving;
}

/** Create a layer; the backend re-derives `projectId`. A new layer goes to the
 *  FRONT of its sibling group. */
export function commitLayerCreate(
  composeSceneId: string,
  spec: Omit<
    Partial<ComposeLayerRecord>,
    'id' | 'rootComposeSceneId' | 'projectId'
  > & { name: string; kind: string }
): Promise<ComposeLayerRecord> {
  const parentId = spec.parentId ?? null;
  const siblings = orderedSiblingsOf({
    id: '',
    rootComposeSceneId: composeSceneId,
    parentId,
  });
  const doc = {
    id: randomUUID(),
    projectId: useEditorStore.getState().projectId ?? '',
    rootComposeSceneId: composeSceneId,
    cameraNodeId: spec.cameraNodeId ?? null,
    parentId,
    name: spec.name,
    kind: spec.kind,
    assetId: spec.assetId ?? null,
    config: spec.config ?? {},
    x: spec.x ?? 0,
    y: spec.y ?? 0,
    width: spec.width ?? 320,
    height: spec.height ?? 180,
    rotation: spec.rotation ?? 0,
    anchorH: spec.anchorH ?? 'left',
    anchorV: spec.anchorV ?? 'top',
    orderKey: keyBetween(siblings[siblings.length - 1]?.orderKey ?? null, null),
    visible: spec.visible !== false,
  } as ComposeLayerRecord;

  return createDoc(RTYPE, doc);
}

/**
 * Promote a compose layer into a 3D node: create the node and remove the layer
 * as ONE undo action.
 *
 * Both writes are ISSUED inside the batch and their acks awaited afterwards —
 * `meshBatch` groups by issue time, not completion, so awaiting the create
 * before issuing the delete would put them in separate actions. Without that,
 * undo would bring the 2D layer back while leaving the 3D node behind (or vice
 * versa), which is a state the user never authored.
 */
export async function commitPromoteLayerToNode(
  node: StageObject,
  layerId: string
): Promise<StageObject> {
  // Promoting removes the layer; a composite's part stays where it is.
  if (refusePartMove(RTYPE, layerId)) throw new Error('composite part');
  const nodeCol = collectionOf('scene_node');
  const layerCol = collectionOf(RTYPE);
  const subtree = [
    ...all().filter((l) => (l.parentId ?? null) === layerId),
  ].reverse();
  const acks = meshBatch(() => [
    nodeCol.create(node as unknown as Record<string, unknown>).ack,
    ...subtree.map((l) => layerCol.remove(l.id).ack),
    layerCol.remove(layerId).ack,
  ]);
  const outcomes = await Promise.all(acks);
  const bad = outcomes.find((o) => o.status === 'rejected');
  if (bad && bad.status === 'rejected') {
    reportRejected(actionLabel(RTYPE), bad.reason);
    throw new Error(bad.reason ?? 'promote refused');
  }
  return node;
}

/** Create an empty compose scene (a `kind: 'compose_scene'` root layer) in the
 *  open project, after the last one. Resolves its id. */
export async function commitComposeSceneCreate(name: string): Promise<string> {
  const projectId = useEditorStore.getState().projectId ?? '';
  const keys = composeScenesNow()
    .map((c) => c.orderKey)
    .filter((k): k is string => typeof k === 'string')
    .sort();
  const last = keys[keys.length - 1];
  const id = randomUUID();
  await createDoc(RTYPE, {
    id,
    projectId,
    rootComposeSceneId: null,
    cameraNodeId: null,
    parentId: null,
    name,
    kind: 'compose_scene',
    assetId: null,
    config: {},
    x: 0,
    y: 0,
    width: 1920,
    height: 1080,
    rotation: 0,
    anchorH: 'left',
    anchorV: 'top',
    orderKey: keyBetween(last ?? null, null),
    visible: true,
  } as unknown as ComposeLayerRecord);
  return id;
}
