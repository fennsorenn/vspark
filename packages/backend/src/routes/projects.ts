import { Router } from 'express';
import { getMeshCollection } from '../mesh/index.js';
import { randomUUID } from 'crypto';
import { getDb } from '../db/index.js';

const router: ReturnType<typeof Router> = Router();

/**
 * @openapi
 * /api/projects:
 *   get:
 *     tags: [projects]
 *     summary: List all projects, most recently updated first
 *     responses:
 *       200:
 *         description: Array of project rows
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 ok:   { type: boolean, enum: [true] }
 *                 data: { type: array, items: { type: object } }
 */
router.get('/projects', (_req, res) => {
  const data = getDb()
    // Peer-owned rows are projects we HOLD, not projects we have: they exist so
    // a mounted collab scene can be stored exactly as its author wrote it
    // (migration 039). Nobody authors into one, so they are not listed.
    .prepare(
      'SELECT * FROM projects WHERE owner_peer_id IS NULL ORDER BY updated_at DESC'
    )
    .all();
  res.json({ ok: true, data });
});

/**
 * @openapi
 * /api/projects:
 *   post:
 *     tags: [projects]
 *     summary: Create a new project
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/CreateProject' }
 *     responses:
 *       201: { description: Project created }
 *       400: { description: Missing name, content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } } }
 */
router.post('/projects', async (req, res) => {
  const { name, description, active } = req.body;
  if (!name)
    return res.status(400).json({
      ok: false,
      error: {
        status: 400,
        message: 'name is required',
        code: 'VALIDATION_ERROR',
      },
    });
  const col = getMeshCollection('project');
  if (!col)
    return res
      .status(500)
      .json({ ok: false, error: { message: 'store not ready' } });
  // Through the store, like a tab's create (plugins hear of it in the tap).
  const id = randomUUID();
  const outcome = await col.set(id, '', {
    id,
    name,
    description: description ?? '',
    active: active !== false,
  }).ack;
  if (outcome.status === 'rejected')
    return res
      .status(400)
      .json({ ok: false, error: { message: outcome.reason } });
  res.status(201).json({ ok: true, data: { id, name, description } });
});

/**
 * @openapi
 * /api/projects/{id}:
 *   put:
 *     tags: [projects]
 *     summary: Update a project's name or description
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/UpdateProject' }
 *     responses:
 *       200: { description: Updated }
 *       404: { description: Project not found, content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } } }
 */
router.put('/projects/:id', async (req, res) => {
  const { name, description, active } = req.body;
  const col = getMeshCollection('project');
  const cur = col?.get(req.params.id) as Record<string, unknown> | undefined;
  if (!col || !cur) {
    return res.status(404).json({
      ok: false,
      error: { status: 404, message: 'not found', code: 'NOT_FOUND' },
    });
  }
  // `active` switches the project on or off (projects/activation.ts runs
  // from the store's tap).
  const outcome = await col.set(req.params.id, '', {
    ...cur,
    ...(name != null ? { name } : {}),
    ...(description !== undefined ? { description: description ?? '' } : {}),
    ...(typeof active === 'boolean' ? { active } : {}),
  }).ack;
  if (outcome.status === 'rejected')
    return res
      .status(400)
      .json({ ok: false, error: { message: outcome.reason } });
  res.json({ ok: true, data: { id: req.params.id } });
});

/**
 * @openapi
 * /api/projects/{id}:
 *   delete:
 *     tags: [projects]
 *     summary: Delete a project (and cascade-delete its scenes, nodes, components)
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Deleted, content: { application/json: { schema: { $ref: '#/components/schemas/EmptyOk' } } } }
 */
router.delete('/projects/:id', async (req, res) => {
  const col = getMeshCollection('project');
  if (col?.get(req.params.id)) await col.remove(req.params.id).ack;
  else getDb().prepare('DELETE FROM projects WHERE id = ?').run(req.params.id);
  res.json({ ok: true, data: {} });
});

export default router;
