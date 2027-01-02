/**
 * Scene nodes and scenes, read from the replica.
 *
 * Two types: a `scene` in a project, and the `scene_node`s in it. The tab holds
 * the open project's (./projectScope).
 *
 * A scene another server shares with ours is used through a mount: a
 * `scene` of our project whose `components.remoteRef` names
 * the shared scene's root (its author's id). The scene list shows the mount
 * (its id is the scene id the editor works with); the shared scene's nodes are
 * cached unchanged and hang off the remote root. `SceneItem.contentRootId` is
 * that root, and `sceneContentRoot(sceneId)` resolves a scene id — a mount's or
 * the root's own — to it: ask for the nodes in it (`inScene`, ./tree), never
 * for those in the scene id. One shared scene may be mounted several times. Two views are laid
 * over the documents:
 *
 *   - `liveNodes`: a node's transform while a local gesture or a received
 *     preview's tween runs (previewSmoother). It changes every animation
 *     frame of a drag, so it is merged per node — `useSceneNode(id)` and the
 *     Viewport's node renderers — never into the `useSceneNodes()` list: that
 *     list has ~20 readers, and merging there re-rendered all of them (the
 *     whole editor) every frame of another tab's drag;
 *   - `projectedNodes`: a peer's placed object, projected under its container
 *     node (sync/sharedProjection.ts, Phase 6 — goes with W7).
 */
import { useMemo } from 'react';
import { useMeshAll, useMeshSelector } from '@fennsorenn/mesh-react';
import { useCollection } from './useCollection';
import type { AppliedChange } from '@fennsorenn/mesh';
import { collectionOf } from './docs';
import { getMeshHandles } from './peer';
import { useProjectStore } from '../store/projectStore';
import { useLiveViewStore } from '../store/liveViewStore';
import { useProjectedNodesStore } from '../store/projectedNodesStore';
import { type SceneItem, type StageObject } from '../store/editorTypes';
import { remoteRefOf } from '@vspark/shared/models';
import { shareIdFor } from '@fennsorenn/mesh';
import { isUnder, rootsIn } from './tree';

const RTYPE = 'scene_node';
const SCENE = 'scene';

/** A scene as the mesh holds it. */
type SceneDoc = Pick<StageObject, 'id' | 'name' | 'components' | 'properties'>;

function withLive(
  n: StageObject,
  live: Record<string, number> | undefined
): StageObject {
  if (!live) return n;
  const transform = (n.components as Record<string, unknown> | undefined)
    ?.transform as Record<string, unknown> | undefined;
  return {
    ...n,
    components: {
      ...n.components,
      transform: { type: 'transform', ...transform, ...live },
    },
  };
}

/** The remote scene root a scene document mounts, if it is a mount. */
const mountedRoot = (d: SceneDoc): string | undefined =>
  remoteRefOf(d as unknown as Record<string, unknown>)?.remoteObjectId;

/** The scene root whose nodes scene `d` shows: the remote root for a mount,
 *  else its own id. */
const contentRootOf = (d: SceneDoc): string => mountedRoot(d) ?? d.id;

/** The open project's scene documents (its own scenes and its mounts). */
const projectScenes = (
  docs: readonly SceneDoc[],
  projectId: string
): SceneDoc[] => docs.filter((d) => isUnder(d, 'project', projectId));

function projectNodes(
  docs: StageObject[],
  scenes: readonly SceneDoc[],
  projectId: string | null,
  live: Record<string, Record<string, number>>,
  projected: StageObject[]
): StageObject[] {
  const out: StageObject[] = [];
  if (projectId) {
    // A mounted scene's nodes belong to this project through the mount.
    const shown = new Set(projectScenes(scenes, projectId).map(contentRootOf));
    const rootOf = rootsIn(docs);
    for (const d of docs)
      if (shown.has(rootOf(d))) out.push(withLive(d, live[d.id]));
  }
  for (const p of projected) out.push(withLive(p, live[p.id]));
  return out;
}

function sceneItemOf(
  d: SceneDoc,
  byId: (id: string) => SceneDoc | undefined
): SceneItem {
  const root = mountedRoot(d);
  if (!root)
    return {
      id: d.id,
      name: d.name,
      runtimeSettings: (d.properties ?? {}) as SceneItem['runtimeSettings'],
      contentRootId: d.id,
    };
  const ref = remoteRefOf(d as unknown as Record<string, unknown>)!;
  // The scene's settings are the shared scene's (its author edits them);
  // until its content is here, the mount's own (inferred, phase 5).
  const cached = byId(root);
  return {
    id: d.id,
    name: d.name,
    runtimeSettings: (cached?.properties ??
      d.properties ??
      {}) as SceneItem['runtimeSettings'],
    contentRootId: root,
    mount: {
      home: ref.ownerPeerId,
      shareId: shareIdFor(ref.ownerPeerId, root),
    },
  };
}

function scenesOf(docs: SceneDoc[], projectId: string | null): SceneItem[] {
  if (!projectId) return [];
  const col = collectionOf<SceneDoc>(SCENE);
  return projectScenes(docs, projectId).map((d) =>
    sceneItemOf(d, (id) => col.get(id))
  );
}

const NO_LIVE: Record<string, Record<string, number>> = {};

/** A transform preview: shown through `liveNodes` per node, so the lists skip
 *  it — at a drag's rate (one op per field every 33ms) recomputing them
 *  re-rendered the whole editor many times a second. */
const transformPreview = (c: AppliedChange<StageObject>) =>
  c.op === 'layer' && !!c.path?.startsWith('components.transform.');
const LIST_OPTS = { skip: transformPreview };

/** The open project's nodes (every scene's, not the scene roots), plus the
 *  nodes projected from placed objects. Without the `liveNodes` overlay (see
 *  the header): read one node's live transform with `useSceneNode(id)`. */
export function useSceneNodes(): StageObject[] {
  const docs = useMeshSelector(
    useCollection<StageObject>(RTYPE),
    '**',
    (c) => c.all(),
    LIST_OPTS
  );
  const scenes = useMeshAll(useCollection<SceneDoc>(SCENE));
  const projectId = useProjectStore((s) => s.projectId);
  const projected = useProjectedNodesStore((s) => s.projectedNodes);
  return useMemo(
    () => projectNodes(docs, scenes, projectId, NO_LIVE, projected),
    [docs, scenes, projectId, projected]
  );
}

/** The nodes of the open project's own scenes: none of a scene it mounts or of
 *  an object a peer shares. */
export function useOwnSceneNodes(): StageObject[] {
  const nodes = useSceneNodes();
  const scenes = useScenes();
  return useMemo(() => {
    const own = new Set(scenes.filter((s) => !s.mount).map((s) => s.id));
    const rootOf = rootsIn(nodes);
    return nodes.filter((n) => !n.remote && own.has(rootOf(n)));
  }, [nodes, scenes]);
}

/** The open project's scenes. */
export function useScenes(): SceneItem[] {
  const docs = useMeshAll(useCollection<SceneDoc>(SCENE));
  const projectId = useProjectStore((s) => s.projectId);
  return useMemo(() => scenesOf(docs, projectId), [docs, projectId]);
}

/** One node, live and projected views included. */
export function useSceneNode(id: string | null | undefined) {
  const nodes = useSceneNodes();
  const live = useLiveViewStore((s) => (id ? s.liveNodes[id] : undefined));
  return useMemo(() => {
    const n = id ? nodes.find((x) => x.id === id) : undefined;
    return n && withLive(n, live);
  }, [nodes, id, live]);
}

/** A node's transform with its live overlay (a running gesture or tween), for
 *  renderers that already hold the node from the list. */
export function useLiveTransform(
  node: StageObject
): Record<string, unknown> | undefined {
  const live = useLiveViewStore((s) => s.liveNodes[node.id]);
  const t = (node.components as Record<string, unknown> | undefined)
    ?.transform as Record<string, unknown> | undefined;
  return useMemo(() => (live ? { ...t, ...live } : t), [t, live]);
}

/** Imperative reads (event handlers, frame loops). */
export function sceneNodesNow(): StageObject[] {
  const s = useProjectStore.getState();
  const sLive = useLiveViewStore.getState();
  const sProjected = useProjectedNodesStore.getState();
  return projectNodes(
    collectionOf<StageObject>(RTYPE).all(),
    collectionOf<SceneDoc>(SCENE).all(),
    s.projectId,
    sLive.liveNodes,
    sProjected.projectedNodes
  );
}

export function scenesNow(): SceneItem[] {
  return scenesOf(
    collectionOf<SceneDoc>(SCENE).all(),
    useProjectStore.getState().projectId
  );
}

export function sceneNodeNow(id: string): StageObject | undefined {
  return sceneNodesNow().find((n) => n.id === id);
}

// --- a scene's content root ----------------------------------------------------

/** The scene root whose nodes scene `sceneId` shows: for a mount the shared
 *  scene's root, otherwise `sceneId` itself — so an id that already is a
 *  content root (a remote root, or a plain scene) resolves to itself. */
export function sceneContentRoot(sceneId: string): string;
export function sceneContentRoot(
  sceneId: string | null | undefined
): string | null;
export function sceneContentRoot(
  sceneId: string | null | undefined
): string | null {
  if (!sceneId) return null;
  // Pure helpers call this too; without a peer nothing is mounted.
  const d = getMeshHandles()
    ? collectionOf<SceneDoc>(SCENE).get(sceneId)
    : undefined;
  return d ? contentRootOf(d) : sceneId;
}

/** {@link sceneContentRoot}, re-rendering when the scene document changes. */
export function useSceneContentRoot(
  sceneId: string | null | undefined
): string | null {
  return useMeshSelector(
    useCollection<SceneDoc>(SCENE),
    sceneId ?? '',
    (c) => {
      if (!sceneId) return null;
      const d = c.get(sceneId);
      return d ? contentRootOf(d) : sceneId;
    },
    { deps: [sceneId] }
  );
}

/** The open project's scenes that show content root `rootId` (reverse of
 *  {@link sceneContentRoot}): a plain scene's own id, or every mount of a
 *  shared scene. */
export function scenesForContentRoot(rootId: string): string[] {
  return sceneIdsForContentRoot(scenesNow(), rootId);
}

/** {@link scenesForContentRoot} over a scene list a component already holds. */
export function sceneIdsForContentRoot(
  scenes: readonly SceneItem[],
  rootId: string
): string[] {
  return scenes.filter((s) => s.contentRootId === rootId).map((s) => s.id);
}
