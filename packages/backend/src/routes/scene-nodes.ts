import { Router } from 'express';
import { randomUUID } from 'crypto';
import { getDb } from '../db/index.js';
import { getMeshCollection, getMeshPeer } from '../mesh/index.js';
import { assertSceneInstanceValid } from '../mesh/docGuards.js';
import { contentRootOf } from '../mesh/mounts.js';
import { partDeleteRefusal, refusalStatus } from '../composites/guard.js';
import { projectIdOf, putRow, rowOf, sceneOrNode } from '../mesh/stored.js';
import { NODE_IS_NO_SCENE } from '../scene/stored.js';

const router: ReturnType<typeof Router> = Router();

/**
 * @openapi
 * /api/scenes/{sceneId}/nodes:
 *   get:
 *     tags: [scene_nodes]
 *     summary: List all nodes within a scene
 *     parameters:
 *       - { in: path, name: sceneId, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Array of scene_node rows }
 */
router.get('/scenes/:sceneId/nodes', (req, res) => {
  // A mount shows the scene it points at; a scene shared with us is cached in
  // the mesh replica (and mesh_cache), not in scene_nodes, so its nodes are
  // read from the replica (same row shape) — committed documents only, as a
  // row would hold them: a live preview is not persisted state.
  const peer = getMeshPeer();
  const rootId = peer
    ? contentRootOf(peer, req.params.sceneId)
    : req.params.sceneId;
  const db = getDb();
  if (
    peer &&
    !db.prepare('SELECT 1 FROM scene_nodes WHERE id = ?').get(rootId)
  ) {
    const store = peer.store();
    const data = getMeshCollection('scene_node')!
      .all()
      .map((d) =>
        store.get<Record<string, unknown>>('scene_node', d.id as string)
      )
      .filter((d) => !!d)
      .map((d) => rowOf('scene_node', d!))
      .filter((d) => d.rootSceneNodeId === rootId)
      .map(nodeRowOf);
    return res.json({ ok: true, data });
  }
  const data = db
    .prepare(
      "SELECT * FROM scene_nodes WHERE root_scene_node_id = ? AND kind != 'scene'"
    )
    .all(rootId);
  res.json({ ok: true, data });
});

/** A scene node in the shape of its `scene_nodes` row. */
function nodeRowOf(d: Record<string, unknown>): Record<string, unknown> {
  return {
    id: d.id,
    project_id: d.projectId ?? null,
    root_scene_node_id: d.rootSceneNodeId ?? null,
    parent_id: d.parentId ?? null,
    bone_attachment: d.boneAttachment ?? null,
    name: d.name,
    kind: d.kind,
    file_path: d.filePath ?? null,
    components: JSON.stringify(d.components ?? {}),
    properties: JSON.stringify(d.properties ?? {}),
    hidden: d.hidden ? 1 : 0,
  };
}

/**
 * @openapi
 * /api/scenes/{sceneId}/nodes:
 *   post:
 *     tags: [scene_nodes]
 *     summary: Create a new node within a scene
 *     parameters:
 *       - { in: path, name: sceneId, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/CreateSceneNode' }
 *     responses:
 *       201: { description: Node created; broadcast as node_added over WebSocket }
 *       400: { description: Missing name or kind, or a scene as kind, content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } } }
 */
router.post('/scenes/:sceneId/nodes', async (req, res) => {
  const {
    name,
    parentId,
    boneAttachment,
    kind,
    filePath,
    components,
    properties,
  } = req.body;
  if (!name || !kind)
    return res.status(400).json({
      ok: false,
      error: {
        status: 400,
        message: 'name and kind are required',
        code: 'VALIDATION_ERROR',
      },
    });
  if (kind === 'scene')
    return res.status(400).json({
      ok: false,
      error: {
        status: 400,
        message: 'a scene is created in a project, not in a scene',
        code: 'VALIDATION_ERROR',
      },
    });
  const id = randomUUID();
  // A mount resolves to the scene it points at; that scene's root (ours, or
  // cached from the server that shared it) has to be here. The write goes
  // through the mesh, which sends a node of a shared scene to its author to
  // decide.
  const peer = getMeshPeer();
  const rootSceneNodeId = peer
    ? contentRootOf(peer, req.params.sceneId)
    : req.params.sceneId;
  if (!getMeshCollection('scene')?.get(rootSceneNodeId))
    return res.status(404).json({
      ok: false,
      error: { status: 404, message: 'scene not found', code: 'NOT_FOUND' },
    });

  // scene_instance validation is shared with the mesh `validate` hook, so a
  // client-authored create is refused on exactly the same grounds. (The author
  // of a shared scene checks it: its project is not here.)
  const projectId = projectIdOf(rootSceneNodeId);
  if (kind === 'scene_instance' && projectId) {
    try {
      assertSceneInstanceValid(
        rootSceneNodeId,
        projectId,
        properties,
        getMeshPeer()!.store()
      );
    } catch (e) {
      return res.status(400).json({
        ok: false,
        error: {
          status: 400,
          message: e instanceof Error ? e.message : 'invalid scene_instance',
          code: 'VALIDATION_ERROR',
        },
      });
    }
  }

  // Write through the mesh store (§10): the onCommitted tap persists +
  // emits the canonical sync.document upsert; the write fans out to mesh
  // subscribers (collab peers, tabs) with one stamp.
  const col = getMeshCollection('scene_node');
  if (!col)
    return res
      .status(500)
      .json({ ok: false, error: { message: 'store not ready' } });
  const node = {
    id,
    rootSceneNodeId,
    name,
    kind,
    parentId: parentId ?? null,
    boneAttachment: boneAttachment ?? null,
    filePath: filePath ?? null,
    components: components ?? {},
    properties: properties ?? {},
  };
  const outcome = await putRow(col, {
    ...node,
    hidden: false,
  }).ack;
  if (outcome.status === 'rejected')
    return res
      .status(500)
      .json({ ok: false, error: { message: outcome.reason } });
  res.status(201).json({ ok: true, data: node });
});

/**
 * @openapi
 * /api/scene-nodes/{id}:
 *   put:
 *     tags: [scene_nodes]
 *     summary: Patch a scene node; only fields present in the body are updated
 *     description: |
 *       `parentId`, `boneAttachment`, and `hidden` support explicit null/false values
 *       and are only touched when the key is present in the request body.
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/UpdateSceneNode' }
 *     responses:
 *       200: { description: Updated; the change reaches clients through the mesh store }
 *       400: { description: The kind would turn a node into a scene or back, content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } } }
 */
router.put('/scene-nodes/:id', async (req, res) => {
  const { name, kind, filePath, components } = req.body;
  const { rtype } = sceneOrNode(req.params.id);
  const col = getMeshCollection(rtype);
  const cur = col?.get(req.params.id) as Record<string, unknown> | undefined;
  if (!col || !cur)
    return res
      .status(404)
      .json({ ok: false, error: { message: 'scene node not found' } });

  if (kind != null && (kind === 'scene') !== (rtype === 'scene'))
    return res.status(400).json({
      ok: false,
      error: {
        status: 400,
        message:
          rtype === 'scene' ? 'a scene cannot become a node' : NODE_IS_NO_SCENE,
        code: 'VALIDATION_ERROR',
      },
    });

  // Field-presence semantics preserved from the SQL version: name/kind/
  // filePath/components only when non-null; parentId/boneAttachment/hidden
  // when the key is present (explicit null/false allowed); properties
  // shallow-merge onto the current bag.
  const next = rowOf(rtype, cur);
  if (name != null) next.name = name;
  if (kind != null) next.kind = kind;
  if (filePath != null) next.filePath = filePath;
  if (components != null) next.components = components;
  if ('parentId' in req.body) next.parentId = req.body.parentId ?? null;
  if ('boneAttachment' in req.body)
    next.boneAttachment = req.body.boneAttachment ?? null;
  if ('hidden' in req.body) next.hidden = Boolean(req.body.hidden);
  let mergedProperties: Record<string, unknown> | undefined;
  if (req.body.properties != null && typeof req.body.properties === 'object') {
    mergedProperties = {
      ...((cur.properties as Record<string, unknown>) ?? {}),
      ...(req.body.properties as Record<string, unknown>),
    };
    next.properties = mergedProperties;
  }

  const outcome = await putRow(col, next).ack;
  if (outcome.status === 'rejected')
    return res
      .status(refusalStatus(outcome.reason))
      .json({ ok: false, error: { message: outcome.reason } });

  // The `col.set` above is the whole notification: it fanned the canonical doc
  // to every subscribed tab, and meshStoreFeeder applies it. The
  // `node_updated` broadcast that used to follow was a second, WORSE copy of
  // the same edit — a plain `updateNode(id, patch)` with no knowledge of a
  // running gesture, so it would snap a node the feeder was mid-tween on.
  res.json({ ok: true, data: { id: req.params.id } });
});

/**
 * @openapi
 * /api/scene-nodes/{id}:
 *   delete:
 *     tags: [scene_nodes]
 *     summary: Delete a scene node (cascades to its components and effects)
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Deleted; broadcast as node_removed over WebSocket }
 *       403: { description: The deciding home refused the delete (e.g. the root of a scene shared with this server) }
 *       409: { description: The entity is a part of a composite (COMPOSITE_PART) — delete the composite or dissolve it first }
 */
router.delete('/scene-nodes/:id', async (req, res) => {
  // The node, its child nodes and everything hanging off them (behaviors,
  // effects, clips, graphs) go through the mesh as one tree removal, so each
  // document gets its own tombstone and no replica keeps a dependent alive.
  // Runtime overrides are cleared by the persistence tap.
  const peer = getMeshPeer();
  if (!peer)
    return res
      .status(500)
      .json({ ok: false, error: { message: 'store not ready' } });
  // A composite's part goes only with the composite (or after dissolving it).
  const nodes = getMeshCollection(sceneOrNode(req.params.id).rtype);
  const refused = partDeleteRefusal('scene_node', req.params.id, (id) =>
    nodes?.get(id)
  );
  if (refused)
    return res.status(409).json({
      ok: false,
      error: { status: 409, message: refused, code: 'COMPOSITE_PART' },
    });
  const outcome = nodes?.get(req.params.id)
    ? await nodes.remove(req.params.id).ack
    : undefined; // already gone
  // Refused (e.g. the root of a scene another server shares with us: its
  // grant never covers deleting it; a mount of it is what goes instead).
  if (outcome?.status === 'rejected') {
    const { reason } = outcome;
    const status = refusalStatus(reason);
    return res.status(status === 409 ? 409 : 403).json({
      ok: false,
      error: { status: status === 409 ? 409 : 403, message: reason },
    });
  }
  res.json({ ok: true, data: {} });
});

// --- Animation Clips ---

/**
 * @openapi
 * /api/scene-nodes/{nodeId}/clips:
 *   get:
 *     tags: [scene_nodes]
 *     summary: List animation clips imported from this node's source file
 *     parameters:
 *       - { in: path, name: nodeId, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Array of animation_clip rows }
 */
router.get('/scene-nodes/:nodeId/clips', (req, res) => {
  const data = getDb()
    .prepare('SELECT * FROM animation_clips WHERE source_node_id = ?')
    .all(req.params.nodeId);
  res.json({ ok: true, data });
});

/**
 * @openapi
 * /api/scene-nodes/{nodeId}/clips:
 *   post:
 *     tags: [scene_nodes]
 *     summary: Register (or refresh) an animation clip imported from an FBX/BVH file
 *     description: Upsert by (sourceNodeId, sourceFilePath, clipIndex) — re-probing updates the duration in place.
 *     parameters:
 *       - { in: path, name: nodeId, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/CreateAnimationClip' }
 *     responses:
 *       200: { description: Existing clip updated }
 *       201: { description: New clip registered }
 */
router.post('/scene-nodes/:nodeId/clips', async (req, res) => {
  const {
    name,
    sourceFilePath,
    clipIndex,
    label,
    startTime,
    endTime,
    duration,
    fps,
  } = req.body;
  const nodeId = req.params.nodeId;
  const db = getDb();
  const col = getMeshCollection('animation_clip');
  if (!col)
    return res
      .status(500)
      .json({ ok: false, error: { message: 'store not ready' } });
  // Upsert by (source_node_id, source_file_path, clip_index): refresh duration
  // on re-probe. Written through the mesh store (§10) so imported animations
  // sync to collab peers like every other document rtype.
  const existing = db
    .prepare(
      'SELECT id FROM animation_clips WHERE source_node_id = ? AND source_file_path = ? AND clip_index = ?'
    )
    .get(nodeId, sourceFilePath, clipIndex ?? 0) as { id: string } | undefined;
  const id = existing?.id ?? randomUUID();
  const outcome = await putRow(col, {
    id,
    name,
    sourceNodeId: nodeId,
    sourceFilePath,
    clipIndex: clipIndex ?? 0,
    label: label ?? name,
    startTime: startTime ?? 0,
    endTime: endTime ?? duration,
    duration,
    fps: fps ?? 30,
  }).ack;
  if (outcome.status === 'rejected')
    return res
      .status(500)
      .json({ ok: false, error: { message: outcome.reason } });
  if (existing)
    return res.json({ ok: true, data: { id, name, updated: true } });
  res.status(201).json({ ok: true, data: { id, name } });
});

export default router;
