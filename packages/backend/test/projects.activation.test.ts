/**
 * Active and inactive projects: the `project` document, the REST switch
 * written through it, and the runtimes that follow it (behavior managers,
 * Logic graphs, autoplay clips, plugin loaded / unloaded, reconcilers).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';
import { mirrorRow, putDoc } from './helpers/mesh.js';

let app: Express;
let db: typeof import('../src/db/index.js');
let mesh: typeof import('../src/mesh/index.js');
let activation: typeof import('../src/projects/activation.js');
let refresh: typeof import('../src/behaviors/refresh.js');
let events: typeof import('../src/plugins/projectEvents.js');
let logic: typeof import('../src/logic/manager.js');

const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(async () => {
  ({ app } = await makeTestApp({ mesh: true }));
  db = await import('../src/db/index.js');
  mesh = await import('../src/mesh/index.js');
  activation = await import('../src/projects/activation.js');
  refresh = await import('../src/behaviors/refresh.js');
  events = await import('../src/plugins/projectEvents.js');
  logic = await import('../src/logic/manager.js');
  activation.resetProjectActivation();
});

afterEach(() => {
  logic.logicManager.close();
  activation.resetProjectActivation();
});

async function newProject(name: string, body: Record<string, unknown> = {}) {
  const res = await request(app)
    .post('/api/projects')
    .send({ name, ...body });
  expect(res.status).toBe(201);
  return res.body.data.id as string;
}

/** A scene and one node in it; returns the node id. */
function nodeIn(projectId: string): string {
  const d = db.getDb();
  const root = `${projectId}-root`;
  const node = `${projectId}-node`;
  d.prepare(
    "INSERT INTO scene_nodes (id, root_scene_node_id, parent_id, name, kind, project_id) VALUES (?, ?, NULL, 'S', 'scene', ?)"
  ).run(root, root, projectId);
  d.prepare(
    "INSERT INTO scene_nodes (id, root_scene_node_id, parent_id, name, kind, project_id) VALUES (?, ?, ?, 'N', 'group', ?)"
  ).run(node, root, root, projectId);
  return node;
}

const setActive = (id: string, active: boolean) =>
  request(app).put(`/api/projects/${id}`).send({ active });

describe('project documents', () => {
  it('a new project is an active project document', async () => {
    const id = await newProject('Main');
    expect(mesh.getMeshCollection('project')?.get(id)).toMatchObject({
      id,
      name: 'Main',
      active: true,
    });
    expect(activation.isProjectActive(id)).toBe(true);
    const list = await request(app).get('/api/projects');
    expect(list.body.data[0]).toMatchObject({ id, active: 1 });
  });

  it('can be created switched off', async () => {
    const id = await newProject('Off', { active: false });
    expect(activation.isProjectActive(id)).toBe(false);
  });

  it('the REST switch goes through the document', async () => {
    const id = await newProject('Main');
    expect((await setActive(id, false)).status).toBe(200);
    expect(mesh.getMeshCollection('project')?.get(id)?.active).toBe(false);
    expect(activation.isProjectActive(id)).toBe(false);
    expect(activation.activeProjectIds()).not.toContain(id);
  });

  it('refuses a project without a name', async () => {
    const id = await newProject('Main');
    const col = mesh.getMeshCollection('project')!;
    const out = await putDoc(col, { id, name: '  ', active: true }).ack;
    expect(out.status).toBe('rejected');
  });

  it('a peer-owned project is not a document', () => {
    db.getDb()
      .prepare(
        "INSERT INTO projects (id, name, owner_peer_id) VALUES ('peerp', 'Theirs', 'peer-x')"
      )
      .run();
    mesh.mirrorIntoMesh('project', 'peerp');
    expect(mesh.getMeshCollection('project')?.get('peerp')).toBeUndefined();
  });

  it('deleting removes the project and its rows', async () => {
    const id = await newProject('Gone');
    nodeIn(id);
    expect((await request(app).delete(`/api/projects/${id}`)).status).toBe(200);
    await flush();
    expect(mesh.getMeshCollection('project')?.get(id)).toBeUndefined();
    expect(
      db
        .getDb()
        .prepare('SELECT 1 FROM scene_nodes WHERE project_id = ?')
        .get(id)
    ).toBeUndefined();
  });
});

describe('runtimes follow the switch', () => {
  it('reconcilers and plugins hear of it', async () => {
    const id = await newProject('Main');
    const seen: Array<[string, boolean]> = [];
    activation.onProjectActivation((p, a) => void seen.push([p, a]));
    const loaded: string[] = [];
    const unloaded: string[] = [];
    events.projectEvents.on('loaded', (p) => loaded.push(p));
    events.projectEvents.on('unloaded', (p) => unloaded.push(p));
    await setActive(id, false);
    await flush();
    await setActive(id, true);
    await flush();
    expect(seen).toEqual([
      [id, false],
      [id, true],
    ]);
    expect(unloaded).toEqual([id]);
    expect(loaded).toEqual([id]);
    events.projectEvents.removeAllListeners();
  });

  it('a new active project is announced to plugins as loaded', async () => {
    const loaded: string[] = [];
    events.projectEvents.on('loaded', (p) => loaded.push(p));
    const id = await newProject('New');
    await flush();
    expect(loaded).toEqual([id]);
    events.projectEvents.removeAllListeners();
  });

  it('behavior managers only get the behaviors of active projects', async () => {
    const on = await newProject('On');
    const off = await newProject('Off');
    const nOn = nodeIn(on);
    const nOff = nodeIn(off);
    const d = db.getDb();
    for (const [id, node] of [
      ['b-on', nOn],
      ['b-off', nOff],
    ])
      d.prepare(
        "INSERT INTO behaviors (id, node_id, kind, enabled, config) VALUES (?, ?, 'breathing', 1, '{}')"
      ).run(id, node);
    const sync = vi.fn();
    refresh.setBreathingManager({ syncBehaviors: sync } as never);
    await setActive(off, false);
    await flush();
    const last = sync.mock.calls.at(-1)![0] as { id: string }[];
    expect(last.map((b) => b.id)).toEqual(['b-on']);
    await setActive(off, true);
    await flush();
    expect(
      (sync.mock.calls.at(-1)![0] as { id: string }[]).map((b) => b.id).sort()
    ).toEqual(['b-off', 'b-on']);
  });

  it('a project graph runs only while its project is active', async () => {
    const id = await newProject('Main');
    db.getDb()
      .prepare(
        `INSERT INTO logic (id, owner_kind, owner_id, name, enabled, descriptor)
         VALUES ('g1', 'project', ?, 'g', 1, '{"nodes":[],"edges":[]}')`
      )
      .run(id);
    activation.onProjectActivation((p) =>
      logic.logicManager.reconcileProject(p)
    );
    const running = () =>
      logic.logicManager.getRunningDescriptors().map((r) => r.id);
    logic.logicManager.reconcile('g1');
    expect(running()).toContain('g1');
    await setActive(id, false);
    await flush();
    expect(running()).not.toContain('g1');
    // Started again only by the switch, not by an edit while off.
    logic.logicManager.reconcile('g1');
    expect(running()).not.toContain('g1');
    await setActive(id, true);
    await flush();
    expect(running()).toContain('g1');
  });

  it('switching off stops the project’s playing clips; on starts autoplay', async () => {
    const id = await newProject('Main');
    const node = nodeIn(id);
    db.getDb()
      .prepare(
        "INSERT INTO track_clips (id, owner_node_id, name, duration, loop, autoplay) VALUES ('c1', ?, 'c', 2, 1, 1)"
      )
      .run(node);
    await mirrorRow('scene_node', `${id}-root`, node);
    await mirrorRow('track_clip', 'c1');
    const { reconcileProjectClips } =
      await import('../src/track_clips/lifecycle.js');
    const { playbackOf } = await import('../src/track_clips/playbackDoc.js');
    const state = () => playbackOf('c1')?.state;
    reconcileProjectClips(id, true);
    expect(state()).toBe('playing');
    reconcileProjectClips(id, false);
    expect(state()).not.toBe('playing');
  });
});
