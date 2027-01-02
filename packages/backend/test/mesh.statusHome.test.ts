/**
 * Server status and plugin catalog documents in the mesh tree (plan:
 * dev-notes/plans/mesh-home-tree.md, phase 1): a status about no document and
 * every catalog document carry `home` and hang off this server's home; a
 * status about a document hangs off that document and carries no `home`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { MODELS, typedCollection } from '@vspark/shared/models';
import { createMeshPeer, type MeshPeer, parentOf } from '@fennsorenn/mesh';
import type { PluginCatalogDoc, PluginHostStatus } from '@vspark/shared/types';
import {
  initServerStatus,
  publishStatus,
  resetServerStatus,
  statusCollection,
} from '../src/mesh/status.js';
import {
  initMeshPluginCatalog,
  publishCatalog,
  resetMeshPluginCatalog,
} from '../src/mesh/pluginCatalog.js';
import { removeTree, seedBehavior } from './helpers/mesh.js';

let peer: MeshPeer;

beforeEach(() => {
  resetServerStatus();
  resetMeshPluginCatalog();
  peer = createMeshPeer({
    identity: { peerId: 'srv' },
    models: MODELS,
    transports: [],
  });
  initServerStatus(peer);
  initMeshPluginCatalog(peer);
});

describe('server_status in the tree', () => {
  it('a status about no document hangs off the server home', () => {
    publishStatus('hotkeys', 'main', { state: 'ok' });
    const doc = statusCollection()!.get('hotkeys:main')!;
    expect(parentOf(doc)).toEqual({ rtype: 'home', id: 'srv' });
    expect(peer.tree.parentOf('hotkeys:main')?.id).toBe('srv');
  });

  it('a status that later names a document moves under it', () => {
    seedBehavior(peer, 'b1', 'n1');
    publishStatus('tracking', 'b1', { connected: false });
    expect(parentOf(statusCollection()!.get('tracking:b1')!)?.id).toBe('srv');

    publishStatus(
      'tracking',
      'b1',
      { connected: true },
      { rtype: 'behavior', id: 'b1' }
    );
    const doc = statusCollection()!.get('tracking:b1')!;
    expect(parentOf(doc)).toEqual({ rtype: 'behavior', id: 'b1' });
    expect(doc.connected).toBe(true);

    // A later update without `of` leaves it there.
    publishStatus('tracking', 'b1', { connected: false });
    expect(parentOf(statusCollection()!.get('tracking:b1')!)).toEqual({
      rtype: 'behavior',
      id: 'b1',
    });
  });
});

describe('a status about a document', () => {
  it('goes with the document, and with whatever that hangs off', () => {
    const of = { rtype: 'behavior', id: 'b1' };
    seedBehavior(peer, 'b1', 'n1');
    publishStatus('hotkeys', 'main', { state: 'ok' });
    publishStatus('tracking', 'b1', { connected: true }, of);
    removeTree(peer, 'b1');
    expect(statusCollection()!.get('tracking:b1')).toBeUndefined();

    seedBehavior(peer, 'b2', 'n2');
    publishStatus('emotion', 'b2', { holding: true }, { ...of, id: 'b2' });
    removeTree(peer, 'n2');
    expect(statusCollection()!.get('emotion:b2')).toBeUndefined();
    // A status about no document stays.
    expect(statusCollection()!.get('hotkeys:main')).toBeDefined();
  });
});

describe('plugin_catalog in the tree', () => {
  it('hangs every catalog document off the server home', () => {
    const doc = {
      id: 'demo',
      pluginId: 'demo',
      name: { en: 'Demo' },
      description: { en: '' },
      author: '',
      homepage: null,
      tags: [],
      network: [],
      registry: null,
      versions: [],
    } as unknown as PluginCatalogDoc;
    publishCatalog([doc], {} as PluginHostStatus);
    expect(peer.tree.parentOf('demo')?.id).toBe('srv');
    // The host status rides along as a home-level server status.
    expect(parentOf(statusCollection()!.get('plugins:main')!)?.id).toBe('srv');
  });
});
