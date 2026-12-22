import { Router } from 'express';
import { randomUUID } from 'crypto';
import { getDb } from '../db/index.js';
import {
  serializeSceneNodeSubtree,
  serializeComposeLayerSubtree,
} from '../presets/serialize.js';
import { instantiatePreset } from '../presets/deserialize.js';
import { placeFresh } from '../presets/placement.js';
import {
  BUILTIN_COMPOSITES,
  BUILTIN_PRESETS,
  getBuiltinPreset,
} from '../presets/builtins.js';

const router: ReturnType<typeof Router> = Router();

interface PresetRow {
  id: string;
  project_id: string;
  name: string;
  description: string;
  root_kind: string;
  payload: string;
  thumbnail_path: string | null;
  created_at: string;
  updated_at: string;
}

function mapPresetRow(r: PresetRow) {
  return {
    id: r.id,
    projectId: r.project_id,
    name: r.name,
    description: r.description,
    rootKind: r.root_kind,
    payload: JSON.parse(r.payload),
    thumbnailPath: r.thumbnail_path,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapPresetSummary(r: PresetRow) {
  return {
    id: r.id,
    projectId: r.project_id,
    name: r.name,
    description: r.description,
    rootKind: r.root_kind,
    thumbnailPath: r.thumbnail_path,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/** The roots a preset is made from: `rootIds` (several elements of one kind,
 *  a multi-selection) or the single `rootId`. Null when neither is given. */
function rootsOf(body: unknown): string[] | null {
  const b = (body ?? {}) as { rootId?: unknown; rootIds?: unknown };
  if (Array.isArray(b.rootIds)) {
    const ids = b.rootIds.filter(
      (x): x is string => typeof x === 'string' && !!x
    );
    if (ids.length) return ids;
  }
  return typeof b.rootId === 'string' && b.rootId ? [b.rootId] : null;
}

router.get('/projects/:projectId/presets', (req, res) => {
  const rows = getDb()
    .prepare(
      'SELECT * FROM presets WHERE project_id = ? ORDER BY created_at DESC'
    )
    .all(req.params.projectId) as unknown as PresetRow[];
  res.json({ ok: true, data: rows.map(mapPresetSummary) });
});

router.post('/projects/:projectId/presets', (req, res) => {
  const { name, description, rootKind, embedAssets } = req.body ?? {};
  const rootId = rootsOf(req.body);
  if (!name || !rootKind || !rootId) {
    return res.status(400).json({
      ok: false,
      error: {
        status: 400,
        message: 'name, rootKind, rootId (or rootIds) required',
        code: 'VALIDATION_ERROR',
      },
    });
  }

  let payload: unknown;
  if (rootKind === 'scene_node') {
    payload = serializeSceneNodeSubtree(rootId, {
      embedAssets: embedAssets ?? false,
    });
  } else if (rootKind === 'compose_layer') {
    payload = serializeComposeLayerSubtree(rootId, {
      embedAssets: embedAssets ?? false,
    });
  } else {
    return res.status(400).json({
      ok: false,
      error: {
        status: 400,
        message: 'rootKind must be scene_node or compose_layer',
        code: 'VALIDATION_ERROR',
      },
    });
  }

  const id = randomUUID();
  getDb()
    .prepare(
      'INSERT INTO presets (id, project_id, name, description, root_kind, payload) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(
      id,
      req.params.projectId,
      name,
      description ?? '',
      rootKind,
      JSON.stringify(payload)
    );

  const row = getDb()
    .prepare('SELECT * FROM presets WHERE id = ?')
    .get(id) as unknown as PresetRow;
  res.status(201).json({ ok: true, data: mapPresetRow(row) });
});

// Built-in (shipped, read-only) presets. Registered before /presets/:id so
// the literal "builtin" segment isn't captured as an :id.
router.get('/presets/builtin', (_req, res) => {
  res.json({
    ok: true,
    data: BUILTIN_PRESETS.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      rootKind: p.rootKind,
      builtin: true,
    })),
  });
});

// Built-in composites — listed for the create palette; their payloads come
// from GET /presets/builtin/:id like any built-in.
router.get('/presets/composites', (_req, res) => {
  res.json({
    ok: true,
    data: BUILTIN_COMPOSITES.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      rootKind: p.rootKind,
      composite: p.composite,
      builtin: true,
      ...(p.plugin ? { plugin: p.plugin } : {}),
    })),
  });
});

router.get('/presets/builtin/:id', (req, res) => {
  const p = getBuiltinPreset(req.params.id);
  if (!p)
    return res.status(404).json({
      ok: false,
      error: {
        status: 404,
        message: 'builtin preset not found',
        code: 'NOT_FOUND',
      },
    });
  res.json({
    ok: true,
    data: {
      id: p.id,
      name: p.name,
      description: p.description,
      rootKind: p.rootKind,
      payload: p.payload,
      builtin: true,
    },
  });
});

router.get('/presets/:id', (req, res) => {
  const row = getDb()
    .prepare('SELECT * FROM presets WHERE id = ?')
    .get(req.params.id) as unknown as PresetRow | undefined;
  if (!row)
    return res.status(404).json({
      ok: false,
      error: { status: 404, message: 'preset not found', code: 'NOT_FOUND' },
    });
  res.json({ ok: true, data: mapPresetRow(row) });
});

router.delete('/presets/:id', (req, res) => {
  getDb().prepare('DELETE FROM presets WHERE id = ?').run(req.params.id);
  res.json({ ok: true, data: { id: req.params.id } });
});

router.post('/presets/serialize', (req, res) => {
  const { rootKind, embedAssets } = req.body ?? {};
  const rootId = rootsOf(req.body);
  if (!rootKind || !rootId) {
    return res.status(400).json({
      ok: false,
      error: {
        status: 400,
        message: 'rootKind, rootId (or rootIds) required',
        code: 'VALIDATION_ERROR',
      },
    });
  }

  let payload: unknown;
  if (rootKind === 'scene_node') {
    payload = serializeSceneNodeSubtree(rootId, {
      embedAssets: embedAssets ?? false,
    });
  } else if (rootKind === 'compose_layer') {
    payload = serializeComposeLayerSubtree(rootId, {
      embedAssets: embedAssets ?? false,
    });
  } else {
    return res.status(400).json({
      ok: false,
      error: {
        status: 400,
        message: 'rootKind must be scene_node or compose_layer',
        code: 'VALIDATION_ERROR',
      },
    });
  }

  res.json({ ok: true, data: payload });
});

router.post('/presets/instantiate', async (req, res) => {
  const {
    payload,
    projectId,
    rootSceneNodeId,
    rootComposeSceneId,
    parentId,
    boneAttachment,
    place,
  } = req.body ?? {};
  if (!payload || !projectId) {
    return res.status(400).json({
      ok: false,
      error: {
        status: 400,
        message: 'payload and projectId required',
        code: 'VALIDATION_ERROR',
      },
    });
  }
  if (
    payload.format !== 'vspark.preset.v1' &&
    payload.format !== 'vspark.preset.v2'
  ) {
    return res.status(400).json({
      ok: false,
      error: {
        status: 400,
        message: 'unsupported preset format',
        code: 'VALIDATION_ERROR',
      },
    });
  }

  try {
    // The deserializer writes every entity through the mesh store, whose tap
    // persists it and emits `sync.document` — so there is nothing to broadcast
    // here. This handler used to re-query each table by id and emit the rows
    // itself, from a hardcoded table list that had never grown a `logic` entry:
    // an imported preset's graphs reached SQLite and nothing else.
    // `place`: a new widget from the library — unique variable / trigger
    // names and the project themes' looks, for every caller (the editor's
    // palette and the assistant alike). A paste or duplicate keeps its own.
    const result = await instantiatePreset(
      place === true ? placeFresh(payload, projectId) : payload,
      {
        projectId,
        rootSceneNodeId: rootSceneNodeId ?? undefined,
        rootComposeSceneId: rootComposeSceneId ?? undefined,
        parentId: parentId ?? null,
        boneAttachment:
          typeof boneAttachment === 'string' ? boneAttachment : null,
      }
    );
    res.json({ ok: true, data: result });
  } catch (e) {
    res.status(400).json({
      ok: false,
      error: {
        status: 400,
        message: e instanceof Error ? e.message : String(e),
        code: 'INSTANTIATE_ERROR',
      },
    });
  }
});

/** Duplicate a compose scene in its project: the scene, all its layers and
 *  what they own (logic, track clips, composites), with fresh ids — the
 *  preset round trip the layer copy / paste uses. Body: `{ name? }`. */
router.post('/compose-scenes/:id/duplicate', async (req, res) => {
  const row = getDb()
    .prepare('SELECT project_id, kind, name FROM compose_layers WHERE id = ?')
    .get(req.params.id) as
    | { project_id: string; kind: string; name: string }
    | undefined;
  if (!row || row.kind !== 'compose_scene') {
    return res.status(404).json({
      ok: false,
      error: { status: 404, message: 'compose scene not found' },
    });
  }
  const name =
    typeof req.body?.name === 'string' && req.body.name.trim()
      ? req.body.name.trim()
      : `${row.name} (2)`;
  try {
    const payload = serializeComposeLayerSubtree(req.params.id);
    const result = await instantiatePreset(payload as never, {
      projectId: row.project_id,
      rootName: name,
    });
    res.json({ ok: true, data: result });
  } catch (e) {
    res.status(400).json({
      ok: false,
      error: {
        status: 400,
        message: e instanceof Error ? e.message : String(e),
        code: 'DUPLICATE_ERROR',
      },
    });
  }
});

export default router;
