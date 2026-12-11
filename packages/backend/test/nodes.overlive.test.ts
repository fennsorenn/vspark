import { describe, it, expect } from 'vitest';
import { loneNode, pullValue } from './helpers/nodeHarness.js';

/**
 * Overlive event nodes share a shape: an `@eventIn('event')` handler maps the
 * incoming provider payload's `.data` onto node state (applying any config
 * filters) and re-emits a bare `event` trigger. An `undefined` payload (the
 * external "probe" path) emits without touching state. Outputs read from state.
 */

describe('overlive_follow', () => {
  it('maps username/displayName from the payload', () => {
    const n = loneNode('overlive_follow');
    n.deliver('event', { data: { username: 'alice', displayName: 'Alice' } });
    expect(n.state()).toEqual({ username: 'alice', displayName: 'Alice' });
  });

  it('an undefined payload emits without setting state', () => {
    const n = loneNode('overlive_follow');
    n.deliver('event', undefined);
    expect(n.state()).toBeUndefined();
  });
});

describe('overlive_redemption', () => {
  const bits = {
    data: {
      username: 'bob',
      displayName: 'Bob',
      message: 'gg',
      currency: { kind: 'bits', amount: 100 },
    },
  };

  it('maps a bits redemption', () => {
    const n = loneNode('overlive_redemption');
    n.deliver('event', bits);
    expect(n.state()).toMatchObject({
      username: 'bob',
      currencyKind: 'bits',
      amount: 100,
      message: 'gg',
      rewardTitle: '',
      rewardId: '',
    });
  });

  it('filters by currencyKind — a non-matching kind is dropped', () => {
    const n = loneNode('overlive_redemption', { currencyKind: 'tip' });
    n.deliver('event', bits);
    expect(n.state()).toBeUndefined();
  });

  it('maps channel_points incl. reward fields and honours the rewardId filter', () => {
    const cp = {
      data: {
        username: 'cara',
        displayName: 'Cara',
        currency: {
          kind: 'channel_points',
          amount: 1,
          rewardTitle: 'Hydrate',
          rewardId: 'rw1',
        },
      },
    };
    const match = loneNode('overlive_redemption', {
      currencyKind: 'channel_points',
      rewardId: 'rw1',
    });
    match.deliver('event', cp);
    expect(match.state()).toMatchObject({ rewardTitle: 'Hydrate', rewardId: 'rw1' });

    const mismatch = loneNode('overlive_redemption', { rewardId: 'other' });
    mismatch.deliver('event', cp);
    expect(mismatch.state()).toBeUndefined();
  });

  it('exposes the redemption id (channel points only) and every output as `data`', () => {
    const cp = {
      id: 'red-9',
      data: {
        username: 'cara',
        displayName: 'Cara',
        message: 'hi',
        currency: { kind: 'channel_points', amount: 5, rewardTitle: 'Hydrate', rewardId: 'rw1' },
      },
    };
    const n = loneNode('overlive_redemption');
    n.deliver('event', cp);
    expect(n.state()).toMatchObject({ redemptionId: 'red-9' });
    expect(pullValue('overlive_redemption', 'redemptionId', {}, n.state())).toBe('red-9');
    expect(pullValue('overlive_redemption', 'data', {}, n.state())).toEqual(n.state());

    const b = loneNode('overlive_redemption');
    b.deliver('event', { ...bits, id: 'evt-1' });
    expect(b.state()).toMatchObject({ redemptionId: '' });
  });
});

describe('overlive_chat_command', () => {
  const cmd = {
    data: {
      username: 'dan',
      displayName: 'Dan',
      command: 'Dance',
      args: ['fast', 'now'],
      text: '!dance fast now',
      isMod: true,
      isSub: false,
      isBroadcaster: false,
    },
  };

  it('maps the command, space-joining args', () => {
    const n = loneNode('overlive_chat_command');
    n.deliver('event', cmd);
    expect(n.state()).toMatchObject({ command: 'Dance', args: 'fast now', isMod: true });
  });

  it('filters case-insensitively by command name', () => {
    const match = loneNode('overlive_chat_command', { command: 'dance' });
    match.deliver('event', cmd);
    expect(match.state()).toMatchObject({ command: 'Dance' });

    const mismatch = loneNode('overlive_chat_command', { command: 'jump' });
    mismatch.deliver('event', cmd);
    expect(mismatch.state()).toBeUndefined();
  });
});

describe('overlive_subscription filters', () => {
  const sub = (over: Record<string, unknown> = {}) => ({
    data: {
      username: 'dee',
      displayName: 'Dee',
      tier: 'tier1',
      months: 7,
      streak: 4,
      isFirst: false,
      isResub: true,
      isGift: false,
      ...over,
    },
  });

  it('keeps new vs resub apart', () => {
    const resubOnly = loneNode('overlive_subscription', { resub: 'resub' });
    resubOnly.deliver('event', sub({ isResub: false, months: 1 }));
    expect(resubOnly.state()).toBeUndefined();
    resubOnly.deliver('event', sub());
    expect(resubOnly.state()).toMatchObject({ months: 7, streak: 4 });

    const newOnly = loneNode('overlive_subscription', { resub: 'new' });
    newOnly.deliver('event', sub());
    expect(newOnly.state()).toBeUndefined();
  });

  it('honours a minimum number of months', () => {
    const n = loneNode('overlive_subscription', { minMonths: 12 });
    n.deliver('event', sub());
    expect(n.state()).toBeUndefined();
    n.deliver('event', sub({ months: 12 }));
    expect(n.state()).toMatchObject({ months: 12 });
  });

  it('drops gifted subs when set to "not gifted", and reports the gifter', () => {
    const notGifted = loneNode('overlive_subscription', { isGift: 'false' });
    notGifted.deliver(
      'event',
      sub({ isGift: true, gifter: { username: 'g', displayName: 'Gus' } })
    );
    expect(notGifted.state()).toBeUndefined();

    const any = loneNode('overlive_subscription');
    any.deliver(
      'event',
      sub({ isGift: true, gifter: { username: 'g', displayName: 'Gus' } })
    );
    expect(any.state()).toMatchObject({ gifterDisplayName: 'Gus' });
  });
});

describe('overlive_gift_bomb filters', () => {
  const gift = (count: number, tier = 'tier1') => ({
    data: {
      gifter: { username: 'g', displayName: 'Gus' },
      count,
      tier,
      anonymous: false,
    },
  });

  it('tells single gifts from gift bombs', () => {
    const single = loneNode('overlive_gift_bomb', { size: 'single' });
    single.deliver('event', gift(5));
    expect(single.state()).toBeUndefined();
    single.deliver('event', gift(1));
    expect(single.state()).toMatchObject({ count: 1 });

    const bomb = loneNode('overlive_gift_bomb', { size: 'multiple' });
    bomb.deliver('event', gift(1));
    expect(bomb.state()).toBeUndefined();
    bomb.deliver('event', gift(5));
    expect(bomb.state()).toMatchObject({ count: 5 });
  });

  it('honours a minimum count and tier', () => {
    const n = loneNode('overlive_gift_bomb', { minCount: 10, tier: 'tier3' });
    n.deliver('event', gift(20, 'tier1'));
    expect(n.state()).toBeUndefined();
    n.deliver('event', gift(5, 'tier3'));
    expect(n.state()).toBeUndefined();
    n.deliver('event', gift(10, 'tier3'));
    expect(n.state()).toMatchObject({ count: 10, tier: 'tier3' });
  });
});

describe('chat VIP badge', () => {
  it('sets isVip from the vip badge', () => {
    const n = loneNode('overlive_chat_command');
    n.deliver('event', {
      data: {
        username: 'v',
        displayName: 'V',
        command: 'hi',
        args: [],
        text: '!hi',
        badges: [{ id: 'vip', version: '1' }],
        isMod: false,
        isSub: false,
        isBroadcaster: false,
      },
    });
    expect(n.state()).toMatchObject({ isVip: true });
    const m = loneNode('overlive_chat_message');
    m.deliver('event', {
      data: {
        messageId: 'x',
        username: 'v',
        displayName: 'V',
        text: 'hey',
        badges: [{ id: 'subscriber', version: '1' }],
        isMod: false,
        isSub: true,
        isBroadcaster: false,
      },
    });
    expect(m.state()).toMatchObject({ isVip: false });
  });
});
