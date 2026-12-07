/**
 * An unstored document (a control command) is placed in the containment index
 * by the parent it carries, so a subtree subscription receives it.
 */
import { describe, expect, it } from 'vitest';
import { createLoopbackPair } from '../src/loopback.js';
import { createMeshPeer } from '../src/peer.js';

interface Doc {
  id: string;
  parentId?: string;
  [k: string]: unknown;
}

describe('unstored documents in a subtree', () => {
  it('a control write under a subscribed subtree reaches the subscriber', async () => {
    const models = {
      node: {
        parent: (d: Doc) =>
          d.parentId ? { rtype: 'node', id: d.parentId } : null,
      },
      cmd: {
        channels: ['control'],
        parent: (d: Doc) =>
          d.parentId ? { rtype: 'node', id: d.parentId } : null,
      },
    };
    const a = createMeshPeer({
      identity: { peerId: 'A' },
      models,
      transports: [],
    });
    const b = createMeshPeer({
      identity: { peerId: 'B' },
      models,
      transports: [],
    });
    const lb = createLoopbackPair('A', 'B');
    a.addTransport(lb.a);
    b.addTransport(lb.b);
    a.collection<Doc>('node').create({ id: 'root' });
    const aCmd = a.collection<Doc>('cmd');
    const seen: string[] = [];
    b.collection<Doc>('node');
    b.collection<Doc>('cmd').observe('**', (c) => seen.push(c.id));
    a.grants.grant({
      grantee: 'B',
      entityRtype: '*',
      entityId: 'root',
      includeDescendants: true,
      pathPrefix: '',
      rights: { read: true },
    });
    const sub = b.subscribe({
      entityRtype: '*',
      entityId: 'root',
      includeDescendants: true,
      pathPrefix: '',
    });
    for (let i = 0; i < 5; i++) await lb.flush();
    await sub;
    aCmd.set(
      'inside',
      '',
      { id: 'inside', parentId: 'root' },
      { channel: 'control' }
    );
    aCmd.set('outside', '', { id: 'outside' }, { channel: 'control' });
    for (let i = 0; i < 5; i++) await lb.flush();
    expect(seen).toEqual(['inside']);
  });

  it('an addressed control write under the subtree reaches only its addressee', async () => {
    const models = {
      node: {
        parent: (d: Doc) =>
          d.parentId ? { rtype: 'node', id: d.parentId } : null,
      },
      cmd: {
        channels: ['control'],
        parent: (d: Doc) =>
          d.parentId ? { rtype: 'node', id: d.parentId } : null,
      },
    };
    const a = createMeshPeer({
      identity: { peerId: 'A' },
      models,
      transports: [],
    });
    a.collection<Doc>('node').create({ id: 'root' });
    const aCmd = a.collection<Doc>('cmd');
    const seen: Record<string, string[]> = {};
    const flushes: (() => Promise<void>)[] = [];
    const subs: Promise<unknown>[] = [];
    for (const id of ['B', 'C']) {
      const peer = createMeshPeer({
        identity: { peerId: id },
        models,
        transports: [],
      });
      const lb = createLoopbackPair('A', id);
      a.addTransport(lb.a);
      peer.addTransport(lb.b);
      flushes.push(lb.flush);
      peer.collection<Doc>('node');
      seen[id] = [];
      peer.collection<Doc>('cmd').observe('**', (c) => seen[id].push(c.id));
      a.grants.grant({
        grantee: id,
        entityRtype: '*',
        entityId: 'root',
        includeDescendants: true,
        pathPrefix: '',
        rights: { read: true },
      });
      subs.push(
        peer.subscribe({
          entityRtype: '*',
          entityId: 'root',
          includeDescendants: true,
          pathPrefix: '',
        })
      );
    }
    const flush = async () => {
      for (let i = 0; i < 5; i++) for (const f of flushes) await f();
    };
    await flush();
    await Promise.all(subs);
    aCmd.set(
      'for-b',
      '',
      { id: 'for-b', parentId: 'root' },
      { channel: 'control', to: 'B' }
    );
    await flush();
    expect(seen).toEqual({ B: ['for-b'], C: [] });
  });
});
