/** vspark's legacy envelope bus (shared/sync.ts). The mesh model it builds on
 *  is tested in @fennsorenn/mesh. */
import { describe, it, expect } from 'vitest';
import {
  type Grant,
  type HLC,
  type IsDescendant,
  type Subscription,
} from '@fennsorenn/mesh';
import { compareHLC } from '@fennsorenn/mesh/integration';
import {
  makeHlcClock,
  keyMatches,
  grantCoversSubscription,
  SubscriptionHub,
} from '../src/sync.js';

describe('makeHlcClock', () => {
  it('is strictly monotonic even within one millisecond', () => {
    const clock = makeHlcClock('peer1');
    const a = clock();
    const b = clock();
    const c = clock();
    expect(compareHLC(b, a)).toBeGreaterThan(0);
    expect(compareHLC(c, b)).toBeGreaterThan(0);
    expect(a.n).toBe('peer1');
  });
});

describe('keyMatches', () => {
  it('keyMatches: wildcards, exact, and boundary safety', () => {
    expect(keyMatches('anything', '')).toBe(true);
    expect(keyMatches('anything', '**')).toBe(true);
    expect(keyMatches('scene_node:ab', 'scene_node:ab')).toBe(true);
    expect(keyMatches('scene_node:ab:position.x', 'scene_node:ab')).toBe(true);
    expect(keyMatches('scene_node:ab.foo', 'scene_node:ab')).toBe(true);
    // boundary: prefix must not bleed across id chars
    expect(keyMatches('scene_node:abc', 'scene_node:ab')).toBe(false);
    expect(keyMatches('scene_node:ab', 'scene_node:*')).toBe(true);
  });
});

describe('subscriptions', () => {
  const parents: Record<string, string> = { S: 'H', N: 'S' };
  const isDesc: IsDescendant = (_rt, child, anc) => {
    for (let cur = parents[child]; cur; cur = parents[cur])
      if (cur === anc) return true;
    return false;
  };
  const grant = (over: Partial<Grant> = {}): Grant => ({
    id: 'g',
    issuer: 'srv',
    grantee: 'peer',
    root: { rtype: 'scene_node', id: 'S' },
    types: ['scene_node'],
    rights: { read: true },
    ...over,
  });

  it('grantCoversSubscription: read, types subset, root at or below', () => {
    const sub = (id: string, types = ['scene_node']): Subscription => ({
      types,
      root: { rtype: 'scene_node', id },
    });
    expect(grantCoversSubscription(grant(), sub('S'), isDesc)).toBe(true);
    expect(grantCoversSubscription(grant(), sub('N'), isDesc)).toBe(true);
    expect(grantCoversSubscription(grant(), sub('H'), isDesc)).toBe(false);
    expect(
      grantCoversSubscription(
        grant(),
        sub('S', ['scene_node', 'logic']),
        isDesc
      )
    ).toBe(false);
    expect(
      grantCoversSubscription(
        grant({ rights: { update: true } }),
        sub('S'),
        isDesc
      )
    ).toBe(false);
    // Without a root a subscription is never fully covered.
    expect(
      grantCoversSubscription(grant(), { types: ['scene_node'] }, isDesc)
    ).toBe(false);
  });
});

describe('SubscriptionHub', () => {
  const noDesc: IsDescendant = () => false;
  const readAt = (id: string): Grant => ({
    id: 'g-' + id,
    issuer: 'srv',
    grantee: 'peer',
    root: { rtype: 'scene_node', id },
    types: ['scene_node'],
    rights: { read: true },
  });
  const sub = (id: string): Subscription => ({
    types: ['scene_node'],
    root: { rtype: 'scene_node', id },
  });

  it('admits covered subscriptions, rejects uncovered, routes by interest', () => {
    let grants: Grant[] = [readAt('a'), readAt('b')];
    const hub = new SubscriptionHub(() => grants, noDesc);

    expect(hub.subscribe('p1', sub('a'))).toBe(true);
    expect(hub.subscribe('p1', sub('a'))).toBe(true); // idempotent (no dup)
    expect(hub.subscriptionsOf('p1')).toHaveLength(1);

    // No grants → rejected.
    grants = [];
    expect(hub.subscribe('p2', sub('b'))).toBe(false);
    grants = [readAt('a'), readAt('b')];

    hub.subscribe('p2', sub('b'));
    expect(hub.route('scene_node:a:position.x')).toEqual(['p1']);
    expect(hub.route('scene_node:b')).toEqual(['p2']);
    expect(hub.route('scene_node:zzz')).toEqual([]);
    expect(hub.participants().sort()).toEqual(['p1', 'p2']);
  });

  it('unsubscribe and removeParticipant prune state', () => {
    const hub = new SubscriptionHub(() => [readAt('a'), readAt('b')], noDesc);
    hub.subscribe('p1', sub('a'));
    hub.subscribe('p1', sub('b'));
    hub.unsubscribe('p1', sub('a'));
    expect(hub.subscriptionsOf('p1').map((s) => s.root?.id)).toEqual(['b']);
    hub.unsubscribe('p1', sub('b'));
    expect(hub.participants()).toEqual([]);
    hub.unsubscribe('ghost', sub('x')); // no-op
    hub.subscribe('p3', sub('a'));
    hub.removeParticipant('p3');
    expect(hub.participants()).toEqual([]);
  });

  it('revalidate evicts subscriptions whose covering grant was revoked', () => {
    let grants: Grant[] = [readAt('a')];
    const hub = new SubscriptionHub(() => grants, noDesc);
    hub.subscribe('p1', sub('a'));
    expect(hub.revalidate('p1')).toEqual([]); // still covered
    grants = []; // revoke
    const dropped = hub.revalidate('p1');
    expect(dropped).toHaveLength(1);
    expect(hub.participants()).toEqual([]);
    expect(hub.revalidate('nobody')).toEqual([]);
  });
});

describe('SubscriptionHub: telling subscriptions apart', () => {
  const grants: Grant[] = [
    {
      id: 'g',
      issuer: 'srv',
      grantee: 'peer',
      root: { rtype: 'scene_node', id: 'a' },
      types: ['scene_node', 'logic'],
      rights: { read: true },
    },
  ];
  const at = (types: string[], root?: string): Subscription => ({
    types,
    ...(root ? { root: { rtype: 'scene_node', id: root } } : {}),
  });

  it('keeps subscriptions that differ in types or root as separate entries', () => {
    const hub = new SubscriptionHub(
      () => grants,
      () => false
    );
    hub.subscribe('p', at(['scene_node'], 'a'));
    hub.subscribe('p', at(['scene_node', 'logic'], 'a')); // more types
    hub.subscribe('p', at(['logic'], 'a')); // same count, other type
    expect(hub.subscriptionsOf('p')).toHaveLength(3);
    // Unsubscribing a rootless one matches none of the rooted ones.
    hub.unsubscribe('p', at(['scene_node']));
    expect(hub.subscriptionsOf('p')).toHaveLength(3);
    hub.unsubscribe('p', at(['logic'], 'a'));
    expect(hub.subscriptionsOf('p')).toHaveLength(2);
  });

  it('keyMatches treats * and a trailing .* as "this segment and below"', () => {
    expect(keyMatches('anything', '*')).toBe(true);
    expect(keyMatches('scene_node:ab:x', 'scene_node:ab.*')).toBe(true);
    expect(keyMatches('scene_node', 'scene_node:**')).toBe(true);
  });
});
