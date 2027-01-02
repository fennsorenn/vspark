/**
 * Live frames (mesh/streams.ts): one document per node and kind of frame, with
 * an id of its own, under the node; gone a moment after the last frame.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMeshPeer, type MeshPeer } from '@fennsorenn/mesh';
import { MODELS, nodeStreamId, RUNTIME } from '@vspark/shared/models';
import {
  initMeshStreams,
  NODE_STREAM_RTYPE,
  publishNodeStream,
  resetMeshStreams,
  STREAM_IDLE_MS,
} from '../src/mesh/streams.js';
import { putDoc, removeTree, seedNodes } from './helpers/mesh.js';

let peer: MeshPeer;
beforeEach(() => {
  vi.useFakeTimers();
  peer = createMeshPeer({
    identity: { peerId: 'srv' },
    models: MODELS,
    transports: [],
  });
  seedNodes(peer, 'n1');
  initMeshStreams(peer, () => {});
});
afterEach(() => {
  resetMeshStreams();
  peer.close();
  vi.useRealTimers();
});

const frames = () => peer.collection(NODE_STREAM_RTYPE);

describe('node streams', () => {
  it('keep two kinds of frame on a node apart, each only its latest', () => {
    publishNodeStream('n1', 'vmc_pose', { f: 1 });
    publishNodeStream('n1', 'vmc_blendshapes', { b: 1 });
    publishNodeStream('n1', 'vmc_pose', { f: 2 });
    expect(frames().all()).toHaveLength(2);
    const pose = nodeStreamId('n1', 'vmc_pose');
    expect(pose).not.toBe('n1');
    expect(frames().get(pose)).toMatchObject({ payload: { f: 2 } });
    expect(peer.tree.parentOf(pose)).toEqual({ rtype: 'scene_node', id: 'n1' });
    expect(peer.collection('scene_node').get('n1')).toBeDefined();
  });

  it('end once no frame came for a while, not before', () => {
    publishNodeStream('n1', 'vmc_pose', { f: 1 });
    vi.advanceTimersByTime(STREAM_IDLE_MS - 100);
    publishNodeStream('n1', 'vmc_pose', { f: 2 });
    vi.advanceTimersByTime(STREAM_IDLE_MS - 200);
    expect(frames().all()).toHaveLength(1);
    vi.advanceTimersByTime(STREAM_IDLE_MS * 2);
    expect(frames().all()).toHaveLength(0);
    publishNodeStream('n1', 'vmc_pose', { f: 3 });
    expect(frames().all()).toHaveLength(1);
  });
});

describe('a node that streams', () => {
  it('takes its frames along when it goes, and a late frame brings none back', () => {
    publishNodeStream('n1', 'vmc_pose', { f: 1 });
    publishNodeStream('n1', 'vmc_blendshapes', { b: 1 });
    removeTree(peer, 'n1');
    expect(frames().all()).toHaveLength(0);
    expect(() => publishNodeStream('n1', 'vmc_pose', { f: 2 })).not.toThrow();
    vi.advanceTimersByTime(STREAM_IDLE_MS * 3);
    expect(frames().all()).toHaveLength(0);
  });
});

describe('runtime state', () => {
  // TEMP(mesh-0.4, V5)
  it('stays when the link to its writer drops', async () => {
    const { createLoopbackPair } = await import('@fennsorenn/mesh/integration');
    vi.useRealTimers();
    const lb = createLoopbackPair('srv', 'viewer');
    peer.addTransport(lb.a);
    const viewer = createMeshPeer({
      identity: { peerId: 'viewer' },
      models: MODELS,
      transports: [lb.b],
    });
    peer.grants.grant({
      grantee: 'viewer',
      root: { rtype: 'scene_node', id: 'n1' },
      types: ['scene_node', 'runtime_override'],
      rights: { read: true },
    });
    const held = viewer.collection('runtime_override');
    viewer.collection('scene_node');
    void viewer.subscribe({ types: ['scene_node', 'runtime_override'] });
    putDoc(
      peer.collection('runtime_override'),
      {
        id: 'ro:n1:hidden',
        targetKind: 'scene_node',
        targetId: 'n1',
        paramPath: 'hidden',
        value: true,
      },
      { channel: RUNTIME }
    );
    const settle = async () => {
      for (let i = 0; i < 10; i++) {
        await lb.flush();
        await new Promise((r) => setTimeout(r, 2));
      }
    };
    await settle();
    expect(held.get('ro:n1:hidden')).toMatchObject({ value: true });
    lb.disconnect();
    await settle();
    expect(held.get('ro:n1:hidden')).toMatchObject({ value: true });
    viewer.close();
  });
});
