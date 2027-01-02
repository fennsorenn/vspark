/**
 * Compose-layer writes on the mesh (see ./docs for the primitives).
 *
 * Two things differ from scene nodes:
 *
 *   - **Siblings are in paint order**, back to front. The mesh keeps the order;
 *     a move names the sibling the layer goes in front of (`slotAt`), so
 *     concurrent moves by two peers commute.
 *   - **A compose scene is itself a compose_layer document** — the root of its
 *     tree. Deleting one is a subtree delete, like deleting a node with
 *     children.
 */
import { randomUUID, withParent } from '@fennsorenn/mesh';
import { topmostIds } from '../store/listSelection';
import { commitElementsDelete, elementsDeletePlan } from './elementBatch';
import { meshBatch } from './peer';
import { allStand, ReportedError } from './writeFeedback';
import {
  collectionOf,
  createDoc,
  createUnder,
  commitMove,
  elementPlace,
  moveElement,
  patchDoc,
  previewField,
  removeDoc,
  setField,
  sceneRootOf,
  slotAt,
  type SlotOpts,
} from './docs';
import { composeAllNow } from './compose';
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
import { childrenIn, parentElementId } from './tree';
import { sceneContentRoot } from './nodes';

const RTYPE = 'compose_layer';
const all = composeAllNow;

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
  setField(RTYPE, id, path, value);
}

export function commitLayerPatch(
  id: string,
  patch: Partial<ComposeLayerRecord>
): void {
  patchDoc(RTYPE, id, patch);
}

/** Move a layer under `parentId` (null: the top of its compose scene), to
 *  `slot` among its siblings there (default: in front of them). */
export function commitLayerMove(
  id: string,
  parentId: string | null,
  slot?: SlotOpts
): void {
  if (partMoveBlocked(RTYPE, id, parentId)) return;
  commitMove(RTYPE, id, parentId, undefined, slot);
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
  const to = elementPlace(RTYPE, id, newParentId).id;
  const children = childrenIn(all(), id);
  // Keeping a composite's parts means dissolving it first, in the same undo
  // action — otherwise its parts couldn't leave it.
  const composite = isCompositeRoot(RTYPE, id);
  const acks = meshBatch(() => [
    ...(composite ? [col.set(id, markerPath(RTYPE), null).ack] : []),
    ...children.map((c) => moveElement(RTYPE, c.id, to)!.ack),
    col.remove(id).ack,
  ]);
  return allStand(acks);
}

// ── Several layers at once (multi-select, dev-notes/plans/multi-select.md) ──

const parentOfLayer = (id: string) =>
  parentElementId(all().find((l) => l.id === id));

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
  const up = (id: string) => parentElementId(byId.get(id));
  const insideMoved = (id: string, cand: string | null): boolean => {
    for (let p = cand, n = 0; p && n < 1000; p = up(p), n++)
      if (p === id) return true;
    return false;
  };
  const moving = topmostIds(ids, parentOfLayer).filter((id) => {
    if (!byId.has(id) || insideMoved(id, parentId)) return false;
    return (
      up(id) === (parentId ?? sceneRootOf(RTYPE, id)) ||
      !owningCompositeId(RTYPE, id)
    );
  });
  if (moving.length === 0) return [];
  const movingSet = new Set(moving);
  // Siblings at the target, without the moved ones. The top level is that of
  // the moved layers' scene.
  const to = elementPlace(RTYPE, moving[0]!, parentId).id;
  const rest = childrenIn(layers, to).filter((l) => !movingSet.has(l.id));
  // `moving` is front-first like `index`, the siblings are in paint order: from
  // the back, each goes in front of the one before it.
  let slot = slotAt(rest, rest.length - Math.max(0, index));
  meshBatch(() => {
    for (const id of moving.slice().reverse()) {
      commitMove(RTYPE, id, to, undefined, slot);
      slot = { after: id };
    }
  });
  return moving;
}

/** One child's part of a group / ungroup: its changed geometry
 *  (components/editor/composeGroup.ts plans them). */
export interface RegroupedChild {
  id: string;
  patch: Partial<
    Pick<ComposeLayerRecord, 'x' | 'y' | 'width' | 'height' | 'rotation'>
  >;
}

/** Create the group layer `group` under `parentId` in the place of the front-most
 *  of `children` (back first) and move them into it — ONE undo action (the
 *  writes are issued inside the batch, the acks awaited after). */
export function commitGroupLayers(
  group: ComposeLayerRecord,
  parentId: string,
  children: readonly RegroupedChild[]
): Promise<boolean> {
  const col = collectionOf(RTYPE);
  const acks = meshBatch(() => [
    createUnder(
      col,
      group as unknown as Record<string, unknown>,
      { rtype: RTYPE, id: parentId },
      { after: children[children.length - 1]!.id }
    ).ack,
    ...children.map((c) => moveElement(RTYPE, c.id, group.id, c.patch)!.ack),
  ]);
  return allStand(acks);
}

/** Move each group's children into its place in its parent with their new
 *  geometry and delete the group — ONE undo action for all of them. */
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
          moveElement(RTYPE, c.id, p.parentId, c.patch, {
            before: p.groupId,
          })!.ack
      ),
      col.remove(p.groupId).ack,
    ])
  );
  return allStand(acks);
}

/** Create a layer in a compose scene, under its layer `parentId` if given. A
 *  new layer goes to the FRONT of its sibling group. */
export function commitLayerCreate(
  composeSceneId: string,
  spec: Omit<Partial<ComposeLayerRecord>, 'id' | 'kind'> & {
    name: string;
    kind: string;
    parentId?: string | null;
  }
): Promise<ComposeLayerRecord> {
  const parentId = spec.parentId ?? composeSceneId;
  const doc = {
    id: randomUUID(),
    cameraNodeId: spec.cameraNodeId ?? null,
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
    visible: spec.visible !== false,
  } as ComposeLayerRecord;

  return createDoc(RTYPE, doc, { rtype: RTYPE, id: parentId });
}

/**
 * Promote a compose layer into a 3D node: create the node in scene `sceneId`
 * and remove the layer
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
  sceneId: string,
  layerId: string
): Promise<StageObject> {
  // Promoting removes the layer; a composite's part stays where it is.
  if (refusePartMove(RTYPE, layerId)) throw new ReportedError('composite part');
  const nodeCol = collectionOf('scene_node');
  const layerCol = collectionOf(RTYPE);
  const parent = { rtype: 'scene', id: sceneContentRoot(sceneId) };
  const acks = meshBatch(() => [
    createUnder(nodeCol, node as unknown as Record<string, unknown>, parent)
      .ack,
    layerCol.remove(layerId).ack,
  ]);
  if (!(await allStand(acks))) throw new ReportedError('promote refused');
  return withParent(node, parent);
}

/** Create an empty compose scene (a `kind: 'compose_scene'` root layer) in the
 *  open project, after the last one. Resolves its id. */
export async function commitComposeSceneCreate(name: string): Promise<string> {
  const projectId = useProjectStore.getState().projectId ?? '';
  const id = randomUUID();
  const scene = {
    id,
    cameraNodeId: null,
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
    visible: true,
  } as unknown as ComposeLayerRecord;
  await createDoc(RTYPE, scene, { rtype: 'project', id: projectId });
  return id;
}
