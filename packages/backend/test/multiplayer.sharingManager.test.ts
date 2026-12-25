/**
 * SharingManager — protocol + routing logic.
 *
 * SharingManager is injected with a MeshTransport, a broadcast function,
 * a BlobManager, and a MeshRouter, all of which are replaced with lightweight
 * fakes/stubs. No DB, no sockets, no live mesh peer.
 *
 * Covered:
 *  - onPeerDisconnected
 *  - subscribe / unsubscribe (envelope sent; router.subscribe admission)
 *  - notifyUnshared (UNSHARED envelope sent)
 *  - revokeUnauthorized (evicts denied subscriptions + sends UNSHARED)
 *  - handleEnvelope ADVERTISE (an older peer's offer list) → ignored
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
import type { Grant } from '@fennsorenn/mesh';
import type { SyncEnvelope } from '@vspark/shared/sync';
import type { MeshTransport } from '../src/multiplayer/transport.js';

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
  return new MeshRouter(
    () => grants,
    () => false
  );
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
// onPeerDisconnected.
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
});

// ---------------------------------------------------------------------------
// subscribe / unsubscribe envelope.
// ---------------------------------------------------------------------------

describe('SharingManager subscribe / unsubscribe', () => {
  it('subscribe sends a _share_subscribe envelope to the peer', () => {
    const { sm, sent } = makeSm();
    sm.subscribe('peer-C', 'node-X');
    expect(
      sent.some(
        (s) => s.participant === 'peer-C' && s.env.rtype === '_share_subscribe'
      )
    ).toBe(true);
  });

  it('unsubscribe sends a _share_unsubscribe envelope to the peer', () => {
    const { sm, sent } = makeSm();
    sm.unsubscribe('peer-C', 'node-X');
    expect(
      sent.some(
        (s) =>
          s.participant === 'peer-C' && s.env.rtype === '_share_unsubscribe'
      )
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// notifyUnshared.
// ---------------------------------------------------------------------------

describe('SharingManager notifyUnshared', () => {
  it('sends a _share_unshared envelope', () => {
    const { sm, sent } = makeSm();
    sm.notifyUnshared('peer-D', 'node-Y');
    const unsharedEnvs = sent.filter(
      (s) => s.participant === 'peer-D' && s.env.rtype === '_share_unshared'
    );
    expect(unsharedEnvs.length).toBeGreaterThan(0);
    expect((unsharedEnvs[0].env.data as Record<string, unknown>).objectId).toBe(
      'node-Y'
    );
  });
});

// ---------------------------------------------------------------------------
// handleEnvelope ADVERTISE: offers are mesh grants now (share documents).
// ---------------------------------------------------------------------------

describe('SharingManager handleEnvelope ADVERTISE', () => {
  it("ignores an older peer's advertise: nothing reaches the tabs", () => {
    const { sm, broadcasts, sent } = makeSm();
    sm.handleEnvelope('peer-E', {
      rtype: '_share_advertise',
      op: 'event',
      key: '',
      data: { shares: [{ objectId: 'obj-A', shareKind: 'object' }] },
    });
    expect(broadcasts).toEqual([]);
    expect(sent).toEqual([]);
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
      new MeshRouter(
        () => [],
        () => false
      )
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
    sm.handleStreamFrame('peer-K', {
      rtype: '_other',
      objectId: 'x',
      kind: 'y',
      payload: {},
    });
    expect(
      broadcasts.filter((b) => b.kind === 'mp_shared_stream')
    ).toHaveLength(0);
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
// handleEnvelope UNSHARED: relayed to the tabs. The document plane follows
// the owner's revoked mesh grants (the share document and the cached copy go,
// mesh.mounts.test.ts), so the legacy message touches nothing else.
// ---------------------------------------------------------------------------

describe('SharingManager handleEnvelope UNSHARED', () => {
  it('relays mp_shared_unshared and sends nothing back', () => {
    const { sm, sent, broadcasts } = makeSm();
    sm.handleEnvelope('AUTHOR', {
      rtype: '_share_unshared',
      op: 'event',
      key: 'shared-scene',
      data: { objectId: 'shared-scene' },
    });
    expect(
      broadcasts.some(
        (b) =>
          b.kind === 'mp_shared_unshared' &&
          (b.payload as { objectId: string }).objectId === 'shared-scene'
      )
    ).toBe(true);
    expect(sent).toEqual([]);
  });
});
