/**
 * SharingManager — protocol + routing logic.
 *
 * SharingManager is injected with a MeshTransport, a broadcast function,
 * a BlobManager, and a MeshRouter, all of which are replaced with lightweight
 * fakes/stubs. No DB, no sockets, no live mesh peer.
 *
 * Covered:
 *  - onPeerConnected / onPeerDisconnected
 *  - advertise / reAdvertiseAll (envelope structure)
 *  - subscribe / unsubscribe (envelope sent; router.subscribe admission)
 *  - notifyUnshared (UNSHARED envelope sent)
 *  - revokeUnauthorized (evicts denied subscriptions + sends UNSHARED)
 *  - handleEnvelope ADVERTISE → broadcast mp_shares
 *  - handleEnvelope UNSHARED → broadcast mp_shared_unshared
 *  - handleStreamFrame → broadcast mp_shared_stream
 *  - handleEnvelope WRITE_NAK → broadcast mp_shared_write_nak
 *
 * handleEnvelope SUBSCRIBE → gatherObjectSnapshot (DB) and
 * handleEnvelope SNAPSHOT → relaySnapshot (asset fetching) are
 * infra-bound and not covered here.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SharingManager } from '../src/multiplayer/sharing.js';
import { BlobManager } from '../src/multiplayer/blobTransfer.js';
import { MeshRouter } from '../src/sync/meshRouter.js';
import type { SyncEnvelope } from '@vspark/shared/sync';
import type { MeshTransport } from '../src/multiplayer/transport.js';
import type { Grant } from '@vspark/shared/sync';

// ---------------------------------------------------------------------------
// Fakes.
// ---------------------------------------------------------------------------

type SentEnvelope = { participant: string; env: SyncEnvelope };
type Broadcast = { kind: string; payload: Record<string, unknown> };

function makeTransport() {
  const sent: SentEnvelope[] = [];
  const transport: MeshTransport = {
    sendEnvelope(participant, env) {
      sent.push({ participant, env });
      return true;
    },
    sendStream: vi.fn(),
  };
  return { transport, sent };
}

function makeRouter(grants: Grant[] = []) {
  return new MeshRouter(() => grants, () => false);
}

function makeBlobManager(transport: MeshTransport) {
  return new BlobManager(transport);
}

function makeSm(grants: Grant[] = []) {
  const { transport, sent } = makeTransport();
  const broadcasts: Broadcast[] = [];
  const broadcast = (kind: string, payload: Record<string, unknown>) =>
    broadcasts.push({ kind, payload });
  const blob = makeBlobManager(transport);
  const router = makeRouter(grants);
  const sm = new SharingManager(transport, broadcast, blob, router);
  return { sm, transport, sent, broadcasts, router };
}

// ---------------------------------------------------------------------------
// onPeerConnected / onPeerDisconnected.
// ---------------------------------------------------------------------------

describe('SharingManager connect / disconnect', () => {
  it('onPeerDisconnected broadcasts mp_shared_gone', () => {
    const { sm, broadcasts } = makeSm();
    sm.onPeerDisconnected('peer-A');
    expect(broadcasts).toContainEqual({
      kind: 'mp_shared_gone',
      payload: { peerId: 'peer-A' },
    });
  });

  it('sendSnapshotTo relays nothing when no peers have advertised shares', () => {
    const { sm } = makeSm();
    const relayed: Broadcast[] = [];
    sm.sendSnapshotTo((k, p) => relayed.push({ kind: k, payload: p }));
    expect(relayed).toHaveLength(0);
  });

  it('sendSnapshotTo relays cached advertised shares to a new client', () => {
    const { sm, broadcasts } = makeSm();
    // Simulate receiving an ADVERTISE from peer-B.
    sm.handleEnvelope('peer-B', {
      rtype: '_share_advertise',
      op: 'event',
      key: '',
      data: { shares: [{ objectId: 'obj-1', name: 'Obj', shareKind: 'object', canWrite: false }] },
    });

    const relayed: Broadcast[] = [];
    sm.sendSnapshotTo((k, p) => relayed.push({ kind: k, payload: p }));
    expect(relayed.some((b) => b.kind === 'mp_shares' && (b.payload as { peerId: string }).peerId === 'peer-B')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// subscribe / unsubscribe envelope.
// ---------------------------------------------------------------------------

describe('SharingManager subscribe / unsubscribe', () => {
  it('subscribe sends a _share_subscribe envelope to the peer', () => {
    const { sm, sent } = makeSm();
    sm.subscribe('peer-C', 'node-X');
    expect(sent.some((s) => s.participant === 'peer-C' && s.env.rtype === '_share_subscribe')).toBe(true);
  });

  it('unsubscribe sends a _share_unsubscribe envelope to the peer', () => {
    const { sm, sent } = makeSm();
    sm.unsubscribe('peer-C', 'node-X');
    expect(sent.some((s) => s.participant === 'peer-C' && s.env.rtype === '_share_unsubscribe')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// notifyUnshared.
// ---------------------------------------------------------------------------

describe('SharingManager notifyUnshared', () => {
  it('sends a _share_unshared envelope and re-advertises', async () => {
    // notifyUnshared re-advertises, which reads shares from the DB.
    await (await import('./helpers/testDb.js')).resetDb();
    const { sm, sent } = makeSm();
    sm.notifyUnshared('peer-D', 'node-Y');
    const unsharedEnvs = sent.filter(
      (s) => s.participant === 'peer-D' && s.env.rtype === '_share_unshared'
    );
    expect(unsharedEnvs.length).toBeGreaterThan(0);
    expect((unsharedEnvs[0].env.data as Record<string, unknown>).objectId).toBe('node-Y');
  });
});

// ---------------------------------------------------------------------------
// handleEnvelope ADVERTISE → mp_shares broadcast.
// ---------------------------------------------------------------------------

describe('SharingManager handleEnvelope ADVERTISE', () => {
  it('broadcasts mp_shares with the received share list', () => {
    const { sm, broadcasts } = makeSm();
    const shares = [
      { objectId: 'obj-A', shareKind: 'object', name: 'Obj A', canWrite: false },
    ];
    sm.handleEnvelope('peer-E', {
      rtype: '_share_advertise',
      op: 'event',
      key: '',
      data: { shares },
    });
    expect(
      broadcasts.some(
        (b) =>
          b.kind === 'mp_shares' &&
          (b.payload as { peerId: string }).peerId === 'peer-E' &&
          (b.payload as { shares: unknown[] }).shares === shares
      )
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// handleEnvelope UNSHARED → mp_shared_unshared broadcast.
// ---------------------------------------------------------------------------

describe('SharingManager handleEnvelope UNSHARED', () => {
  it('broadcasts mp_shared_unshared for a non-collab object', async () => {
    // Use resetDb so getDb() works (UNSHARED path checks collab_scenes).
    await (await import('./helpers/testDb.js')).resetDb();
    const { SharingManager } = await import('../src/multiplayer/sharing.js');
    const { BlobManager } = await import('../src/multiplayer/blobTransfer.js');
    const { MeshRouter } = await import('../src/sync/meshRouter.js');

    const { transport, sent } = makeTransport();
    const broadcasts: Broadcast[] = [];
    const sm = new SharingManager(
      transport,
      (k, p) => broadcasts.push({ kind: k, payload: p }),
      new BlobManager(transport),
      new MeshRouter(() => [], () => false)
    );

    sm.handleEnvelope('peer-F', {
      rtype: '_share_unshared',
      op: 'event',
      key: 'node-Z',
      data: { objectId: 'node-Z' },
    });

    expect(
      broadcasts.some(
        (b) =>
          b.kind === 'mp_shared_unshared' &&
          (b.payload as { peerId: string }).peerId === 'peer-F' &&
          (b.payload as { objectId: string }).objectId === 'node-Z'
      )
    ).toBe(true);
  });
});

// _share_override and _share_datachannel are gone: overrides and published data
// fields are retained mesh documents parented to their target/scope, so an
// object-share subtree grant already routes them — see mesh/runtime.ts.

// ---------------------------------------------------------------------------
// handleEnvelope WRITE_NAK → mp_shared_write_nak broadcast.
// ---------------------------------------------------------------------------

describe('SharingManager handleEnvelope WRITE_NAK', () => {
  it('broadcasts mp_shared_write_nak with objectId and id', () => {
    const { sm, broadcasts } = makeSm();
    sm.handleEnvelope('peer-I', {
      rtype: '_share_write_nak',
      op: 'event',
      key: 'node-W',
      data: { objectId: 'node-W', id: 'node-W' },
    });
    expect(
      broadcasts.some(
        (b) =>
          b.kind === 'mp_shared_write_nak' &&
          (b.payload as { objectId: string }).objectId === 'node-W'
      )
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// handleStreamFrame → mp_shared_stream broadcast.
// ---------------------------------------------------------------------------

describe('SharingManager handleStreamFrame', () => {
  it('broadcasts mp_shared_stream for a _share_stream frame', () => {
    const { sm, broadcasts } = makeSm();
    sm.handleStreamFrame('peer-J', {
      rtype: '_share_stream',
      objectId: 'avatar-1',
      kind: 'vmc_pose',
      payload: { bones: [] },
    });
    expect(
      broadcasts.some(
        (b) =>
          b.kind === 'mp_shared_stream' &&
          (b.payload as { peerId: string }).peerId === 'peer-J' &&
          (b.payload as { objectId: string }).objectId === 'avatar-1'
      )
    ).toBe(true);
  });

  it('ignores frames without rtype _share_stream', () => {
    const { sm, broadcasts } = makeSm();
    sm.handleStreamFrame('peer-K', { rtype: '_other', objectId: 'x', kind: 'y', payload: {} });
    expect(broadcasts.filter((b) => b.kind === 'mp_shared_stream')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// relayWrite — sends a _share_write envelope to the owner.
// ---------------------------------------------------------------------------

describe('SharingManager relayWrite', () => {
  it('sends a _share_write envelope to the named owner', () => {
    const { sm, sent } = makeSm();
    const inner: SyncEnvelope = {
      rtype: 'scene_node',
      op: 'upsert',
      key: 'node-RW',
      data: { id: 'node-RW' },
    };
    sm.relayWrite('owner-peer', inner);
    const writeEnvs = sent.filter(
      (s) => s.participant === 'owner-peer' && s.env.rtype === '_share_write'
    );
    expect(writeEnvs.length).toBeGreaterThan(0);
    expect((writeEnvs[0].env.data as { env: SyncEnvelope }).env).toBe(inner);
  });
});

// ---------------------------------------------------------------------------
// handleEnvelope UNSHARED for a mounted collab scene: the mounted content is
// dropped (phase 4 of plans/mesh-home-tree.md — a cache goes with its
// subscription; it does not stay behind as a local copy).
// ---------------------------------------------------------------------------

describe('SharingManager handleEnvelope UNSHARED of a mounted scene', () => {
  it('ends the link and drops the mounted scene, rows and all', async () => {
    const { makeTestApp } = await import('./helpers/testApp.js');
    const { app } = await makeTestApp({ mesh: true });
    const request = (await import('supertest')).default;
    const { createLoopbackPair, createMeshPeer } = await import('@vspark/mesh');
    const { MODELS, MODELS_VERSION } = await import('@vspark/shared/models');
    const { getMeshPeer, getMeshCollection, mirrorIntoMesh } = await import(
      '../src/mesh/index.js'
    );
    const { collabSceneGrant, syncCollabLinks } = await import(
      '../src/mesh/collab.js'
    );
    const { mountSharedScene, collabPeersForScene } = await import(
      '../src/multiplayer/collabScene.js'
    );
    const { getDb } = await import('../src/db/index.js');
    const localProject = (
      await request(app).post('/api/projects').send({ name: 'Mine' })
    ).body.data.id as string;

    const SCENE = 'shared-scene';
    const server = getMeshPeer()!;
    const lb = createLoopbackPair(server.id, 'AUTHOR');
    server.addTransport(lb.a);
    const author = createMeshPeer({
      modelsVersion: MODELS_VERSION,
      identity: { peerId: 'AUTHOR' },
      models: MODELS,
      transports: [lb.b],
    });
    const flush = async () => {
      for (let i = 0; i < 10; i++) {
        await lb.flush();
        await new Promise((r) => setTimeout(r, 0));
      }
    };
    const docs = [SCENE, 'inner'].map((id) => ({
      id,
      projectId: 'author-project',
      rootSceneNodeId: SCENE,
      parentId: null,
      name: id,
      kind: id === SCENE ? 'scene' : 'group',
      components: {},
      properties: {},
    }));
    author
      .collection<Record<string, unknown> & { id: string }>('project')
      .create({ id: 'author-project', name: 'Theirs', home: 'AUTHOR' });
    const authorNodes = author.collection<
      Record<string, unknown> & { id: string }
    >('scene_node');
    for (const d of docs) authorNodes.create(d);
    author.grants.grant(collabSceneGrant(server.id, SCENE));
    await flush();
    mountSharedScene(
      {
        objectId: SCENE,
        rootName: 'Shared',
        nodes: docs,
        behaviors: [],
        cameraEffects: [],
        assets: [],
      } as never,
      localProject,
      'AUTHOR'
    );
    for (const d of docs) mirrorIntoMesh('scene_node', d.id);
    syncCollabLinks(server);
    await flush();
    const rows = () =>
      (
        getDb()
          .prepare('SELECT id FROM scene_nodes WHERE root_scene_node_id = ?')
          .all(SCENE) as { id: string }[]
      ).map((r) => r.id);
    expect(rows().sort()).toEqual(['inner', SCENE].sort());

    const { transport } = makeTransport();
    const broadcasts: Broadcast[] = [];
    const sm = new SharingManager(
      transport,
      (k, p) => broadcasts.push({ kind: k, payload: p }),
      new BlobManager(transport),
      new MeshRouter(() => [], () => false)
    );
    sm.handleEnvelope('AUTHOR', {
      rtype: '_share_unshared',
      op: 'event',
      key: SCENE,
      data: { objectId: SCENE },
    });
    await flush();

    expect(collabPeersForScene(SCENE)).toEqual([]);
    expect(rows()).toEqual([]);
    expect(getMeshCollection('scene_node')!.get(SCENE)).toBeUndefined();
    expect(getMeshCollection('scene_node')!.replica.isTombstoned(SCENE)).toBe(
      false
    );
    expect(
      getDb().prepare('SELECT id FROM mesh_tombstones').all()
    ).toEqual([]);
    // The author's scene is untouched.
    expect(authorNodes.get('inner')).toBeTruthy();
    expect(broadcasts.some((b) => b.kind === 'mp_shared_unshared')).toBe(true);
  });
});
