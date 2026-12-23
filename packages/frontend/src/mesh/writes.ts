/**
 * Scene-node writes on the mesh (see ./docs for the primitives).
 *
 * Two levels, matching the mesh's own channels:
 *
 *   - `preview*` — live, uncommitted, on the lossy `preview` channel: everyone
 *     sees it as an overlay, nothing persists, no undo entry.
 *   - `commit*` — a committed write: persisted by the backend, and logged on
 *     this tab's undo stack. One call, one undo step, so bind controls with
 *     {@link ../hooks/useMeshField}, which commits once per gesture.
 *
 * Dotted paths are native (`Collection.set(id, path, value)`), so an edit
 * stamps exactly its own path: two clients editing different fields of one node
 * don't clobber each other.
 *
 * A node projected from a peer's placed object (Phase 6) is written through the
 * REST client, whose remote-write router hands it to the owner — until the
 * Phase-6 legacy goes (mesh-sole-channel W7).
 *
 * Anything that spans several writes belongs in a `meshBatch` so the user
 * undoes the action rather than its individual writes.
 */
import { setPath } from '@vspark/mesh';
import { meshBatch, meshRecordUndoStep } from './peer';
import {
  collectionOf,
  createDoc,
  patchDoc,
  previewField,
  removeDoc,
  setField,
} from './docs';
import { actionLabel, reportRejected } from './writeFeedback';
import { getCollabScenes, mountCollabScene } from '../api/client';
import { useConnectionsStore } from '../store/connectionsStore';
import { pushToast } from '../store/toastStore';
import i18n from '../i18n';
import { composeLayersNow } from './compose';
import { sceneNodesNow } from './nodes';
import {
  isCompositeRoot,
  markerPath,
  partDeleteBlocked,
  partMoveBlocked,
} from './composites';
import { useEditorStore, type StageObject } from '../store/editorStore';
import { api } from '../api/client';

import { randomUUID } from '@vspark/shared/sync';
const RTYPE = 'scene_node';

const projected = (id: string): StageObject | undefined =>
  useEditorStore.getState().projectedNodes.find((n) => n.id === id);

/** Phase 6: the whole top-level field a path lives in, for the REST write a
 *  projected node goes through (REST takes fields, not paths). */
function restPatch(
  node: StageObject,
  path: string,
  value: unknown
): Partial<StageObject> {
  const field = path.split('.')[0] as keyof StageObject;
  return { [field]: setPath(node, path, value)[field] } as Partial<StageObject>;
}

/** Live, uncommitted edit of one node field. */
export function previewNodePath(
  nodeId: string,
  path: string,
  value: unknown
): void {
  if (projected(nodeId)) return;
  previewField(RTYPE, nodeId, path, value);
}

/** In-flight transform values for a node gesture, on the `preview` channel.
 *
 *  Takes the flat gesture payload (`{x, y, rx, …}`) and writes ONE overlay PER
 *  SCALAR, at `components.transform.<field>`. Not one overlay at
 *  `components.transform`: that would blank the component's other fields —
 *  opacity, castShadow, receiveShadow — for every watching tab for the duration
 *  of the drag. */
export function previewNodeTransform(
  nodeId: string,
  transform: Record<string, number>
): void {
  if (projected(nodeId)) return;
  const col = collectionOf(RTYPE);
  if (!col.get(nodeId)) return;
  // This tab shows its own gesture through `liveNodes` too: node lists skip
  // transform previews (mesh/nodes.ts). The commit clears it.
  useEditorStore.getState().setLiveNode(nodeId, transform);
  for (const [f, v] of Object.entries(transform))
    col.set(nodeId, `components.transform.${f}`, v, { channel: 'preview' });
}

/** Commit one field. One call = one undo step. */
export function commitNodePath(
  nodeId: string,
  path: string,
  value: unknown
): void {
  // A composite's part stays in its container (mesh/composites.ts).
  if (
    path === 'parentId' &&
    partMoveBlocked(RTYPE, nodeId, (value as string | null) ?? null)
  )
    return;
  const remote = projected(nodeId);
  if (remote) {
    void api.updateNode(nodeId, restPatch(remote, path, value));
    return;
  }
  setField(RTYPE, nodeId, path, value);
}

/** Commit a (possibly nested) partial as one op — flattened to leaves, so
 *  siblings of a nested leaf survive. */
export function commitNodePatch(
  nodeId: string,
  patch: Partial<StageObject>
): void {
  if (
    'parentId' in patch &&
    partMoveBlocked(RTYPE, nodeId, patch.parentId ?? null)
  )
    return;
  if (projected(nodeId)) {
    void api.updateNode(nodeId, patch);
    return;
  }
  patchDoc(RTYPE, nodeId, patch);
}

/** Delete a node and everything contained in it, as one undo action. */
export function commitNodeDelete(nodeId: string): Promise<boolean> {
  // A composite's part goes only with the composite (mesh/composites.ts).
  if (partDeleteBlocked(RTYPE, nodeId)) return Promise.resolve(false);
  if (projected(nodeId))
    return api
      .deleteNode(nodeId)
      .then(() => true)
      .catch(() => false);
  return removeDoc(RTYPE, nodeId);
}

/** Re-parent a node's direct children onto `newParentId`, then delete it — one
 *  undo action, so "delete but keep children" reverses in a single step. */
export async function commitNodeDeleteKeepChildren(
  nodeId: string,
  newParentId: string | null
): Promise<boolean> {
  const col = collectionOf(RTYPE);
  if (!col.get(nodeId)) return false;
  if (partDeleteBlocked(RTYPE, nodeId)) return false;
  const children = sceneNodesNow().filter((n) => n.parentId === nodeId);
  // Keeping a composite's parts means dissolving it first, in the same undo
  // action — otherwise its parts couldn't leave it.
  const composite = isCompositeRoot(RTYPE, nodeId);
  const acks = meshBatch(() => [
    ...(composite ? [col.set(nodeId, markerPath(RTYPE), null).ack] : []),
    ...children.map((c) => col.set(c.id, 'parentId', newParentId).ack),
    col.remove(nodeId).ack,
  ]);
  const outcomes = await Promise.all(acks);
  const refused = outcomes.find((o) => o.status === 'rejected');
  if (refused && refused.status === 'rejected')
    reportRejected(actionLabel(RTYPE), refused.reason);
  return !refused;
}

/** Create a node; the backend re-derives `projectId` and validates the doc. */
export function commitNodeCreate(
  sceneId: string,
  spec: {
    name: string;
    kind: string;
    parentId?: string | null;
    boneAttachment?: string | null;
    filePath?: string | null;
    components?: Record<string, unknown>;
    properties?: StageObject['properties'];
  }
): Promise<StageObject> {
  return createDoc<StageObject>(RTYPE, {
    id: randomUUID(),
    rootSceneNodeId: sceneId,
    projectId: useEditorStore.getState().projectId ?? '',
    parentId: spec.parentId ?? null,
    boneAttachment: spec.boneAttachment ?? null,
    name: spec.name,
    kind: spec.kind,
    filePath: spec.filePath ?? null,
    components: spec.components ?? {},
    properties: spec.properties ?? {},
    hidden: false,
  });
}

// --- scenes -------------------------------------------------------------------

/** Create an empty scene (a `kind: 'scene'` root node) in the open project.
 *  Resolves the new scene's id. */
export async function commitSceneCreate(name: string): Promise<string> {
  const id = randomUUID();
  await createDoc<StageObject>(RTYPE, {
    id,
    rootSceneNodeId: id,
    projectId: useEditorStore.getState().projectId ?? '',
    parentId: null,
    boneAttachment: null,
    name,
    kind: 'scene',
    filePath: null,
    components: {},
    properties: {},
    hidden: false,
  });
  return id;
}

/** The collab link of a scene this server mounted from someone, if any. */
export function mountedSceneLink(
  sceneId: string
): { peerId: string; projectId: string } | undefined {
  const link = useConnectionsStore.getState().collabScenes[sceneId];
  return link?.role === 'mounted' ? link : undefined;
}

/** Delete a scene as ONE undo action: everything in its containment tree,
 *  plus the compose camera views that show one of its cameras (a reference,
 *  not containment). A scene this server mounted from its author is only
 *  removed from this project instead ({@link removeMountedScene}). */
export async function commitSceneDelete(sceneId: string): Promise<boolean> {
  const link = mountedSceneLink(sceneId);
  if (link) return removeMountedScene(sceneId, link);
  const nodesCol = collectionOf(RTYPE);
  const layersCol = collectionOf('compose_layer');
  if (!nodesCol.get(sceneId)) return false;
  const views = cameraViewsOf(sceneId);
  const outcomes = await Promise.all(
    meshBatch(() => [
      ...views
        .filter((l) => layersCol.get(l.id))
        .map((l) => layersCol.remove(l.id)),
      ...nodesCol.removeTree(sceneId),
    ]).map((h) => h.ack)
  );
  const refused = outcomes.find((o) => o.status === 'rejected');
  if (refused && refused.status === 'rejected')
    reportRejected(actionLabel(RTYPE), refused.reason);
  return !refused;
}

/** The compose camera views that show one of scene `sceneId`'s cameras. */
function cameraViewsOf(sceneId: string) {
  const inScene = new Set(
    sceneNodesNow()
      .filter((n) => n.rootSceneNodeId === sceneId)
      .map((n) => n.id)
  );
  return composeLayersNow().filter(
    (l) => l.cameraNodeId && inScene.has(l.cameraNodeId)
  );
}

/** Remove a scene this server mounted from this project only. **Decided**
 *  (user, 2026-12-22, audit P#1): the author keeps the scene and its offer,
 *  so it can be added again under "Shared with you". Our server swallows the
 *  removal and unlinks the scene (backend `scene_node` beforeTx); dropping
 *  its cache of the scene clears it from this tab too. Nothing of it is a
 *  document edit we could undo, so the undo step mounts the scene
 *  again from its author — who has to be online for that.
 *
 *  The scene's camera views are our own documents: our server removes them
 *  with the scene (they reference its cameras, which are gone), and the undo
 *  creates them again once the re-mount has brought those cameras back. */
async function removeMountedScene(
  sceneId: string,
  link: { peerId: string; projectId: string }
): Promise<boolean> {
  const nodesCol = collectionOf(RTYPE);
  if (!nodesCol.get(sceneId)) return false;
  const name = (nodesCol.get(sceneId) as { name?: string }).name ?? '';
  let views: Record<string, unknown>[] = [];
  const remove = () => {
    const layersCol = collectionOf('compose_layer');
    views = cameraViewsOf(sceneId)
      .map((l) => layersCol.get(l.id))
      .filter((d): d is Record<string, unknown> & { id: string } => !!d)
      .map((d) => structuredClone(d));
    return nodesCol.removeTree(sceneId, { undo: false });
  };
  const outcomes = await Promise.all(
    meshBatch(() => {
      const handles = remove();
      meshRecordUndoStep({
        undo: () => void remountScene(sceneId, name, link, views),
        redo: () => {
          if (nodesCol.get(sceneId)) remove();
        },
      });
      return handles;
    }).map((h) => h.ack)
  );
  void getCollabScenes()
    .then((l) => useConnectionsStore.getState().setCollabScenes(l))
    .catch(() => {});
  const refused = outcomes.find((o) => o.status === 'rejected');
  if (refused && refused.status === 'rejected')
    reportRejected(actionLabel(RTYPE), refused.reason);
  return !refused;
}

/** How long an undo waits for the re-mounted scene to arrive. The author
 *  sends no refusal — it ignores a mount it won't serve — so not arriving in
 *  time is how a failed re-mount shows. */
export const REMOUNT_TIMEOUT_MS = 30_000;

/** Resolves true once document `id` is in `rtype`'s collection, false after
 *  `ms`. */
function whenDoc(rtype: string, id: string, ms: number): Promise<boolean> {
  const col = collectionOf(rtype);
  if (col.get(id)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      clearTimeout(timer);
      stop();
      resolve(ok);
    };
    const timer = setTimeout(() => done(false), ms);
    const stop = col.observe('**', () => {
      if (col.get(id)) done(true);
    });
  });
}

/** Undo of {@link removeMountedScene}: mount the scene again from its
 *  author (their current state) and put back the camera views that showed
 *  it, or say why it can't be done now. */
async function remountScene(
  sceneId: string,
  name: string,
  link: { peerId: string; projectId: string },
  views: Record<string, unknown>[]
): Promise<void> {
  const conn = useConnectionsStore.getState();
  const tr = (key: string) =>
    i18n.t(key, {
      ns: 'sceneGraph',
      name,
      author: conn.nameById[link.peerId] ?? link.peerId.slice(0, 8),
    }) as string;
  if (!conn.connectedIds.includes(link.peerId)) {
    pushToast('error', tr('scenes.undoRemoveOffline'));
    return;
  }
  if (!conn.offers[link.peerId]?.some((o) => o.objectId === sceneId)) {
    pushToast('error', tr('scenes.undoRemoveNotShared'));
    return;
  }
  try {
    await mountCollabScene(link.peerId, sceneId, link.projectId);
  } catch {
    pushToast('error', tr('scenes.undoRemoveFailed'));
    return;
  }
  if (!(await whenDoc(RTYPE, sceneId, REMOUNT_TIMEOUT_MS))) {
    pushToast('error', tr('scenes.undoRemoveFailed'));
    return;
  }
  const layersCol = collectionOf('compose_layer');
  for (const view of views) {
    const camera = view.cameraNodeId as string;
    if (layersCol.get(view.id as string)) continue;
    // The cameras may arrive just after the scene root.
    if (await whenDoc(RTYPE, camera, 5_000))
      layersCol.create(view as never, { undo: false });
  }
}
