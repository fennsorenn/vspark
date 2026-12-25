/**
 * Shoutouts per account, with Twitch's limits in mind.
 *
 * Twitch allows one shoutout every 2 minutes, and the same channel once every
 * 60 minutes; a shoutout sent too soon is refused (HTTP 429). It does not say
 * when the last one was, so this queue knows only the shoutouts vspark sent.
 *
 * **Decided** (user, 2026-12-26):
 * - a shoutout Twitch refuses as too soon waits in a queue per account for
 *   the next allowed time and is sent then; queued shoutouts go out one at a
 *   time, in order;
 * - whether a shoutout uses the queue is a setting (on by default); without
 *   it, a refused shoutout is skipped;
 * - queued shoutouts are dropped when the stream goes offline, and each one
 *   after its maximum wait;
 * - the same channel queued twice is sent once;
 * - retries and drops are only logged.
 *
 * How (inferred from the decisions, not decided): a shoutout is sent at once
 * when nothing is known against it; the next allowed time is the later of
 * 2 min after this account's last shoutout and 60 min after the last one to
 * the same channel. When Twitch refuses one vspark expected to be allowed
 * (a shoutout given outside vspark, e.g. `/shoutout` in chat), the queue
 * tries again every 2 min. Any other refusal (not live, unknown channel)
 * drops it. The queue lives in memory: a backend restart empties it.
 */

export const SHOUTOUT_GAP_MS = 2 * 60_000;
export const SHOUTOUT_SAME_CHANNEL_MS = 60 * 60_000;

/** What became of one attempt. */
export type SendOutcome = 'sent' | 'too_soon' | 'refused';

export interface ShoutoutTarget {
  /** Twitch broadcaster user id. */
  id: string;
  /** For the log. */
  name: string;
}

export interface ShoutoutOptions {
  /** Wait and retry when Twitch says it is too soon (default true). */
  queue?: boolean;
  /** Longest wait in the queue, ms; 0 = no limit (only going offline drops it). */
  maxWaitMs?: number;
}

export interface ShoutoutQueueDeps {
  send(accountId: string, targetId: string): Promise<SendOutcome>;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
  log?: (msg: string) => void;
}

interface Pending extends ShoutoutTarget {
  /** Drop after this time (ms epoch); Infinity = no limit. */
  deadline: number;
}

interface AccountState {
  lastSentAt: number;
  lastByChannel: Map<string, number>;
  /** Not before this time: Twitch refused one we expected to be allowed. */
  notBefore: number;
  pending: Pending[];
  timer: unknown;
  busy: boolean;
}

export class ShoutoutQueue {
  private readonly accounts = new Map<string, AccountState>();
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (t: unknown) => void;
  private readonly log: (msg: string) => void;

  constructor(private readonly deps: ShoutoutQueueDeps) {
    this.now = deps.now ?? Date.now;
    this.setTimer =
      deps.setTimer ??
      ((fn, ms) => {
        const t = setTimeout(fn, ms);
        t.unref?.();
        return t;
      });
    this.clearTimer =
      deps.clearTimer ??
      ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
    this.log = deps.log ?? ((m) => console.log(`[Overlive] ${m}`));
  }

  /** Give `target` a shoutout from `accountId`, now or when allowed. */
  async shoutout(
    accountId: string,
    target: ShoutoutTarget,
    opts: ShoutoutOptions = {}
  ): Promise<void> {
    const st = this.state(accountId);
    if (opts.queue === false) {
      const outcome = await this.attempt(accountId, st, target);
      if (outcome === 'too_soon')
        this.log(`shoutout to ${target.name} skipped: too soon (queue off)`);
      return;
    }
    if (st.pending.some((p) => p.id === target.id)) {
      this.log(`shoutout to ${target.name} already queued`);
      return;
    }
    const maxWait = opts.maxWaitMs ?? 0;
    st.pending.push({
      ...target,
      deadline: maxWait > 0 ? this.now() + maxWait : Infinity,
    });
    await this.pump(accountId);
  }

  /** The stream went offline: queued shoutouts are dropped. */
  streamOffline(accountId: string): void {
    const st = this.accounts.get(accountId);
    if (!st || st.pending.length === 0) return;
    for (const p of st.pending)
      this.log(`queued shoutout to ${p.name} dropped: stream went offline`);
    st.pending = [];
    this.disarm(st);
  }

  /** Shoutouts waiting for an account (for tests and diagnostics). */
  queued(accountId: string): string[] {
    return (this.accounts.get(accountId)?.pending ?? []).map((p) => p.name);
  }

  /** Stop every timer (backend shutdown). */
  close(): void {
    for (const st of this.accounts.values()) this.disarm(st);
    this.accounts.clear();
  }

  private state(accountId: string): AccountState {
    let st = this.accounts.get(accountId);
    if (!st) {
      st = {
        lastSentAt: -Infinity,
        lastByChannel: new Map(),
        notBefore: -Infinity,
        pending: [],
        timer: undefined,
        busy: false,
      };
      this.accounts.set(accountId, st);
    }
    return st;
  }

  private allowedAt(st: AccountState, id: string): number {
    return Math.max(
      st.lastSentAt + SHOUTOUT_GAP_MS,
      (st.lastByChannel.get(id) ?? -Infinity) + SHOUTOUT_SAME_CHANNEL_MS,
      st.notBefore
    );
  }

  private async attempt(
    accountId: string,
    st: AccountState,
    target: ShoutoutTarget
  ): Promise<SendOutcome> {
    let outcome: SendOutcome;
    try {
      outcome = await this.deps.send(accountId, target.id);
    } catch (e) {
      this.log(`shoutout to ${target.name} failed: ${String(e)}`);
      outcome = 'refused';
    }
    const at = this.now();
    if (outcome === 'sent') {
      st.lastSentAt = at;
      st.lastByChannel.set(target.id, at);
    }
    return outcome;
  }

  /** Send what is due, then arm a timer for the next one. */
  private async pump(accountId: string): Promise<void> {
    const st = this.state(accountId);
    if (st.busy) return;
    st.busy = true;
    try {
      for (;;) {
        this.disarm(st);
        const now = this.now();
        st.pending = st.pending.filter((p) => {
          if (p.deadline > now) return true;
          this.log(`queued shoutout to ${p.name} dropped: waited too long`);
          return false;
        });
        if (st.pending.length === 0) return;
        // The one allowed first; ties go to the one queued first.
        let next = st.pending[0]!;
        let nextAt = this.allowedAt(st, next.id);
        for (const p of st.pending) {
          const at = this.allowedAt(st, p.id);
          if (at < nextAt) {
            next = p;
            nextAt = at;
          }
        }
        if (nextAt > now) {
          // Wake for it, or for the first deadline if that comes sooner.
          const deadline = Math.min(...st.pending.map((p) => p.deadline));
          const wake = Math.min(nextAt, deadline + 1);
          st.timer = this.setTimer(() => void this.pump(accountId), wake - now);
          return;
        }
        const outcome = await this.attempt(accountId, st, next);
        if (outcome === 'too_soon') {
          st.notBefore = this.now() + SHOUTOUT_GAP_MS;
          this.log(
            `shoutout to ${next.name}: Twitch says too soon, trying again in 2 min`
          );
          continue;
        }
        st.pending = st.pending.filter((p) => p !== next);
        if (outcome === 'refused')
          this.log(`shoutout to ${next.name} dropped: Twitch refused it`);
      }
    } finally {
      st.busy = false;
    }
  }

  private disarm(st: AccountState): void {
    if (st.timer !== undefined) this.clearTimer(st.timer);
    st.timer = undefined;
  }
}

/** Twitch's REST client throws `Twitch API error: <status> …`. */
export function outcomeOfError(e: unknown): SendOutcome {
  const m = /Twitch API error: (\d{3})/.exec(
    String(e instanceof Error ? e.message : e)
  );
  return m?.[1] === '429' ? 'too_soon' : 'refused';
}
