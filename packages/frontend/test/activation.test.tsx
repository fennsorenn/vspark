/**
 * The switches of graphs and behaviors (mesh/activation.ts): in a scene another
 * server shares, they show and change what our server runs, never the document's
 * own `enabled`.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMeshPeer, type NodeRef } from '@fennsorenn/mesh';
import { createLoopbackPair } from '@fennsorenn/mesh/integration';
import { MeshProvider } from '@fennsorenn/mesh-react';
import {
  activationOf,
  MODELS,
  SCENE_TREE_TYPES,
  STATUS,
} from '@vspark/shared/models';
import {
  commitBehaviorCreate,
  commitBehaviorPatch,
} from '../src/mesh/behaviorWrites';
import {
  useAllBehaviors,
  useBehavior,
  useDrivingBehaviors,
  useNodeBehaviors,
} from '../src/mesh/behaviorReads';
import {
  commitLogicCreate,
  commitLogicPaste,
  commitLogicPatch,
  commitLogicPath,
  logicFor,
} from '../src/mesh/logicWrites';
import { useLogicRecord, useLogicRecords } from '../src/mesh/logicReads';
import { parentIdOf } from '../src/mesh/tree';
import { hold, testPeer } from './helpers/mesh';

const wrapper = ({ children }: { children: ReactNode }) => (
  <MeshProvider peer={testPeer()}>{children}</MeshProvider>
);
const doc = (rtype: string, id: string) =>
  testPeer().collection(rtype).get(id) as
    | { enabled?: boolean; name?: string; config?: unknown }
    | undefined;
const shared = { kind: 'scene_node', id: 'theirs' } as const;
const own = { kind: 'scene_node', id: 'ours' } as const;

let flush: () => Promise<void>;

/** Another server with an avatar that has a graph and a behavior it runs, in a
 *  scene that a project of ours mounts. */
beforeEach(async () => {
  const lb = createLoopbackPair(testPeer().id, 'A');
  testPeer().addTransport(lb.a);
  const author = createMeshPeer({
    identity: { peerId: 'A' },
    models: MODELS,
    transports: [lb.b],
  });
  flush = async () => {
    for (let i = 0; i < 10; i++) {
      await lb.flush();
      await new Promise((r) => setTimeout(r, 0));
    }
  };
  const make = (rtype: string, d: object, parent?: NodeRef) =>
    void author
      .collection(rtype)
      .create(d as never, parent ? { parent } : undefined);
  make('project', { id: 'their-project' });
  make(
    'scene',
    { id: 'their-scene' },
    { rtype: 'project', id: 'their-project' }
  );
  make('scene_node', { id: 'theirs' }, { rtype: 'scene', id: 'their-scene' });
  const at = { rtype: 'scene_node', id: 'theirs' };
  make(
    'behavior',
    { id: 'b', kind: 'vmc_receiver', enabled: true, config: {} },
    at
  );
  const descriptor = {
    id: 'g',
    label: 'G',
    readonly: false,
    nodes: {},
    edges: {},
  };
  make('logic', { id: 'g', name: 'G', enabled: true, descriptor }, at);
  author.grants.grant({
    grantee: testPeer().id,
    root: { rtype: 'scene', id: 'their-scene' },
    types: SCENE_TREE_TYPES,
    rights: { read: true, update: true, create: true, delete: true },
    offer: { kind: 'scene' },
  });
  hold('scene_node', 'ours');
  const components = {
    remoteRef: { ownerPeerId: 'A', remoteObjectId: 'their-scene' },
  };
  testPeer()
    .collection('scene')
    .create({ id: 'mount', components } as never, {
      parent: { rtype: 'project', id: 'stub-project' },
      undo: false,
    });
  await flush();
  expect(doc('behavior', 'b')).toBeTruthy();
});

/** A write in their scene is decided there. */
async function decided<T>(write: Promise<T>): Promise<T> {
  await flush();
  return write;
}

describe('in a mounted scene', () => {
  it('a behavior reads off until our switch is on; the document keeps its own', async () => {
    const { result } = renderHook(
      () => [
        useNodeBehaviors('theirs')[0],
        useAllBehaviors()[0],
        useBehavior('b'),
      ],
      { wrapper }
    );
    const shown = () => result.current.map((b) => b?.enabled);
    expect(shown()).toEqual([false, false, false]);
    expect(parentIdOf(result.current[0]!)).toBe('theirs');
    act(() => commitBehaviorPatch('b', { enabled: true }));
    expect(shown()).toEqual([true, true, true]);
    act(() => commitBehaviorPatch('b', { enabled: false, config: { x: 1 } }));
    expect(shown()).toEqual([false, false, false]);
    expect(doc('behavior', 'b')).toMatchObject({
      enabled: true,
      config: { x: 1 },
    });
    await act(flush);
    act(() => void testPeer().undo());
    await act(flush);
    expect(shown()).toEqual([true, true, true]);
    expect(doc('behavior', 'b')?.config).toEqual({});
  });

  it('so does a graph, in every list', () => {
    const { result } = renderHook(
      () => [useLogicRecords().g, useLogicRecord('g')],
      { wrapper }
    );
    const shown = () =>
      [...result.current, logicFor(shared)[0]].map((g) => g?.enabled);
    expect(shown()).toEqual([false, false, false]);
    act(() => commitLogicPath('g', 'enabled', true));
    expect(shown()).toEqual([true, true, true]);
    act(() => commitLogicPatch('g', { enabled: false }));
    expect(shown()).toEqual([false, false, false]);
    act(() => commitLogicPatch('g', { name: 'H' }));
    expect(doc('logic', 'g')).toMatchObject({ enabled: true, name: 'H' });
  });

  it('what is made there is off for its home and on for us, in one undo step', async () => {
    const b = await decided(
      commitBehaviorCreate('theirs', { kind: 'breathing' })
    );
    const off = await decided(
      commitBehaviorCreate('theirs', {
        kind: 'lipsync_processor',
        enabled: false,
      })
    );
    expect(doc('behavior', b.id)?.enabled).toBe(false);
    expect(activationOf(testPeer(), b.id)?.enabled).toBe(true);
    expect(activationOf(testPeer(), off.id)).toBeUndefined();
    testPeer().undo();
    testPeer().undo();
    expect(doc('behavior', b.id)).toBeUndefined();
    expect(activationOf(testPeer(), b.id)).toBeUndefined();

    const made = await decided(commitLogicCreate(shared, 'New'));
    const pasted = await decided(
      commitLogicPaste(shared, [{ name: 'P', descriptor: made.descriptor }])
    );
    for (const { id } of [made, ...pasted]) {
      expect(doc('logic', id)?.enabled).toBe(false);
      expect(logicFor(shared).find((g) => g.id === id)?.enabled).toBe(true);
    }
  });

  it('an avatar takes its settings from a behavior that any server runs', () => {
    const { result } = renderHook(
      () => useDrivingBehaviors('theirs').map((b) => b.id),
      { wrapper }
    );
    expect(result.current).toEqual(['b']);
    act(
      () => void testPeer().collection('behavior').set('b', 'enabled', false)
    );
    expect(result.current).toEqual([]);
    act(
      () =>
        void testPeer()
          .collection('server_status')
          .create(
            {
              id: 'tracking:b',
              kind: 'tracking',
              key: 'b',
              tracking: true,
            } as never,
            { channel: STATUS, parent: { rtype: 'behavior', id: 'b' } }
          )
    );
    expect(result.current).toEqual(['b']);
  });
});

it('in a scene of ours the switch is the document itself', async () => {
  const b = await commitBehaviorCreate('ours', { kind: 'breathing' });
  const g = await commitLogicCreate(own, 'Mine');
  expect(doc('behavior', b.id)?.enabled).toBe(true);
  expect(doc('logic', g.id)?.enabled).toBe(true);
  commitBehaviorPatch(b.id, { enabled: false });
  commitLogicPath(g.id, 'enabled', false);
  expect(doc('behavior', b.id)?.enabled).toBe(false);
  expect(doc('logic', g.id)?.enabled).toBe(false);
  expect(testPeer().collection('graph_activation').all()).toEqual([]);
});
