import { SignalNode, type Event } from '@vspark/shared/signal';
import { Node, type Emitter } from '@vspark/shared/node';
import {
  eventIn,
  valueIn,
  valueOut,
  eventOut,
} from '@vspark/shared/node_decorators';
import type { GiftBombEvent } from '@overlive/core';

interface GiftBombOut {
  gifterUsername: string;
  gifterDisplayName: string;
  count: number;
  tier: string;
  totalGifts: number;
  anonymous: boolean;
}

const EMPTY: GiftBombOut = {
  gifterUsername: '',
  gifterDisplayName: '',
  count: 0,
  tier: '',
  totalGifts: 0,
  anonymous: false,
};

/** Bulk gift-sub event — one gifter dropping N subs into a channel. */
@SignalNode({
  label: 'Overlive Gift Bomb',
  description:
    'Fires once per gift: one gifter, one or many subs. Filter single gifts vs gift bombs, a minimum count and tier. For the recipients see Overlive Subscription.',
  tags: ['overlive'],
  color: '#9146ff',
})
export class OverliveGiftBomb extends Node {
  static readonly kind = 'overlive_gift_bomb';

  @valueIn('account', 'Account') account!: () => unknown;
  @valueIn('channel', 'String') channel!: () => string | undefined;
  /** '' (any) | 'single' (one gifted sub) | 'multiple' (a gift bomb). */
  @valueIn('size', 'String') size!: () => string | undefined;
  /** Only gifts of at least this many subs (0 = any). */
  @valueIn('minCount', 'Float') minCount!: () => number | undefined;
  @valueIn('tier', 'String') tierIn!: () => string | undefined; // '' | 'tier1' | 'tier2' | 'tier3'

  @eventOut('event', 'Trigger') event!: Emitter<void>;

  @valueOut('gifterUsername', 'String') gifterUsername = (): string =>
    this._out().gifterUsername;
  @valueOut('gifterDisplayName', 'String') gifterDisplayName = (): string =>
    this._out().gifterDisplayName;
  @valueOut('count', 'Float') count = (): number => this._out().count;
  @valueOut('tier', 'String') tier = (): string => this._out().tier;
  @valueOut('totalGifts', 'Float') totalGifts = (): number =>
    this._out().totalGifts;
  @valueOut('anonymous', 'Bool') anonymous = (): boolean =>
    this._out().anonymous;
  /** The whole record plus `username` / `displayName` (the gifter's), so a
   *  template written for other events reads the same names. */
  @valueOut('data', 'Any') data = (): GiftBombOut & {
    username: string;
    displayName: string;
  } => ({
    ...this._out(),
    username: this._out().gifterUsername,
    displayName: this._out().gifterDisplayName,
  });

  @eventIn('event', 'Any')
  onEvent(ev: Event<unknown>): void {
    const payload = ev?.payload as GiftBombEvent | undefined;
    if (payload === undefined) {
      this.event.emit(undefined);
      return;
    }
    const cfg = (this.config ?? {}) as {
      size?: string;
      minCount?: number;
      tier?: string;
    };
    const n = payload.data.count ?? 0;
    const size = (cfg.size ?? '').trim();
    if (size === 'single' && n !== 1) return;
    if (size === 'multiple' && n < 2) return;
    if ((Number(cfg.minCount) || 0) > n) return;
    const wantTier = (cfg.tier ?? '').trim();
    if (wantTier && payload.data.tier !== wantTier) return;
    this.setState({
      gifterUsername: payload.data.gifter.username,
      gifterDisplayName: payload.data.gifter.displayName,
      count: payload.data.count,
      tier: payload.data.tier,
      totalGifts: payload.data.totalGifts ?? 0,
      anonymous: payload.data.anonymous,
    } satisfies GiftBombOut);
    this.event.emit(undefined);
  }

  private _out(): GiftBombOut {
    return this.getState<GiftBombOut>() ?? EMPTY;
  }
}
