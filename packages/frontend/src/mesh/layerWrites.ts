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
import { randomUUID } from '@fennsorenn/mesh';
import {
  compareByOrder,
  keyBetween,
  keysBetween,
} from '@vspark/shared/orderKeys';
import { topmostIds } from '../store/listSelection';
import { commitElementsDelete, elementsDeletePlan } from './elementBatch';
import { meshBatch } from './peer';
import { actionLabel, reportRejected, ReportedError } from './writeFeedback';
import {
  collectionOf,
  createDoc,
  createUnder,
  patchDoc,
  previewField,
  removeDoc,
  setAndMove,
  setField,
  updateAndMove,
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
import { useProjectStore } from '../store/projectStore';
import { type StageObject } from '../store/editorTypes';
import type { ComposeLayerRecord } from '../api/client';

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
 *  preview would be a root overlay that replaces the whole document. */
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
    ...children.map((c) => setAndMove(col, c.id, 'parentId', newParentId).ack),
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

/** What deleting several layers would do (see {@link elementsDeletePlan}). */
export const layersDeletePlan = (ids: readonly string[]) =>
  elementsDeletePlan(RTYPE, ids);

/** Delete several layers as ONE undo action (see
 *  {@link commitElementsDelete}). */
export const commitLayersDelete = (
  ids: readonly string[],
  keepChildren: boolean
) => commitElementsDelete(RTYPE, ids, keepChildren);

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

/** One child's part of a group / ungroup: its new order key and changed
 *  geometry (components/editor/composeGroup.ts plans them). */
export interface RegroupedChild {
  id: string;
  orderKey: string;
  patch: Partial<
    Pick<ComposeLayerRecord, 'x' | 'y' | 'width' | 'height' | 'rotation'>
  >;
}

/** Await a batch's acks and report the first refusal. */
async function settle(
  acks: Promise<{ status: string; reason?: string }>[]
): Promise<boolean> {
  const outcomes = await Promise.all(acks);
  const refused = outcomes.find((o) => o.status === 'rejected');
  if (refused) reportRejected(actionLabel(RTYPE), refused.reason);
  return !refused;
}

/** Create the group layer `group` and move `children` into it — ONE undo
 *  action (the writes are issued inside the batch, the acks awaited after). */
export function commitGroupLayers(
  group: ComposeLayerRecord,
  children: readonly RegroupedChild[]
): Promise<boolean> {
  const col = collectionOf(RTYPE);
  const acks = meshBatch(() => [
    createUnder(col, group as unknown as Record<string, unknown>).ack,
    ...children.map(
      (c) =>
        updateAndMove(col, c.id, {
          ...c.patch,
          parentId: group.id,
          orderKey: c.orderKey,
        }).ack
    ),
  ]);
  return settle(acks);
}

/** Move each group's children into its parent with their new geometry and
 *  delete the group — ONE undo action for all of them. */
export function commitUngroupLayer(
  plans: readonly {
    groupId: string;
    parentId: string | null;
    children: readonly RegroupedChild[];
  }[]
): Promise<boolean> {
  const col = collectionOf(RTYPE);
  const acks = meshBatch(() =>
    plans.flatMap((p) => [
      ...p.children.map(
        (c) =>
          updateAndMove(col, c.id, {
            ...c.patch,
            parentId: p.parentId,
            orderKey: c.orderKey,
          }).ack
      ),
      col.remove(p.groupId).ack,
    ])
  );
  return settle(acks);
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
    projectId: useProjectStore.getState().projectId ?? '',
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
  if (refusePartMove(RTYPE, layerId)) throw new ReportedError('composite part');
  const nodeCol = collectionOf('scene_node');
  const layerCol = collectionOf(RTYPE);
  const subtree = [
    ...all().filter((l) => (l.parentId ?? null) === layerId),
  ].reverse();
  const acks = meshBatch(() => [
    createUnder(nodeCol, node as unknown as Record<string, unknown>).ack,
    ...subtree.map((l) => layerCol.remove(l.id).ack),
    layerCol.remove(layerId).ack,
  ]);
  const outcomes = await Promise.all(acks);
  const bad = outcomes.find((o) => o.status === 'rejected');
  if (bad && bad.status === 'rejected') {
    reportRejected(actionLabel(RTYPE), bad.reason);
    throw new ReportedError(bad.reason ?? 'promote refused');
  }
  return node;
}

/** Create an empty compose scene (a `kind: 'compose_scene'` root layer) in the
 *  open project, after the last one. Resolves its id. */
export async function commitComposeSceneCreate(name: string): Promise<string> {
  const projectId = useProjectStore.getState().projectId ?? '';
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
