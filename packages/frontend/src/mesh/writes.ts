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
import { randomUUID, setPath } from '@fennsorenn/mesh';
import { meshBatch } from './peer';
import {
  collectionOf,
  createDoc,
  patchDoc,
  previewField,
  removeDoc,
  setAndMove,
  setField,
} from './docs';
import { actionLabel, reportRejected } from './writeFeedback';
import { composeLayersNow } from './compose';
import { sceneContentRoot, sceneNodesNow, scenesNow } from './nodes';
import type { ShareDoc } from './shares';
import {
  isCompositeRoot,
  markerPath,
  partDeleteBlocked,
  partMoveBlocked,
} from './composites';
import { useProjectStore } from '../store/projectStore';
import { useLiveViewStore } from '../store/liveViewStore';
import { useProjectedNodesStore } from '../store/projectedNodesStore';
import { type StageObject } from '../store/editorTypes';
import { api } from '../api/client';

const RTYPE = 'scene_node';

const projected = (id: string): StageObject | undefined =>
  useProjectedNodesStore.getState().projectedNodes.find((n) => n.id === id);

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
  useLiveViewStore.getState().setLiveNode(nodeId, transform);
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
  const node = projected(nodeId);
  if (node) {
    // REST takes whole top-level fields: merge the patch's nested fields into
    // the node's, as the mesh's merge-patch would.
    void api.updateNode(nodeId, mergeFields(node, patch));
    return;
  }
  patchDoc(RTYPE, nodeId, patch);
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** `patch`'s top-level fields with their nested objects merged into the
 *  node's. */
function mergeFields(
  node: StageObject,
  patch: Partial<StageObject>
): Partial<StageObject> {
  const merge = (base: unknown, over: unknown): unknown => {
    if (!isPlainObject(over) || !isPlainObject(base)) return over;
    const out: Record<string, unknown> = { ...base };
    for (const [k, v] of Object.entries(over)) out[k] = merge(base[k], v);
    return out;
  };
  const cur = node as unknown as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(patch).map(([k, v]) => [k, merge(cur[k], v)])
  ) as Partial<StageObject>;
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
    ...children.map((c) => setAndMove(col, c.id, 'parentId', newParentId).ack),
    col.remove(nodeId).ack,
  ]);
  const outcomes = await Promise.all(acks);
  const refused = outcomes.find((o) => o.status === 'rejected');
  if (refused && refused.status === 'rejected')
    reportRejected(actionLabel(RTYPE), refused.reason);
  return !refused;
}

/** Create a node in scene `sceneId` (a scene's id or a mount's: the node goes
 *  under the scene's content root). The backend re-derives `projectId` and
 *  validates the doc. */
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
  const root = sceneContentRoot(sceneId);
  // A mounted scene's nodes are its author's: they carry the author's
  // project, like the scene root they hang off.
  const rootDoc =
    root !== sceneId ? collectionOf<StageObject>(RTYPE).get(root) : undefined;
  return createDoc<StageObject>(RTYPE, {
    id: randomUUID(),
    rootSceneNodeId: root,
    projectId: rootDoc?.projectId ?? useProjectStore.getState().projectId ?? '',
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
    projectId: useProjectStore.getState().projectId ?? '',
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

/** Rename a scene (its root node's `name`). One undo step; an empty or
 *  unchanged name is ignored. */
export function commitSceneRename(sceneId: string, name: string): void {
  const trimmed = name.trim();
  const doc = collectionOf<StageObject>(RTYPE).get(sceneId);
  if (!doc || !trimmed || trimmed === doc.name) return;
  commitNodePath(sceneId, 'name', trimmed);
}

/** Mount a scene another server shares with ours into the open project: a
 *  `kind: 'scene'` document of ours whose `components.remoteRef` names the
 *  shared root. One undo step. Our server subscribes to the share while a
 *  mount of it exists, so the content arrives once the author is reachable.
 *  Returns the mount's id (the scene id the editor works with). */
export function commitSceneMount(share: ShareDoc): string {
  const id = randomUUID();
  const name = share.offer?.name ?? share.root.id.slice(0, 8);
  // Applied to the replica at once; a refusal is reported by createDoc and
  // rolls the mount back.
  createDoc<StageObject>(RTYPE, {
    id,
    rootSceneNodeId: id,
    projectId: useProjectStore.getState().projectId ?? '',
    parentId: null,
    boneAttachment: null,
    name,
    kind: 'scene',
    filePath: null,
    components: {
      remoteRef: {
        ownerPeerId: share.home,
        remoteObjectId: share.root.id,
        name,
      },
    },
    properties: {},
    hidden: false,
  }).catch(() => {});
  return id;
}

/** Delete a scene as ONE undo action: everything in its containment tree,
 *  plus the compose camera views that show one of its cameras (a reference,
 *  not containment).
 *
 *  For a mount that is the mount document only — the shared scene is its
 *  author's; with no mount of it left our server stops subscribing and drops
 *  its copy. Its camera views go too, unless another scene of this project
 *  mounts the same shared scene (inferred, phase 5). Undo recreates the mount
 *  (and the views), and the content comes back from the author. */
export async function commitSceneDelete(sceneId: string): Promise<boolean> {
  const nodesCol = collectionOf(RTYPE);
  const layersCol = collectionOf('compose_layer');
  if (!nodesCol.get(sceneId)) return false;
  const root = sceneContentRoot(sceneId);
  const shown = scenesNow().filter(
    (sc) => sc.id !== sceneId && sc.contentRootId === root
  );
  const views = shown.length > 0 ? [] : cameraViewsOf(root);
  const outcomes = await Promise.all(
    meshBatch(() => [
      ...views
        .filter((l) => layersCol.get(l.id))
        .map((l) => layersCol.remove(l.id)),
      nodesCol.remove(sceneId),
    ]).map((h) => h.ack)
  );
  const refused = outcomes.find((o) => o.status === 'rejected');
  if (refused && refused.status === 'rejected')
    reportRejected(actionLabel(RTYPE), refused.reason);
  return !refused;
}

/** The compose camera views that show one of the cameras under content root
 *  `rootId`. */
function cameraViewsOf(rootId: string) {
  const inScene = new Set(
    sceneNodesNow()
      .filter((n) => n.rootSceneNodeId === rootId)
      .map((n) => n.id)
  );
  return composeLayersNow().filter(
    (l) => l.cameraNodeId && inScene.has(l.cameraNodeId)
  );
}
