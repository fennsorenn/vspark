/**
 * Server status and plugin catalog documents in the mesh tree (plan:
 * dev-notes/plans/mesh-home-tree.md, phase 1): a status about no document and
 * every catalog document carry `home` and hang off this server's home; a
 * status about a document hangs off that document and carries no `home`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { MODELS, typedCollection } from '@vspark/shared/models';
import { createMeshPeer, type MeshPeer } from '@fennsorenn/mesh';
import type { PluginCatalogDoc, PluginHostStatus } from '@vspark/shared/types';
import {
  initServerStatus,
  publishStatus,
  resetServerStatus,
  statusCollection,
} from '../src/mesh/status.js';
import {
  initMeshPluginCatalog,
  pluginCatalogCollection,
  publishCatalog,
  resetMeshPluginCatalog,
} from '../src/mesh/pluginCatalog.js';
import { seedBehavior } from './helpers/mesh.js';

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
    expect(doc.home).toBe('srv');
    expect(doc.of).toBeNull();
    expect(peer.tree.parentOf('hotkeys:main')?.id).toBe('srv');
  });

  it('a status that later names a document drops its home and moves under it', () => {
    seedBehavior(peer, 'b1', 'n1');
    publishStatus('tracking', 'b1', { connected: false });
    expect(statusCollection()!.get('tracking:b1')!.home).toBe('srv');

    publishStatus(
      'tracking',
      'b1',
      { connected: true },
      { rtype: 'behavior', id: 'b1' }
    );
    const doc = statusCollection()!.get('tracking:b1')!;
    expect(doc.home).toBeUndefined();
    expect(doc.of).toEqual({ rtype: 'behavior', id: 'b1' });
    expect(doc.connected).toBe(true);

    // A later update without `of` keeps the earlier `of`, and no home.
    publishStatus('tracking', 'b1', { connected: false });
    expect(statusCollection()!.get('tracking:b1')!.home).toBeUndefined();
    expect(statusCollection()!.get('tracking:b1')!.of).toEqual({
      rtype: 'behavior',
      id: 'b1',
    });
  });
});

describe('plugin_catalog in the tree', () => {
  it('stamps home on every catalog document and hangs it off the server home', () => {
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
    } as unknown as Omit<PluginCatalogDoc, 'home'>;
    publishCatalog([doc], {} as PluginHostStatus);
    expect(pluginCatalogCollection()!.get('demo')!.home).toBe('srv');
    expect(peer.tree.parentOf('demo')?.id).toBe('srv');
    // The host status rides along as a home-level server status.
    expect(statusCollection()!.get('plugins:main')!.home).toBe('srv');
  });
});
