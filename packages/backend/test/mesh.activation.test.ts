/**
 * Which server runs a graph or behavior of a shared scene (mesh 0.4 decision 34;
 * src/mesh/activation.ts). `enabled` on the document is its home's switch; a
 * server that mounts the scene has its own, off until it is turned on, and on for
 * what was made there.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import {
  type Collection,
  createMeshPeer,
  makeClientParticipantId,
  type MeshPeer,
} from '@fennsorenn/mesh';
import { createLoopbackPair } from '@fennsorenn/mesh/integration';
import {
  activatedHere,
  activationId,
  activationOf,
  MODELS,
  TAB_TYPES,
  typedCollection,
} from '@vspark/shared/models';
import { makeTestApp } from './helpers/testApp.js';
import { putDoc } from './helpers/mesh.js';
import {
  getMeshCollection,
  getMeshPeer,
  initBackendMesh,
  resetBackendMesh,
} from '../src/mesh/index.js';
import { collabSceneGrant } from '../src/mesh/collab.js';
import { isEnabledHere, setEnabledHere } from '../src/mesh/activation.js';
import { logicManager } from '../src/logic/manager.js';
import { setBreathingManager } from '../src/behaviors/refresh.js';
import { persistBehaviorNodeState } from '../src/behaviors/nodeState.js';
import { trackingGraceMs } from '../src/behaviors/tracking_grace.js';
import { instantiatePreset } from '../src/presets/deserialize.js';
import { projectActivationChanged } from '../src/projects/activation.js';
import { getDb } from '../src/db/index.js';

type Dto = Record<string, any> & { id: string };
const AUTHOR = 'AUTHOR';
const SCENE = 'shared-scene';
const NODE = { rtype: 'scene_node', id: 'inner' };

function attach(peerId: string) {
  const lb = createLoopbackPair(getMeshPeer()!.id, peerId);
  getMeshPeer()!.addTransport(lb.a);
  const peer = createMeshPeer({
    identity: { peerId },
    models: MODELS,
    transports: [lb.b],
    ackTimeoutMs: 500,
  });
  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      await lb.flush();
      await new Promise((r) => setTimeout(r, 0));
    }
  };
  return { peer, flush };
}

const graph = (id: string, enabled = true) => ({
  id,
  name: id,
  enabled,
  descriptor: { id, label: id, readonly: false, nodes: {}, edges: {} },
});

describe('a mounted scene', () => {
  let app: Express;
  let project: string;
  let mountId: string;
  let author: ReturnType<typeof attach>;
  let tab: ReturnType<typeof attach>;
  /** What the breathing manager was last given. */
  let breathing: {
    id: string;
    nodeId: string;
    enabled: boolean;
    config: any;
  }[];

  const flush = async () => {
    for (let i = 0; i < 3; i++) {
      await author.flush();
      await tab.flush();
    }
  };
  const col = (rtype: string, peer: MeshPeer = getMeshPeer()!) =>
    typedCollection<Dto>(peer, rtype);
  const atAuthor = (rtype: string, id: string) =>
    col(rtype, author.peer).get(id);
  const running = () => logicManager.getRunningDescriptors().map((g) => g.id);
  const runsBreathing = () =>
    breathing.filter((b) => b.enabled).map((b) => b.id);
  const mount = async () => {
    const res = await request(app)
      .post('/api/connections/collab/mount')
      .send({ ownerPeerId: AUTHOR, sceneId: SCENE, projectId: project })
      .expect(200);
    await flush();
    return res.body.data.mountId as string;
  };
  const switchOn = (rtype: string, id: string, on = true) =>
    setEnabledHere(getMeshCollection(rtype)!, id, on);

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    breathing = [];
    setBreathingManager({
      syncBehaviors: (list: typeof breathing) => (breathing = list),
    } as never);
    project = (await request(app).post('/api/projects').send({ name: 'Mine' }))
      .body.data.id;
    author = attach(AUTHOR);
    putDoc(col('project', author.peer), { id: 'theirs', name: 'Theirs' });
    col('scene', author.peer).create(
      { id: SCENE, name: 'Shared', components: {}, properties: {} },
      { parent: { rtype: 'project', id: 'theirs' } }
    );
    col('scene_node', author.peer).create(
      {
        id: 'inner',
        name: 'Avatar',
        kind: 'avatar',
        components: {},
        properties: { trackingGracePeriod: 7 },
      },
      { parent: { rtype: 'scene', id: SCENE } }
    );
    col('logic', author.peer).create(graph('theirs-graph'), { parent: NODE });
    col('behavior', author.peer).create(
      { id: 'theirs-breathing', kind: 'breathing', enabled: true, config: {} },
      { parent: NODE }
    );
    author.peer.grants.grant(
      collabSceneGrant(getMeshPeer()!.id, SCENE, 'Shared')
    );
    tab = attach(makeClientParticipantId(getMeshPeer()!.id, 'tab'));
    for (const t of [...TAB_TYPES, 'share']) {
      tab.peer.collection(t);
      void tab.peer.subscribe({ types: [t] });
    }
    await flush();
    mountId = await mount();
  });
  afterEach(() => {
    setBreathingManager(null as never);
    logicManager.close();
  });

  it("the author's graphs and behaviors are off here until they are turned on, and theirs stay as they are", async () => {
    expect(getMeshCollection('logic')!.get('theirs-graph')?.enabled).toBe(true);
    expect(running()).toEqual([]);
    expect(runsBreathing()).toEqual([]);

    switchOn('logic', 'theirs-graph');
    switchOn('behavior', 'theirs-breathing');
    await flush();
    expect(running()).toEqual(['theirs-graph']);
    expect(runsBreathing()).toEqual(['theirs-breathing']);
    expect(breathing[0]!.nodeId).toBe('inner');

    switchOn('logic', 'theirs-graph', false);
    switchOn('behavior', 'theirs-breathing', false);
    await flush();
    expect(running()).toEqual([]);
    expect(runsBreathing()).toEqual([]);
    expect(atAuthor('logic', 'theirs-graph')?.enabled).toBe(true);
    expect(atAuthor('behavior', 'theirs-breathing')?.enabled).toBe(true);
  });

  it('what REST makes in it runs here and is off for the author', async () => {
    const g = await request(app)
      .post('/api/scene-nodes/inner/logic')
      .send({ id: 'mine-graph', name: 'Mine' })
      .expect(201);
    expect(g.body.data.enabled).toBe(true);
    await request(app)
      .post('/api/scene-nodes/inner/behaviors')
      .send({ id: 'mine-breathing', kind: 'breathing' })
      .expect(201);
    await flush();
    expect(atAuthor('logic', 'mine-graph')?.enabled).toBe(false);
    expect(atAuthor('behavior', 'mine-breathing')?.enabled).toBe(false);
    expect(running()).toEqual(['mine-graph']);
    expect(runsBreathing()).toEqual(['mine-breathing']);

    await request(app)
      .put('/api/logic/mine-graph')
      .send({ enabled: false })
      .expect(200);
    await request(app)
      .put('/api/behaviors/mine-breathing')
      .send({ enabled: false })
      .expect(200);
    await flush();
    expect(running()).toEqual([]);
    expect(runsBreathing()).toEqual([]);
  });

  it('a preset placed in it runs here, as far as it was on', async () => {
    const node = (presetId: string, enabled: boolean) => ({
      presetId,
      parentPresetId: null,
      name: presetId,
      kind: 'group',
      filePresetAssetId: null,
      boneAttachment: null,
      hidden: false,
      properties: {},
      components: [
        {
          presetId: presetId + '-b',
          kind: 'breathing',
          enabled,
          sortOrder: 0,
          config: {},
        },
      ],
    });
    const { idMap } = await instantiatePreset(
      {
        format: 'vspark-preset',
        rootKind: 'scene_node',
        sceneNodes: [node('on', true), node('off', false)],
        logic: [
          {
            presetId: 'g',
            ownerKind: 'scene_node',
            ownerPresetId: 'on',
            ...graph('g'),
            nodeState: {},
          },
        ],
      } as never,
      {
        projectId: project,
        rootSceneNodeId: SCENE,
        parentNodeId: 'inner',
      } as never
    );
    await flush();
    expect(running()).toEqual([idMap.g]);
    expect(runsBreathing()).toEqual([idMap['on-b']]);
    for (const id of ['on-b', 'off-b'])
      expect(atAuthor('behavior', idMap[id]!)?.enabled).toBe(false);
  });

  it("a tab's graph runs here; deleting it stops it, undo starts it again", async () => {
    const logic = col('logic', tab.peer);
    tab.peer.batch(() => {
      logic.create(
        activatedHere(tab.peer, getMeshPeer()!.id, 'inner', graph('drawn')),
        { parent: NODE }
      );
    });
    await flush();
    expect(atAuthor('logic', 'drawn')?.enabled).toBe(false);
    expect(running()).toEqual(['drawn']);

    logic.remove('drawn');
    await flush();
    expect(atAuthor('logic', 'drawn')).toBeUndefined();
    expect(running()).toEqual([]);

    tab.peer.undo();
    await flush();
    expect(atAuthor('logic', 'drawn')?.enabled).toBe(false);
    expect(running()).toEqual(['drawn']);

    tab.peer.undo(); // the create, and the switch with it
    await flush();
    expect(running()).toEqual([]);
    expect(activationOf(getMeshPeer()!, 'drawn')).toBeUndefined();
  });

  it("an edit by the author starts it over; the author's delete ends it", async () => {
    switchOn('logic', 'theirs-graph');
    await flush();
    const nodes = () =>
      logicManager.getRunningDescriptors()[0]!.descriptor.nodes.length;
    expect(nodes()).toBe(0);
    col('logic', author.peer).set('theirs-graph', 'descriptor.nodes.c', {
      id: 'c',
      kind: 'clock',
      position: { x: 0, y: 0 },
      defaultConfig: {},
    });
    await flush();
    expect(nodes()).toBe(1);
    col('logic', author.peer).remove('theirs-graph');
    await flush();
    expect(running()).toEqual([]);
  });

  it('runs only while an active project mounts the scene', async () => {
    switchOn('logic', 'theirs-graph');
    switchOn('behavior', 'theirs-breathing');
    await flush();
    const setActive = (on: 0 | 1) => {
      getDb().prepare('UPDATE projects SET active = ?').run(on);
      projectActivationChanged(project);
      logicManager.reconcileProject(project);
    };
    setActive(0);
    expect([running(), runsBreathing()]).toEqual([[], []]);
    setActive(1);
    expect(running()).toEqual(['theirs-graph']);
    expect(runsBreathing()).toEqual(['theirs-breathing']);

    await request(app).delete(`/api/scene-nodes/${mountId}`).expect(200);
    await flush();
    expect([running(), runsBreathing()]).toEqual([[], []]);
    await mount();
    expect(running()).toEqual(['theirs-graph']);
    expect(runsBreathing()).toEqual(['theirs-breathing']);
  });

  it('what its nodes keep stays with this server, over a restart too', async () => {
    switchOn('logic', 'theirs-graph');
    switchOn('behavior', 'theirs-breathing');
    persistBehaviorNodeState('theirs-breathing', 'a.b', { step: 3 });
    await flush();
    expect(atAuthor('behavior', 'theirs-breathing')?.config).toEqual({});

    resetBackendMesh();
    logicManager.close();
    initBackendMesh();
    logicManager.startAllEnabled();
    expect(running()).toEqual(['theirs-graph']);
    projectActivationChanged(project);
    expect(breathing.map((b) => b.config._nodeState)).toEqual([
      { 'a.b': { step: 3 } },
    ]);
    expect(activationId('theirs-breathing')).toBe(
      'activation:theirs-breathing'
    );
  });

  it("a manager reads the avatar's settings though it has no row", () => {
    expect(trackingGraceMs('inner')).toBe(7000);
    expect(isEnabledHere({ id: 'theirs-graph', enabled: true })).toBe(false);
  });

  it('the switch is not shared with the author', async () => {
    switchOn('logic', 'theirs-graph');
    await flush();
    expect(
      (author.peer.collection('graph_activation') as Collection<Dto>).all()
    ).toEqual([]);
  });
});
