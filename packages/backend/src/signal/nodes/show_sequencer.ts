import { SignalNode, type Event } from '@vspark/shared/signal';
import { Node, type Emitter } from '@vspark/shared/node';
import { eventIn, eventOut, valueIn } from '@vspark/shared/node_decorators';
import { pauseClip, resumeClip } from '../../track_clips/playbackDoc.js';
import { getMeshCollection } from '../../mesh/index.js';

/** What to do when a claiming extension is still busy when the show ends. */
export type OverrunPolicy = 'outlive' | 'extend' | 'cut';

type Phase =
  | 'idle'
  | 'requesting'
  | 'preparing'
  | 'showing'
  | 'holding'
  | 'gap';

/** Payload of `prepare` / `started` / `stop` / `finished`, and what extensions
 *  send back on `claim` / `ready` / `done`. */
export interface SequencerInstance {
  instance: number;
  item?: unknown;
}

const num = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : d;

/**
 * Releases queued items one at a time and shows each — with room for
 * extensions (e.g. a plugin's text-to-speech on an alert) to take part.
 *
 * Pacing: `kick` (an item was enqueued) asks for the next item on `next` when
 * idle (wire it to the queue's `pop`; `pending` is the queue's `size`). After
 * each show, it waits `gap` seconds before asking again.
 *
 * Per item:
 *  1. `prepare` { instance, item } — an extension that wants to take part
 *     answers `claim` { instance } **synchronously**, then `ready` { instance }
 *     when it can start (e.g. its audio is generated). A node that is not
 *     there (plugin missing) never claims, so nothing waits for it.
 *  2. When every claimant is ready — or after `readyTimeout` seconds — `show`
 *     (the item, for the display chain) and `started` { instance, item }.
 *  3. The show lasts the clip's duration (`clipId`). If a claimant has not
 *     sent `done` { instance } by then, `overrun` decides:
 *     `outlive` — the show ends anyway, the extension carries on;
 *     `extend` — the clip pauses at `holdAt` (end of its hold, before the
 *     fade-out) until every claimant is done;
 *     `cut` — the show ends and `stop` { instance } tells claimants to stop.
 *  4. `finished` { instance }, then the gap.
 *
 * Timing state is scratch (a graph restart drops the current show).
 */
@SignalNode({
  label: 'Show Sequencer',
  description:
    'Releases queued items one at a time, waits for extensions to be ready, shows each for its clip and handles extensions that run longer.',
  tags: ['utility', 'clips'],
  color: '#3a5a7a',
})
export class ShowSequencer extends Node {
  static readonly kind = 'show_sequencer';

  @valueIn('pending', 'Float') pending!: () => number | undefined;
  @valueIn('clipId', 'String') clipId!: () => string | undefined;
  /** Seconds into the clip where its hold ends (`extend` pauses there). */
  @valueIn('holdAt', 'Float') holdAt!: () => number | undefined;
  @valueIn('gap', 'Float') gap!: () => number | undefined;
  @valueIn('readyTimeout', 'Float') readyTimeout!: () => number | undefined;
  @valueIn('overrun', 'String') overrun!: () => string | undefined;

  @eventOut('next', 'Trigger') next!: Emitter<void>;
  @eventOut('prepare', 'Any') prepare!: Emitter<SequencerInstance>;
  @eventOut('show', 'Any') show!: Emitter<unknown>;
  @eventOut('started', 'Any') started!: Emitter<SequencerInstance>;
  @eventOut('stop', 'Any') stop!: Emitter<SequencerInstance>;
  @eventOut('finished', 'Any') finished!: Emitter<SequencerInstance>;

  private phase: Phase = 'idle';
  private instance = 0;
  private item: unknown = null;
  private claims = 0;
  private readies = 0;
  private dones = 0;
  private timers = new Set<NodeJS.Timeout>();

  @eventIn('kick', 'Any')
  onKick(): void {
    // Deferred: the item that kicked may reach the queue after us.
    queueMicrotask(() => this.request());
  }

  @eventIn('item', 'Any')
  onItem(ev: Event<unknown>): void {
    if (this.phase !== 'idle' && this.phase !== 'requesting') return;
    this.instance += 1;
    this.item = ev?.payload ?? null;
    this.claims = 0;
    this.readies = 0;
    this.dones = 0;
    this.phase = 'preparing';
    this.prepare.emit({ instance: this.instance, item: this.item });
    if (this.phase !== 'preparing') return;
    if (this.claims === 0) return this.begin();
    this.after(num(this.readyTimeout(), 20), () => {
      if (this.phase === 'preparing') this.begin();
    });
  }

  @eventIn('claim', 'Any')
  onClaim(ev: Event<SequencerInstance>): void {
    if (this.phase === 'preparing' && this.mine(ev)) this.claims += 1;
  }

  @eventIn('ready', 'Any')
  onReady(ev: Event<SequencerInstance>): void {
    if (this.phase !== 'preparing' || !this.mine(ev)) return;
    this.readies += 1;
    if (this.readies >= this.claims) this.begin();
  }

  @eventIn('done', 'Any')
  onDone(ev: Event<SequencerInstance>): void {
    if (!this.mine(ev)) return;
    this.dones += 1;
    if (this.phase === 'holding' && this.dones >= this.claims) {
      const clip = this.clipId();
      if (clip) resumeClip(clip);
      this.phase = 'showing';
      this.after(Math.max(0, this.duration() - this.holdPoint()), () =>
        this.end()
      );
    }
  }

  protected override onUnbind(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }

  private mine(ev: Event<SequencerInstance> | undefined): boolean {
    const i = (ev?.payload as SequencerInstance | undefined)?.instance;
    return i === undefined || i === this.instance;
  }

  private request(): void {
    if (this.phase !== 'idle') return;
    const pending = this.pending();
    if (typeof pending === 'number' && pending <= 0) return;
    this.phase = 'requesting';
    this.next.emit(undefined);
    // `pop` on an empty queue emits nothing: back to idle.
    if (this.phase === 'requesting') this.phase = 'idle';
  }

  private begin(): void {
    this.clearTimers();
    this.phase = 'showing';
    this.show.emit(this.item);
    this.started.emit({ instance: this.instance, item: this.item });
    const policy = this.policy();
    const busy = () => this.dones < this.claims;
    if (policy === 'extend' && this.claims > 0) {
      const hold = this.holdPoint();
      this.after(hold, () => {
        if (busy()) {
          const clip = this.clipId();
          if (clip) pauseClip(clip);
          this.phase = 'holding';
        } else
          this.after(Math.max(0, this.duration() - hold), () => this.end());
      });
    } else this.after(this.duration(), () => this.end());
  }

  private end(): void {
    if (this.policy() === 'cut' && this.dones < this.claims)
      this.stop.emit({ instance: this.instance });
    this.finished.emit({ instance: this.instance });
    this.phase = 'gap';
    this.item = null;
    this.after(Math.max(0, num(this.gap(), 0)), () => {
      this.phase = 'idle';
      this.request();
    });
  }

  private policy(): OverrunPolicy {
    const p = this.overrun();
    return p === 'extend' || p === 'cut' ? p : 'outlive';
  }

  /** The clip's length in seconds (0 without a clip). */
  private duration(): number {
    const id = this.clipId();
    const doc = id
      ? (getMeshCollection('track_clip')?.get(id) as
          | { duration?: unknown }
          | undefined)
      : undefined;
    return Math.max(0, num(doc?.duration, 0));
  }

  private holdPoint(): number {
    const d = this.duration();
    return Math.min(d, Math.max(0, num(this.holdAt(), d)));
  }

  private after(seconds: number, fn: () => void): void {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, seconds * 1000);
    this.timers.add(t);
  }

  private clearTimers(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }
}
