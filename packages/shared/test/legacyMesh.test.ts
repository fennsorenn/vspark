/** The 0.3 helpers the object-share relay and the client mesh still use. */
import { describe, expect, it } from 'vitest';
import type { Grant, Right } from '@fennsorenn/mesh';
import {
  ContainmentIndex,
  evaluateAccess,
  granteeCandidates,
  makeOffsetTracker,
  parseKey,
  subscriptionMatches,
} from '../src/legacyMesh.js';

const schema = (rtype: string) =>
  ({
    node: {
      parentField: 'parentId',
      parentTypes: ['node'],
      canBeRoot: true,
      orderField: 'order',
      scopeField: 'scene',
    },
    clip: {
      parentField: ['nodeId', 'layerId'],
      parentTypes: ['node'],
      canBeRoot: false,
    },
  })[rtype];

/** s ─ a ─ a1, s ─ b; a clip on a1; a second root r. */
function index() {
  const ix = new ContainmentIndex(schema);
  ix.upsert('node', 's', { parentId: null, order: 'B', scene: 'x' });
  ix.upsert('node', 'r', { order: 'A', scene: 'y' });
  ix.upsert('node', 'b', { parentId: 's', order: 'B' });
  ix.upsert('node', 'a', { parentId: 's', order: 'A' });
  ix.upsert('node', 'a1', { parentId: 'a' });
  ix.upsert('clip', 'c', { nodeId: null, layerId: 'a1' });
  return ix;
}

describe('ContainmentIndex', () => {
  it('knows what is held, and under what', () => {
    const ix = index();
    expect(ix.has('a')).toBe(true);
    expect(ix.byId('a')).toMatchObject({ order: 'A' });
    expect(ix.byId('nope')).toBeUndefined();
    expect(ix.rtypeOf('c')).toBe('clip');
    expect(ix.parentOf('c')).toBe('a1');
    expect(ix.parentOf('s')).toBeNull();
  });

  it('lists children and roots in order', () => {
    const ix = index();
    expect(ix.childrenOf('s')).toEqual(['a', 'b']);
    expect(ix.childrenOf('a1', 'node')).toEqual([]);
    expect(ix.childrenOf('a1', 'clip')).toEqual(['c']);
    expect(ix.roots()).toEqual(['r', 's']);
    expect(ix.roots('x')).toEqual(['s']);
    ix.upsert('node', 'a0', { parentId: 's', order: 'A' });
    expect(ix.childrenOf('s')).toEqual(['a', 'a0', 'b']);
  });

  it('follows a move and a removal', () => {
    const ix = index();
    ix.upsert('node', 'a1', { parentId: 'b' });
    expect(ix.subtree('a')).toEqual(['a']);
    expect(ix.subtree('s')).toEqual(['s', 'a', 'b', 'a1', 'c']);
    ix.remove('a1');
    ix.remove('a1');
    expect(ix.subtree('b')).toEqual(['b']);
    expect(ix.subtree('a1')).toEqual([]);
  });

  it('says what is below what, over the edge of what it holds too', () => {
    const ix = index();
    expect(ix.isDescendant('clip', 'c', 's')).toBe(true);
    expect(ix.isDescendant('node', 's', 'c')).toBe(false);
    expect(ix.isDescendant('node', 'a', 'a')).toBe(false);
    expect(ix.isDescendant('node', 's', 'server')).toBe(false);
    ix.outerParent = (id) => (id === 's' ? 'server' : undefined);
    expect(ix.isDescendant('clip', 'c', 'server')).toBe(true);
    const outer = new ContainmentIndex(schema, {
      outerParent: (id) => (id === 'tab' ? 'srv' : undefined),
    });
    expect(outer.isDescendant('home', 'tab', 'srv')).toBe(true);
  });

  it('ends on a circle', () => {
    const ix = new ContainmentIndex(schema);
    ix.upsert('node', 'x', { parentId: 'y' });
    ix.upsert('node', 'y', { parentId: 'x' });
    expect(ix.isDescendant('node', 'x', 'z')).toBe(false);
  });

  it('checks where a document may go', () => {
    const ix = index();
    const why = (t: string, id: string, p: string | null) =>
      ix.checkStructural(t, id, p).reason;
    expect(ix.checkStructural('node', 'a1', 'b')).toEqual({ ok: true });
    expect(ix.checkStructural('node', 'a1', null)).toEqual({ ok: true });
    expect(ix.checkStructural('unknown', 'u', 'zzz')).toEqual({ ok: true });
    expect(why('clip', 'c', null)).toContain('requires a parent');
    expect(why('node', 'a', 'gone')).toBe('parent does not exist');
    expect(why('node', 'a', 'c')).toContain('not allowed');
    expect(why('node', 'a', 'a1')).toBe('would create a cycle');
    expect(why('node', 'a', 'a')).toBe('would create a cycle');
  });
});

describe('grants and subscriptions of the relay', () => {
  const ix = index();
  const ok = (need: Right, target: object, rights: object, types = ['node']) =>
    evaluateAccess(
      [{ root: { rtype: 'node', id: 'a' }, types, rights } as unknown as Grant],
      { rtype: 'node', ...target } as never,
      need,
      ix.isDescendant
    );
  const all = { read: true, create: true, update: true, delete: true };

  it('cover the root and what is below it, each right for itself', () => {
    expect(ok('read', { id: 'a' }, all)).toBe(true);
    expect(ok('update', { id: 'a1' }, all)).toBe(true);
    expect(ok('read', { id: 'b' }, all)).toBe(false);
    expect(ok('read', { id: 'a' }, { update: true })).toBe(false);
    expect(ok('read', { id: 'a' }, all, ['clip'])).toBe(false);
    // The root itself isn't theirs to delete.
    expect(ok('delete', { id: 'a' }, all)).toBe(false);
    expect(ok('delete', { id: 'a1' }, all)).toBe(true);
  });

  it('let something be created only below the root', () => {
    expect(ok('create', { id: 'n', parentId: 'a' }, all)).toBe(true);
    expect(ok('create', { id: 'n', parentId: 'a1' }, all)).toBe(true);
    expect(ok('create', { id: 'n', parentId: 'b' }, all)).toBe(false);
    expect(ok('create', { id: 'n', parentId: null }, all)).toBe(false);
  });

  it('cover a tab through its server, and everyone', () => {
    expect(granteeCandidates('srv')).toEqual(['srv', '*']);
    expect(granteeCandidates('srv#tab')).toEqual(['srv#tab', 'srv', '*']);
  });

  it('match a subscription by type and root', () => {
    const at = (sub: object, rtype: string, id: string) =>
      subscriptionMatches(sub as never, rtype, id, ix.isDescendant);
    const root = { rtype: 'node', id: 'a' };
    expect(at({ types: ['node'] }, 'node', 'r')).toBe(true);
    expect(at({ types: ['node'] }, 'clip', 'c')).toBe(false);
    expect(at({ types: ['node'], root }, 'node', 'a')).toBe(true);
    expect(at({ types: ['node'], root }, 'node', 'a1')).toBe(true);
    expect(at({ types: ['node'], root }, 'node', 'b')).toBe(false);
  });
});

describe('small helpers', () => {
  it('split a key', () => {
    expect(parseKey('node')).toEqual({ rtype: 'node', id: '' });
    expect(parseKey('node:a')).toEqual({ rtype: 'node', id: 'a' });
    expect(parseKey('node:a:x:y')).toEqual({
      rtype: 'node',
      id: 'a',
      subPath: 'x:y',
    });
  });

  it('estimate the other clock, smoothed', () => {
    const t = makeOffsetTracker(0.5);
    expect(t.offset()).toBe(0);
    t.observe(0, 1050, 100);
    expect(t.offset()).toBe(1000);
    t.observe(0, 1250, 100);
    expect(t.offset()).toBe(1100);
    const d = makeOffsetTracker();
    d.observe(0, 10, 0);
    d.observe(0, 20, 0);
    expect(d.offset()).toBeCloseTo(12);
  });
});
