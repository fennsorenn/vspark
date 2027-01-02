/**
 * What a tab holds of its server (mesh/projectScope.ts): the open project and
 * the content that one mounts of other servers, nothing of other projects.
 * A real server peer over a loopback, subscribed as the app does.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createMeshPeer,
  makeClientParticipantId,
  type MeshPeer,
} from '@fennsorenn/mesh';
import { createLoopbackPair } from '@fennsorenn/mesh/integration';
import {
  HOME_TYPES,
  MODELS,
  PROJECT_TYPES,
  TAB_TYPES,
} from '@vspark/shared/models';
import { startProjectScope } from '../src/mesh/projectScope';
import { useProjectStore } from '../src/store/projectStore';

let server: MeshPeer;
let tab: MeshPeer;
let stop: () => void;
let flush: () => Promise<void>;

const ids = (rtype: string) =>
  (tab.collection(rtype).all() as { id: string }[]).map((d) => d.id).sort();

const V = { t: 1, c: 0, n: 'seed' };
const put = (rtype: string, parent: [string, string], doc: { id: string }) =>
  server.collection(rtype).put(doc as never, {
    v: V,
    place: { parent: { rtype: parent[0], id: parent[1] }, order: '' },
  });

const remote = (id: string) => ({
  components: { remoteRef: { ownerPeerId: 'author', remoteObjectId: id } },
});

beforeEach(async () => {
  server = createMeshPeer({ identity: { peerId: 'srv' }, models: MODELS });
  const id = makeClientParticipantId('srv', 'tab');
  const lb = createLoopbackPair('srv', id);
  server.addTransport(lb.a);
  tab = createMeshPeer({
    identity: { peerId: id },
    models: MODELS,
    transports: [lb.b],
  });
  flush = async () => {
    for (let i = 0; i < 8; i++) {
      await lb.flush();
      await new Promise((r) => setTimeout(r, 0));
    }
  };
  for (const home of ['srv', 'author'])
    server.grants.grant({
      grantee: 'srv',
      root: { rtype: 'home', id: home },
      types: [...TAB_TYPES],
      rights: { read: true, create: true, update: true, delete: true },
    });
  for (const p of ['1', '2']) {
    put('project', ['home', 'srv'], { id: `p${p}` });
    put('scene', ['project', `p${p}`], { id: `s${p}` });
    put('scene_node', ['scene', `s${p}`], { id: `n${p}` });
    put('behavior', ['scene_node', `n${p}`], { id: `b${p}` });
    put('theme', ['project', `p${p}`], { id: `t${p}` });
  }
  useProjectStore.setState({ projectId: null });
  for (const rtype of HOME_TYPES) void tab.subscribe({ types: [rtype] });
  stop = startProjectScope(tab);
  await flush();
});
afterEach(() => {
  stop();
  tab.close();
  server.close();
});

describe('the types a tab subscribes to', () => {
  it('are each in one of the two lists', () => {
    expect([...HOME_TYPES, ...PROJECT_TYPES].sort()).toEqual(
      [...TAB_TYPES].sort()
    );
    expect(PROJECT_TYPES).toContain('scene');
    expect(HOME_TYPES).toContain('project');
  });
});

describe('the open project', () => {
  it('is all a tab holds of the projects, besides their list', async () => {
    expect(ids('project')).toEqual(['p1', 'p2']);
    expect(ids('scene')).toEqual([]);
    useProjectStore.getState().setProject('p1', '');
    await flush();
    expect(ids('scene')).toEqual(['s1']);
    expect(ids('scene_node')).toEqual(['n1']);
    expect(ids('behavior')).toEqual(['b1']);
    expect(ids('theme')).toEqual(['t1']);
  });

  it('is followed live, and another project is not', async () => {
    useProjectStore.getState().setProject('p1', '');
    await flush();
    put('scene_node', ['scene', 's1'], { id: 'new1' });
    server.collection('scene_node').create({ id: 'live1' } as never, {
      parent: { rtype: 'scene_node', id: 'n1' },
    });
    server.collection('scene_node').create({ id: 'live2' } as never, {
      parent: { rtype: 'scene_node', id: 'n2' },
    });
    await flush();
    expect(ids('scene_node')).toContain('live1');
    expect(ids('scene_node')).not.toContain('live2');
  });

  it('gives way to the next one, with the undo steps made in it', async () => {
    useProjectStore.getState().setProject('p1', '');
    await flush();
    tab.collection('scene').set('s1', 'name', 'Renamed');
    await flush();
    expect(server.collection('scene').get('s1')).toMatchObject({
      name: 'Renamed',
    });
    expect(tab.undoStatus().canUndo).toBe(true);

    useProjectStore.getState().setProject('p2', '');
    await flush();
    expect(ids('scene')).toEqual(['s2']);
    expect(ids('scene_node')).toEqual(['n2']);
    expect(ids('theme')).toEqual(['t2']);
    expect(tab.undoStatus().canUndo).toBe(false);

    useProjectStore.getState().setProject('p1', '');
    await flush();
    expect(ids('behavior')).toEqual(['b1']);
  });

  it('a new name of it changes nothing', async () => {
    useProjectStore.getState().setProject('p1', 'One');
    await flush();
    tab.collection('scene').set('s1', 'name', 'Renamed');
    useProjectStore.getState().setProject('p1', 'Uno');
    await flush();
    expect(ids('scene')).toEqual(['s1']);
    expect(tab.undoStatus().canUndo).toBe(true);
  });
});

describe('what the open project mounts', () => {
  beforeEach(async () => {
    // Cached at our server, in a project only their author holds.
    const at = (rtype: string, parent: [string, string], id: string) =>
      put(rtype, parent, { id });
    at('project', ['home', 'author'], 'theirs');
    at('scene', ['project', 'theirs'], 'S');
    at('scene_node', ['scene', 'S'], 'inner');
    at('scene', ['project', 'theirs'], 'S2');
    at('scene_node', ['scene', 'S2'], 'object');
    at('scene_node', ['scene_node', 'object'], 'part');
    useProjectStore.getState().setProject('p1', '');
    await flush();
  });

  it('comes with the mount and goes with the last one', async () => {
    expect(ids('scene_node')).toEqual(['n1']);
    const mount = (id: string) =>
      server.collection('scene').create({ id, ...remote('S') } as never, {
        parent: { rtype: 'project', id: 'p1' },
      });
    mount('m1');
    mount('m2');
    await flush();
    expect(ids('scene')).toEqual(['S', 'm1', 'm2', 's1']);
    expect(ids('scene_node')).toEqual(['inner', 'n1']);

    server.collection('scene').remove('m1');
    await flush();
    expect(ids('scene_node')).toContain('inner');
    server.collection('scene').remove('m2');
    await flush();
    expect(ids('scene')).toEqual(['s1']);
    expect(ids('scene_node')).toEqual(['n1']);
  });

  it('a placed object comes without the rest of its scene', async () => {
    server
      .collection('scene_node')
      .create({ id: 'box', ...remote('object') } as never, {
        parent: { rtype: 'scene_node', id: 'n1' },
      });
    await flush();
    expect(ids('scene_node')).toEqual(['box', 'n1', 'object', 'part']);
    expect(ids('scene')).toEqual(['s1']);
    // It goes when the group it was placed in does.
    server.collection('scene_node').remove('n1');
    await flush();
    expect(ids('scene_node')).toEqual([]);
  });

  it('a copy spawned from it comes with its overrides and its playback', async () => {
    // It hangs off our server's home, not the author's scene.
    server.collection('spawn').create({ id: 'copy' } as never, {
      parent: { rtype: 'home', id: 'srv' },
    });
    for (const rtype of ['runtime_override', 'media_playback'])
      server.collection(rtype).create({ id: `${rtype}-of-copy` } as never, {
        parent: { rtype: 'spawn', id: 'copy' },
      });
    await flush();
    expect(ids('spawn')).toEqual(['copy']);
    expect(ids('runtime_override')).toEqual(['runtime_override-of-copy']);
    expect(ids('media_playback')).toEqual(['media_playback-of-copy']);
    // What is written after the subscription follows too.
    server.collection('runtime_override').create({ id: 'later' } as never, {
      parent: { rtype: 'spawn', id: 'copy' },
    });
    await flush();
    expect(ids('runtime_override')).toContain('later');
    server.collection('spawn').remove('copy');
    await flush();
    expect(ids('runtime_override')).toEqual([]);
    expect(ids('media_playback')).toEqual([]);
  });

  it("another project's mounts are not read", async () => {
    server.collection('scene').create({ id: 'm', ...remote('S') } as never, {
      parent: { rtype: 'project', id: 'p2' },
    });
    await flush();
    expect(ids('scene_node')).toEqual(['n1']);
    useProjectStore.getState().setProject('p2', '');
    await flush();
    expect(ids('scene_node')).toEqual(['inner', 'n2']);
  });
});
