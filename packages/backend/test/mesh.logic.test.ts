import { parentOf } from '@fennsorenn/mesh';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';
import { getMeshCollection, getMeshPeer } from '../src/mesh/index.js';
import { getDb } from '../src/db/index.js';
import { logicManager } from '../src/logic/manager.js';
import { NormalizedPose, Quaternion } from '@vspark/shared/signal';
import { poseInterceptorRegistry } from '../src/signal/pose_interceptor_registry.js';
import { SignalNode } from '@vspark/shared/signal';
import { Node } from '@vspark/shared/node';
import {
  registerNodeKinds,
  unregisterNodeKinds,
} from '../src/signal/registry.js';
import { putDoc } from './helpers/mesh.js';

// One plugin kind, registered with or without an owner list, to change a
// kind's `owners` under a graph that already holds it.
@SignalNode({ label: 'Owner probe', tags: ['demo'], color: '#333333' })
class OpenProbe extends Node {
  static readonly kind = 'owner_probe';
}
@SignalNode({
  label: 'Owner probe',
  tags: ['demo'],
  color: '#333333',
  owners: ['behavior'],
})
class BehaviorOnlyProbe extends Node {
  static readonly kind = 'owner_probe';
}

/**
 * `logic` as a synced document.
 *
 * It had no sync of any kind: the panels re-polled every 3 seconds and the graph
 * canvas PUT the whole descriptor on a debounce, so two people editing the same
 * graph simply overwrote each other with no way to notice.
 *
 * As with behaviors, the reachability checks matter more than the behaviour
 * ones — a collection that is written but unwired fails silently. And as with
 * behaviors, committing carries a side effect: the descriptor IS the program,
 * so a write has to reconcile the running instance.
 */
describe('logic collection', () => {
  let app: Express;
  let projectId: string;
  let nodeId: string;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    projectId = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data.id as string;
    const sceneId = (
      await request(app)
        .post(`/api/projects/${projectId}/scenes`)
        .send({ name: 'S', populate: false })
    ).body.data.id as string;
    nodeId = (
      await request(app)
        .post(`/api/scenes/${sceneId}/nodes`)
        .send({ name: 'N', kind: 'group' })
    ).body.data.id as string;
  });

  it('is bound and reachable after init', () => {
    expect(getMeshCollection('logic')).toBeDefined();
  });

  it('persists a committed write through its descriptor', async () => {
    await putDoc(getMeshCollection('logic')!, {
      id: 'g1',
      ownerKind: 'project',
      ownerId: projectId,
      name: 'Graph',
      enabled: true,
      descriptor: { nodes: [], edges: [] },
    }).ack;

    const row = getDb()
      .prepare('SELECT * FROM logic WHERE id = ?')
      .get('g1') as Record<string, unknown> | undefined;
    expect(row?.name).toBe('Graph');
    expect(row?.owner_kind).toBe('project');
  });

  it('parents a node-owned graph under its node', async () => {
    await putDoc(getMeshCollection('logic')!, {
      id: 'g1',
      ownerKind: 'scene_node',
      ownerId: nodeId,
      name: 'NodeGraph',
      enabled: true,
      descriptor: { nodes: [], edges: [] },
    }).ack;
    // So a scene-subtree grant reaches it, like behaviors and effects.
    expect(
      getMeshCollection('logic')!
        .subtree(nodeId)
        .map((d) => (d as { id: string }).id)
    ).toContain('g1');
  });

  it('hangs a project-owned graph off its project', async () => {
    await putDoc(getMeshCollection('logic')!, {
      id: 'g1',
      ownerKind: 'project',
      ownerId: projectId,
      name: 'ProjGraph',
      enabled: true,
      descriptor: { nodes: [], edges: [] },
    }).ack;
    expect(getMeshCollection('logic')!.get('g1')).toBeDefined();
    expect(getMeshPeer()!.tree.parentOf('g1')?.id).toBe(projectId);
    expect(
      getMeshCollection('logic')!
        .subtree(nodeId)
        .map((d) => (d as { id: string }).id)
    ).not.toContain('g1');
  });

  it('reconciles the running graph on a committed write', async () => {
    // The descriptor is the program: persisting it without restarting the
    // instance would leave the old program running.
    const spy = vi.spyOn(logicManager, 'reconcile');
    await putDoc(getMeshCollection('logic')!, {
      id: 'g1',
      ownerKind: 'project',
      ownerId: projectId,
      name: 'Graph',
      enabled: true,
      descriptor: { nodes: [], edges: [] },
    }).ack;
    expect(spy).toHaveBeenCalledWith('g1');
    spy.mockRestore();
  });

  it('reconciles on remove, which stops the instance', async () => {
    await putDoc(getMeshCollection('logic')!, {
      id: 'g1',
      ownerKind: 'project',
      ownerId: projectId,
      name: 'Graph',
      enabled: true,
      descriptor: { nodes: [], edges: [] },
    }).ack;

    const spy = vi.spyOn(logicManager, 'reconcile');
    await getMeshCollection('logic')!.remove('g1').ack;
    expect(spy).toHaveBeenCalledWith('g1');
    spy.mockRestore();
    expect(
      getDb().prepare('SELECT 1 FROM logic WHERE id = ?').get('g1')
    ).toBeUndefined();
  });

  it('accepts a client-supplied id on create, so a tab can author it', async () => {
    // Without this the server mints the id, which makes the create
    // server-authored and so undoable by nobody.
    const res = await request(app)
      .post(`/api/projects/${projectId}/logic`)
      .send({ id: 'client-chosen', name: 'Mine' });
    expect(res.status).toBe(201);
    expect(res.body.data.id).toBe('client-chosen');
  });

  it('lands a REST-created graph in the collection, not just the DB', async () => {
    // Tabs read the replica now, so a route that wrote SQLite directly would
    // leave every connected editor showing stale graphs until it reloaded.
    // This is exactly what an e2e caught: seed over REST, open the editor,
    // graph missing.
    await request(app)
      .post(`/api/projects/${projectId}/logic`)
      .send({ id: 'seeded', name: 'Seeded' });
    const doc = getMeshCollection('logic')!.get('seeded');
    expect(doc).toMatchObject({ name: 'Seeded' });
    expect(parentOf(doc)).toEqual({ rtype: 'project', id: projectId });
  });

  it('lands REST edits and deletes in the collection too', async () => {
    await request(app)
      .post(`/api/scene-nodes/${nodeId}/logic`)
      .send({ id: 'g1', name: 'Before' });

    await request(app).put('/api/logic/g1').send({ name: 'After' });
    expect(getMeshCollection('logic')!.get('g1')).toMatchObject({
      name: 'After',
    });

    await request(app).delete('/api/logic/g1');
    expect(getMeshCollection('logic')!.get('g1')).toBeUndefined();
    expect(
      getDb().prepare('SELECT 1 FROM logic WHERE id = ?').get('g1')
    ).toBeUndefined();
  });

  it('refuses a descriptor the graph cannot run, over REST and on the mesh', async () => {
    // Validation moved to the collection's validate hook when the routes
    // stopped owning the write; a tab-authored descriptor has to be checked on
    // the same terms as a PUT, so both paths are pinned here.
    await request(app)
      .post(`/api/projects/${projectId}/logic`)
      .send({ id: 'g1', name: 'G' });
    // The document form the collection holds — nodes keyed by id.
    const bad = {
      id: 'g1',
      label: 'G',
      readonly: false,
      nodes: { n: { id: 'n', kind: 'settings' } },
      edges: {},
    };

    const res = await request(app)
      .put('/api/logic/g1')
      .send({ descriptor: bad });
    expect(res.status).toBe(400);

    const outcome = await getMeshCollection('logic')!.set(
      'g1',
      'descriptor',
      bad
    ).ack;
    expect(outcome.status).toBe('rejected');
    // And the stored program is untouched by either attempt.
    expect(
      (
        getMeshCollection('logic')!.get('g1') as {
          descriptor: { nodes: unknown; edges: unknown };
        }
      ).descriptor
    ).toMatchObject({ nodes: {}, edges: {} });
  });

  // ── which owners a node kind may sit in (its `owners` metadata) ─────────

  const graphOwnedBy = (id: string, ownerKind: string, ownerId: string) =>
    putDoc(getMeshCollection('logic')!, {
      id,
      ownerKind,
      ownerId,
      name: 'G',
      enabled: true,
      descriptor: { id, label: 'G', readonly: false, nodes: {}, edges: {} },
    }).ack;
  const addNode = (graphId: string, id: string, kind: string) =>
    getMeshCollection('logic')!.set(graphId, `descriptor.nodes.${id}`, {
      id,
      kind,
      position: { x: 0, y: 0 },
    }).ack;

  it.each([
    ['project', 'behavior_id', false],
    ['action', 'behavior_id', false],
    ['project', 'component_trigger', false],
    ['scene_node', 'component_trigger', false],
    ['action', 'component_trigger', false],
    ['project', 'settings', false],
    ['action', 'settings', true],
    ['compose_layer', 'scene_entity', true],
    ['scene_node', 'settings', false],
    ['project', 'scene_entity', false],
    ['scene_node', 'scene_entity', true],
    ['project', 'mediapipe_source', false],
    ['project', 'clock', true],
  ])('%s logic holding %s: allowed = %s', async (owner, kind, allowed) => {
    let ownerId = owner === 'project' ? projectId : nodeId;
    if (owner === 'action' || owner === 'compose_layer') {
      // Merely held: only what owns the graph matters here.
      ownerId = 'owner-1';
      const parent = { rtype: 'project', id: projectId };
      getMeshCollection(owner)!.put(
        { id: ownerId, projectId, name: 'Owner', kind: 'action', settings: {} },
        { v: { t: 1, c: 0, n: 'seed' }, place: { parent, order: '' } }
      );
    }
    expect((await graphOwnedBy('g', owner, ownerId)).status).not.toBe(
      'rejected'
    );
    const out = await addNode('g', 'n', kind);
    expect(out.status === 'rejected').toBe(!allowed);
  });

  it('names the kind and the owners it may sit in when refusing', async () => {
    await request(app)
      .post(`/api/projects/${projectId}/logic`)
      .send({ id: 'g1', name: 'G' });
    const res = await request(app)
      .put('/api/logic/g1')
      .send({
        descriptor: {
          id: 'g1',
          label: 'G',
          readonly: false,
          nodes: { t: { id: 't', kind: 'component_trigger' } },
          edges: {},
        },
      });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toMatch(
      /Behavior Trigger.*component_trigger.*only works in behavior graphs, not 'project'/
    );
  });

  it('keeps a node its kind no longer allows here; still refuses adding one', async () => {
    registerNodeKinds('owner', [OpenProbe]);
    try {
      await graphOwnedBy('g', 'project', projectId);
      expect((await addNode('g', 'p', 'owner_probe')).status).not.toBe(
        'rejected'
      );
      // The kind's owner list now leaves project logic out …
      unregisterNodeKinds('owner');
      registerNodeKinds('owner', [BehaviorOnlyProbe]);
      // … the graph stays editable, the node it already had kept …
      expect((await addNode('g', 'c', 'clock')).status).not.toBe('rejected');
      expect(
        Object.keys(
          (
            getMeshCollection('logic')!.get('g') as {
              descriptor: { nodes: Record<string, unknown> };
            }
          ).descriptor.nodes
        ).sort()
      ).toEqual(['c', 'p']);
      // … but a new one is refused.
      expect((await addNode('g', 'p2', 'owner_probe')).status).toBe('rejected');
    } finally {
      unregisterNodeKinds('owner');
    }
  });

  it('reads back a descriptor stored in the pre-keying list form', async () => {
    // Every existing row holds the list form. If load did not accept it, a
    // graph saved before this change would come back empty — and the empty
    // program would be written straight back over it on the next edit.
    await request(app)
      .post(`/api/projects/${projectId}/logic`)
      .send({ id: 'g1', name: 'G' });
    getDb()
      .prepare('UPDATE logic SET descriptor = ? WHERE id = ?')
      .run(
        JSON.stringify({
          id: 'g1',
          label: 'G',
          readonly: false,
          nodes: [{ id: 'n', kind: 'clock', position: { x: 0, y: 0 } }],
          edges: [],
        }),
        'g1'
      );

    const res = await request(app).get('/api/logic/g1');
    expect(res.status).toBe(200);
    // Answered in the document form, whatever the row held.
    expect(Object.keys(res.body.data.descriptor.nodes)).toEqual(['n']);
  });

  it('still mints an id when the caller does not supply one', async () => {
    const res = await request(app)
      .post(`/api/scene-nodes/${nodeId}/logic`)
      .send({ name: 'Auto' });
    expect(res.status).toBe(201);
    expect(typeof res.body.data.id).toBe('string');
    expect(res.body.data.id.length).toBeGreaterThan(0);
  });
});

describe("a scene node's logic graph acts on its node (audit 2026-12-22)", () => {
  it('its pose interceptor, wired from This Entity, joins the node chain', async () => {
    const { app } = await makeTestApp({ mesh: true });
    const projectId = (
      await request(app).post('/api/projects').send({ name: 'P' })
    ).body.data.id as string;
    const sceneId = (
      await request(app)
        .post(`/api/projects/${projectId}/scenes`)
        .send({ name: 'S', populate: false })
    ).body.data.id as string;
    const nodeId = (
      await request(app)
        .post(`/api/scenes/${sceneId}/nodes`)
        .send({ name: 'N', kind: 'group' })
    ).body.data.id as string;
    const pose = new NormalizedPose([['hips', new Quaternion(0, 0, 0, 1)]]);
    expect(poseInterceptorRegistry.start(nodeId, pose)).toBe(false);

    await putDoc(getMeshCollection('logic')!, {
      id: 'g1',
      ownerKind: 'scene_node',
      ownerId: nodeId,
      name: 'Intercept',
      enabled: true,
      descriptor: {
        nodes: {
          e: { id: 'e', kind: 'scene_entity', position: { x: 0, y: 0 } },
          i: {
            id: 'i',
            kind: 'on_pose_broadcast',
            position: { x: 0, y: 0 },
            defaultConfig: { priority: 5 },
          },
        },
        // The node it acts on, wired explicitly from This Entity.
        edges: {
          w: {
            fromNodeId: 'e',
            fromPort: 'nodeId',
            toNodeId: 'i',
            toPort: 'node',
            kind: 'value',
          },
        },
      },
    }).ack;
    logicManager.reconcile('g1');
    expect(poseInterceptorRegistry.start(nodeId, pose)).toBe(true);

    await getMeshCollection('logic')!.set('g1', 'enabled', false).ack;
    logicManager.reconcile('g1');
    expect(poseInterceptorRegistry.start(nodeId, pose)).toBe(false);
  });
});
