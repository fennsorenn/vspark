import { describe, it, expect } from 'vitest';
import {
  compareHLC,
  makeHlcClock,
  makeClientParticipantId,
  isClientParticipant,
  participantServer,
  estimateClockOffset,
  makeOffsetTracker,
  localizeAnchor,
  makeKey,
  parseKey,
  keyMatches,
  grantAllows,
  grantNarrows,
  evaluateAccess,
  granteeCandidates,
  grantCoversSubscription,
  subscriptionMatches,
  SubscriptionHub,
  randomUUID,
  shareIdFor,
  type HLC,
  type Grant,
  type Subscription,
  type IsDescendant,
} from '../src/sync.js';

describe('HLC', () => {
  const hlc = (t: number, c: number, n: string): HLC => ({ t, c, n });

  it('orders by time, then counter, then peer id', () => {
    expect(compareHLC(hlc(2, 0, 'a'), hlc(1, 9, 'a'))).toBeGreaterThan(0);
    expect(compareHLC(hlc(1, 0, 'a'), hlc(1, 5, 'a'))).toBeLessThan(0);
    expect(compareHLC(hlc(1, 0, 'a'), hlc(1, 0, 'b'))).toBeLessThan(0);
    expect(compareHLC(hlc(1, 0, 'a'), hlc(1, 0, 'a'))).toBe(0);
  });

  it('makeHlcClock is strictly monotonic even within one millisecond', () => {
    const clock = makeHlcClock('peer1');
    const a = clock();
    const b = clock();
    const c = clock();
    expect(compareHLC(b, a)).toBeGreaterThan(0);
    expect(compareHLC(c, b)).toBeGreaterThan(0);
    expect(a.n).toBe('peer1');
  });
});

describe('participants', () => {
  it('mints + recognises client participant ids', () => {
    const id = makeClientParticipantId('srv', 'uuid-1');
    expect(id).toBe('srv#uuid-1');
    expect(isClientParticipant(id)).toBe(true);
    expect(isClientParticipant('srv')).toBe(false);
    expect(participantServer(id)).toBe('srv');
    expect(participantServer('srv')).toBe('srv');
  });
});

describe('clock offset', () => {
  it('estimates offset assuming symmetric latency', () => {
    // sent@100, recv@200 (midpoint 150); remote sampled 1150 → offset 1000.
    expect(estimateClockOffset(100, 1150, 200)).toBe(1000);
  });

  it('offset tracker seeds then EMA-smooths', () => {
    const tr = makeOffsetTracker(0.5);
    expect(tr.offset()).toBe(0);
    tr.observe(0, 1000, 0); // sample = 1000 → seed
    expect(tr.offset()).toBe(1000);
    tr.observe(0, 2000, 0); // sample = 2000 → 1000 + 0.5*(2000-1000)=1500
    expect(tr.offset()).toBe(1500);
  });

  it('localizeAnchor subtracts the offset', () => {
    expect(localizeAnchor(5000, 1000)).toBe(4000);
  });
});

describe('addressing', () => {
  it('makeKey / parseKey round-trip with and without subPath', () => {
    expect(makeKey('scene_node', 'abc')).toBe('scene_node:abc');
    expect(makeKey('scene_node', 'abc', 'position.x')).toBe(
      'scene_node:abc:position.x'
    );
    expect(parseKey('scene_node:abc')).toEqual({
      rtype: 'scene_node',
      id: 'abc',
    });
    expect(parseKey('scene_node:abc:position.x')).toEqual({
      rtype: 'scene_node',
      id: 'abc',
      subPath: 'position.x',
    });
    expect(parseKey('bareword')).toEqual({ rtype: 'bareword', id: '' });
  });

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

describe('grants', () => {
  // Tree: home H ⊃ scene S ⊃ node N ⊃ behavior B; X sits elsewhere.
  const parents: Record<string, string> = { S: 'H', N: 'S', B: 'N' };
  const isDesc: IsDescendant = (_rt, child, anc) => {
    for (let cur = parents[child]; cur; cur = parents[cur])
      if (cur === anc) return true;
    return false;
  };
  const grant = (over: Partial<Grant> = {}): Grant => ({
    id: 'g1',
    issuer: 'srv',
    grantee: 'peer',
    root: { rtype: 'scene_node', id: 'S' },
    types: ['scene_node', 'behavior'],
    rights: { read: true },
    ...over,
  });
  const at = (id: string, rtype = 'scene_node') => ({ rtype, id });
  const RUCD = { read: true, update: true, create: true, delete: true };

  it('read and update cover the root and below', () => {
    const g = grant({ rights: { read: true, update: true } });
    for (const need of ['read', 'update'] as const) {
      expect(grantAllows(g, at('S'), need, isDesc)).toBe(true);
      expect(grantAllows(g, at('N'), need, isDesc)).toBe(true);
      expect(grantAllows(g, at('B', 'behavior'), need, isDesc)).toBe(true);
      expect(grantAllows(g, at('H'), need, isDesc)).toBe(false);
      expect(grantAllows(g, at('X'), need, isDesc)).toBe(false);
    }
  });

  it('create covers below the root (a placed new document), never the root', () => {
    const g = grant({ rights: RUCD });
    expect(grantAllows(g, at('N'), 'create', isDesc)).toBe(true);
    expect(grantAllows(g, at('S'), 'create', isDesc)).toBe(false);
    expect(grantAllows(g, at('X'), 'create', isDesc)).toBe(false);
  });

  it('create with a parentId: children of the root and below', () => {
    const g = grant({ rights: RUCD });
    const child = (parentId: string | null) => ({
      rtype: 'scene_node',
      id: 'new',
      parentId,
    });
    expect(grantAllows(g, child('S'), 'create', isDesc)).toBe(true);
    expect(grantAllows(g, child('N'), 'create', isDesc)).toBe(true);
    expect(grantAllows(g, child('H'), 'create', isDesc)).toBe(false);
    expect(grantAllows(g, child(null), 'create', isDesc)).toBe(false);
  });

  it('delete covers below the root, never the root', () => {
    const g = grant({ rights: RUCD });
    expect(grantAllows(g, at('N'), 'delete', isDesc)).toBe(true);
    expect(grantAllows(g, at('B', 'behavior'), 'delete', isDesc)).toBe(true);
    expect(grantAllows(g, at('S'), 'delete', isDesc)).toBe(false);
  });

  it('the types list filters, the root included', () => {
    const g = grant({ types: ['behavior'], rights: RUCD });
    expect(grantAllows(g, at('S'), 'read', isDesc)).toBe(false);
    expect(grantAllows(g, at('N'), 'update', isDesc)).toBe(false);
    expect(grantAllows(g, at('B', 'behavior'), 'update', isDesc)).toBe(true);
    // A missing right never passes.
    expect(grantAllows(grant(), at('N'), 'update', isDesc)).toBe(false);
  });

  it('a document sharing the root id counts as at the root', () => {
    const g = grant({ types: ['node_stream'], rights: RUCD });
    expect(grantAllows(g, at('S', 'node_stream'), 'read', isDesc)).toBe(true);
    expect(grantAllows(g, at('S', 'node_stream'), 'update', isDesc)).toBe(true);
    expect(grantAllows(g, at('S', 'node_stream'), 'delete', isDesc)).toBe(
      false
    );
  });

  it('evaluateAccess unions grants', () => {
    const grants = [
      grant({ rights: { read: true } }),
      grant({ id: 'g2', root: at('N'), rights: { update: true } }),
    ];
    expect(evaluateAccess(grants, at('B', 'behavior'), 'update', isDesc)).toBe(
      true
    );
    expect(evaluateAccess(grants, at('S'), 'update', isDesc)).toBe(false);
    expect(evaluateAccess(grants, at('S'), 'read', isDesc)).toBe(true);
  });

  it("granteeCandidates: self for servers, +server for clients, and '*'", () => {
    expect(granteeCandidates('srv')).toEqual(['srv', '*']);
    expect(granteeCandidates('srv#tab')).toEqual(['srv#tab', 'srv', '*']);
  });

  it('grantNarrows: names the parent, root at or below, subsets', () => {
    const parent = grant({ id: 'p', rights: { read: true, update: true } });
    const child = (over: Partial<Grant>): Grant =>
      grant({
        id: 'c',
        issuer: 'peer',
        grantee: 'peer',
        narrows: 'p',
        ...over,
      });
    expect(grantNarrows(child({}), parent, isDesc)).toBe(true);
    expect(grantNarrows(child({ root: at('N') }), parent, isDesc)).toBe(true);
    expect(grantNarrows(child({ types: ['behavior'] }), parent, isDesc)).toBe(
      true
    );
    // Wrong parent id, a root above or beside, more types, more rights.
    expect(grantNarrows(child({ narrows: 'q' }), parent, isDesc)).toBe(false);
    expect(grantNarrows(child({ root: at('H') }), parent, isDesc)).toBe(false);
    expect(grantNarrows(child({ root: at('X') }), parent, isDesc)).toBe(false);
    expect(
      grantNarrows(child({ types: ['scene_node', 'logic'] }), parent, isDesc)
    ).toBe(false);
    expect(
      grantNarrows(
        child({ rights: { read: true, delete: true } }),
        parent,
        isDesc
      )
    ).toBe(false);
    // A right set to false is no right.
    expect(
      grantNarrows(
        child({ rights: { read: true, delete: false } }),
        parent,
        isDesc
      )
    ).toBe(true);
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

  it('subscriptionMatches: types, and the root and below when given', () => {
    const all: Subscription = { types: ['scene_node'] };
    expect(subscriptionMatches(all, 'scene_node', 'X', isDesc)).toBe(true);
    expect(subscriptionMatches(all, 'behavior', 'X', isDesc)).toBe(false);
    const rooted: Subscription = {
      types: ['scene_node'],
      root: { rtype: 'scene_node', id: 'S' },
    };
    expect(subscriptionMatches(rooted, 'scene_node', 'S', isDesc)).toBe(true);
    expect(subscriptionMatches(rooted, 'scene_node', 'N', isDesc)).toBe(true);
    expect(subscriptionMatches(rooted, 'scene_node', 'H', isDesc)).toBe(false);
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

describe('randomUUID', () => {
  const V4 =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  it('returns a well-formed v4 UUID', () => {
    expect(randomUUID()).toMatch(V4);
  });

  it('is unique across calls', () => {
    const set = new Set(Array.from({ length: 1000 }, () => randomUUID()));
    expect(set.size).toBe(1000);
  });

  it('falls back to getRandomValues when crypto.randomUUID is absent (non-secure context)', () => {
    const real = globalThis.crypto;
    // Simulate a plain-HTTP LAN origin: getRandomValues present, randomUUID not.
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: { getRandomValues: real.getRandomValues.bind(real) },
    });
    try {
      expect(randomUUID()).toMatch(V4);
    } finally {
      Object.defineProperty(globalThis, 'crypto', {
        configurable: true,
        value: real,
      });
    }
  });
});

describe('shareIdFor', () => {
  it('is one id per (home, root)', () => {
    expect(shareIdFor('A', 's')).toBe('share:A:s');
    expect(shareIdFor('A', 's')).not.toBe(shareIdFor('B', 's'));
  });
});
