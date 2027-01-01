/**
 * A tab that stays open across a server restart (an OBS browser source) loses
 * the spawned copies the old server process drew: the runtime channel isn't
 * persisted, and the snapshot the tab gets from the new process (its home, so
 * complete for its scope) is applied as the whole truth — what it lacks is
 * dropped, and a copy the tab holds stamped newer than the server's (the
 * restarted process's clock can be behind) is replaced by the server's
 * (dev-notes/modules/mesh.md). The scene's own nodes stay.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { createMeshPeer, type MeshPeer } from '@fennsorenn/mesh';
import { createLoopbackPair } from '@fennsorenn/mesh/integration';
import { MeshProvider } from '@fennsorenn/mesh-react';
import {
  MODELS,
  TAB_TYPES,
  typedCollection,
  RUNTIME,
} from '@vspark/shared/models';
import { useWithSpawns } from '../src/mesh/spawns';
import { useSceneNodes } from '../src/mesh/nodes';
import { useProjectStore } from '../src/store/projectStore';
import { putDoc, loadDoc } from './helpers/mesh';

const PROJECT = 'proj-restart';
const ALL = { read: true, update: true, create: true, delete: true };
const SEED = { v: { t: 1, c: 0, n: 'srv' } };

const transform = (x: number) => ({
  type: 'transform',
  x,
  y: 0,
  z: 0,
  rx: 0,
  ry: 0,
  rz: 0,
  sx: 1,
  sy: 1,
  sz: 1,
});

/** What a booting server holds: its tabs' grants and the persisted scene. */
function bootServer(
  transport: Parameters<typeof createMeshPeer>[0]['transports'][number],
  now?: () => number
): MeshPeer {
  const srv = createMeshPeer({
    identity: { peerId: 'srv' },
    transports: [transport],
    models: MODELS,
    clockHandshakeTimeoutMs: 50,
    now,
  });
  for (const rtype of TAB_TYPES) srv.collection(rtype);
  // Its tabs may do everything under its home (a grant to the server covers
  // its participants).
  srv.grants.grant({
    grantee: 'srv',
    root: { rtype: 'home', id: 'srv' },
    types: TAB_TYPES,
    rights: ALL,
  });
  // The project hangs the scene off the server's home.
  loadDoc(
    typedCollection<{ id: string }>(srv, 'project'),
    { id: PROJECT, name: 'P', home: 'srv' } as { id: string },
    SEED
  );
  const nodes = typedCollection<{ id: string }>(srv, 'scene_node');
  loadDoc(
    nodes,
    {
      id: 'scene-1',
      kind: 'scene',
      name: 'S',
      parentId: null,
      rootSceneNodeId: 'scene-1',
      components: {},
      projectId: PROJECT,
    } as { id: string },
    SEED
  );
  loadDoc(
    nodes,
    {
      id: 'card',
      kind: 'group',
      name: 'Card',
      parentId: null,
      rootSceneNodeId: 'scene-1',
      hidden: true,
      components: { transform: transform(1) },
      projectId: PROJECT,
    } as { id: string },
    SEED
  );
  return srv;
}

const peers: MeshPeer[] = [];
afterEach(() => {
  for (const p of peers.splice(0)) p.close();
});

describe('spawned copies across a server restart', () => {
  it('a spawn disappears from an open tab when the server restarts', async () => {
    useProjectStore.setState({ projectId: PROJECT });
    const before = createLoopbackPair('srv', 'srv#tab');
    const after = createLoopbackPair('srv', 'srv#tab'); // the new process's link
    const settle = async () => {
      for (let i = 0; i < 4; i++) {
        await before.flush();
        await after.flush();
        await new Promise((r) => setTimeout(r, 30));
      }
    };

    let srv = bootServer(before.a);
    const tab = createMeshPeer({
      identity: { peerId: 'srv#tab' },
      transports: [before.b, after.b],
      models: MODELS,
      clockHandshakeTimeoutMs: 50,
    });
    peers.push(tab);
    for (const rtype of TAB_TYPES) {
      tab.collection(rtype);
      void tab.subscribe({ types: [rtype] });
    }
    await act(settle);

    const wrapper = ({ children }: { children: ReactNode }) => (
      <MeshProvider peer={tab}>{children}</MeshProvider>
    );
    const { result } = renderHook(
      () => useWithSpawns('scene_node', useSceneNodes()),
      { wrapper }
    );

    // The server's graph spawns a copy of the card.
    putDoc(
      srv.collection('spawn'),
      {
        id: '__spawn:a',
        kind: 'scene_node',
        source: 'card',
        clip: 'c1',
        sceneId: 'scene-1',
        overrides: { hidden: false, parentId: null },
        startedAt: Date.now(),
        endsAt: null,
      },
      { channel: RUNTIME }
    );
    await act(settle);
    expect(result.current.map((n) => n.id)).toContain('__spawn:a');

    // The server restarts: same id, its store has the scene, not the spawn.
    await act(async () => {
      before.disconnect();
      srv.close();
      srv = bootServer(after.a);
      await settle();
    });
    peers.push(srv);
    const ids = result.current.map((n) => n.id);
    expect(ids).not.toContain('__spawn:a');
    expect(ids).toContain('card');
    expect(tab.collection('spawn').get('__spawn:a')).toBeUndefined();
  });

  it('a runtime override the tab holds stamped newer gives way to the restarted server’s copy', async () => {
    const before = createLoopbackPair('srv', 'srv#tab');
    const after = createLoopbackPair('srv', 'srv#tab');
    const settle = async () => {
      for (let i = 0; i < 4; i++) {
        await before.flush();
        await after.flush();
        await new Promise((r) => setTimeout(r, 30));
      }
    };
    const override = (value: number) => ({
      id: 'ro:card:hidden',
      targetKind: 'scene_node',
      targetId: 'card',
      paramPath: 'hidden',
      value,
    });

    let srv = bootServer(before.a);
    const tab = createMeshPeer({
      identity: { peerId: 'srv#tab' },
      transports: [before.b, after.b],
      models: MODELS,
      clockHandshakeTimeoutMs: 50,
    });
    peers.push(tab);
    for (const rtype of TAB_TYPES) {
      tab.collection(rtype);
      void tab.subscribe({ types: [rtype] });
    }
    await settle();
    putDoc(srv.collection('runtime_override'), override(1), {
      channel: RUNTIME,
    });
    await settle();
    expect(
      tab.collection('runtime_override').get('ro:card:hidden')
    ).toMatchObject({ value: 1 });

    // The new process's clock is a minute behind: its copy is stamped older
    // than the one the tab holds.
    before.disconnect();
    srv.close();
    srv = bootServer(after.a, () => Date.now() - 60_000);
    peers.push(srv);
    putDoc(srv.collection('runtime_override'), override(2), {
      channel: RUNTIME,
    });
    await settle();
    expect(
      tab.collection('runtime_override').get('ro:card:hidden')
    ).toMatchObject({ value: 2 });
  });
});
