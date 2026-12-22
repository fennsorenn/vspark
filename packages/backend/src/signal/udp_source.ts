/**
 * The receiving half of a UDP mocap source node (`vmc_packet_source`,
 * `ifacialmocap_packet_source`): listens on a port through the shared socket
 * pool — so several nodes on one port share one socket and each sees every
 * datagram — and keeps the source's connection and tracking state.
 *
 * Moved out of VmcManager / IFacialMocapManager (2026-12-22, user decision:
 * the port goes through the graph; no node knows the behavior it runs in).
 * The state is the node's outputs; a `tracking_status` node downstream
 * publishes it for the behavior wired into it.
 *
 * - Connected: a datagram the node could read arrived in the last 3 s (the
 *   status dot; its own fixed window, whatever the grace period).
 * - Tracking: set by the protocol's own motion signal ('moving'); lost once
 *   the signal has been still, or silent, for longer than the grace period.
 *   Stays unknown (null) for a sender with no motion signal: there is no
 *   loss to report for a source that never tracked.
 */
import { udpSocketPool } from '../vmc/udp_socket_pool.js';

export interface UdpFrame {
  motion?: 'moving' | 'still';
}

export interface UdpSourceHooks<F extends UdpFrame> {
  /** Log prefix, e.g. 'VMC'. */
  name: string;
  /** A datagram → a frame; null when it isn't this protocol's (another
   *  node may share the port). */
  read(buf: Buffer, from: { address: string; port: number }): F | null;
  /** A frame was read (after the state was updated). */
  frame(f: F): void;
  /** `connected`, `tracking` or `remoteAddress` changed. */
  changed(): void;
  /** Grace period before a still or silent signal counts as lost (ms). */
  graceMs(): number;
  /** The socket is bound (a handshake can go out now). */
  bound?(): void;
  /** Every sweep (250 ms) while listening, after timeouts are resolved. */
  tick?(now: number): void;
  /** The connection timed out. */
  disconnected?(): void;
}

const CONNECT_TIMEOUT_MS = 3000;
/** 250 ms, not 2 s: the sweep also resolves the grace period, whose window
 *  starts at 0.1 s. */
const SWEEP_MS = 250;

export class UdpSource<F extends UdpFrame> {
  connected = false;
  /** null: unknown (the sender has not said, or not yet). */
  tracking: boolean | null = null;
  remoteAddress = '';
  /** The port listened on; 0 when not listening. */
  port = 0;

  private lastSeen = 0;
  /** When the current loss candidate started (motion stopped); null while
   *  the signal moves. */
  private quietSince: number | null = null;
  private unsubscribe: (() => void) | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly h: UdpSourceHooks<F>) {}

  /** Listen on `port` (0: stop). The same port again changes nothing; a
   *  different one starts over, reporting the old connection as gone. */
  listen(port: number): void {
    const p = Number.isFinite(port) && port > 0 ? Math.round(port) : 0;
    if (p === this.port) return;
    this.close();
    if (!p) return;
    this.port = p;
    this.unsubscribe = udpSocketPool.subscribe(
      p,
      (buf, from) => this.onPacket(buf, from),
      () => {
        console.log(`[${this.h.name}] Listening on port ${p}`);
        this.h.bound?.();
      }
    );
    this.timer = setInterval(() => this.sweep(), SWEEP_MS);
    (this.timer as { unref?: () => void }).unref?.();
  }

  /** Stop listening. Reports the loss of a live connection or tracking,
   *  unless `quiet` (the graph is being torn down: nothing to report to). */
  close(opts: { quiet?: boolean } = {}): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const report = this.connected || this.tracking === true;
    this.port = 0;
    this.connected = false;
    this.tracking = this.tracking === null ? null : false;
    this.remoteAddress = '';
    this.lastSeen = 0;
    this.quietSince = null;
    if (report && !opts.quiet) this.h.changed();
  }

  private onPacket(buf: Buffer, from: { address: string; port: number }) {
    const f = this.h.read(buf, from);
    if (!f) return;
    const now = Date.now();
    this.lastSeen = now;
    let changed = false;
    if (!this.connected) {
      this.connected = true;
      this.remoteAddress = from.address;
      console.log(
        `[${this.h.name}] Connected: ${from.address}:${from.port} → port ${this.port}`
      );
      changed = true;
    }
    // Movement resumes tracking at once; going still only starts the grace
    // period, resolved in the sweep.
    if (f.motion === 'moving') {
      this.quietSince = null;
      if (this.tracking !== true) {
        this.tracking = true;
        console.log(`[${this.h.name}] Tracking ACTIVE (port ${this.port})`);
        changed = true;
      }
    } else if (f.motion === 'still' && this.quietSince === null) {
      this.quietSince = now;
    }
    if (changed) this.h.changed();
    this.h.frame(f);
  }

  private sweep(): void {
    const now = Date.now();
    let changed = false;
    if (this.connected && now - this.lastSeen > CONNECT_TIMEOUT_MS) {
      this.connected = false;
      console.log(`[${this.h.name}] Timed out (port ${this.port})`);
      this.h.disconnected?.();
      changed = true;
    }
    // Both loss paths on one clock: the signal going still (`quietSince`) and
    // packets stopping (`lastSeen`); whichever started first drives the window.
    if (this.tracking === true && this.lastSeen !== 0) {
      const quietSince = Math.min(this.quietSince ?? now, this.lastSeen);
      if (now - quietSince > this.h.graceMs()) {
        this.tracking = false;
        console.log(`[${this.h.name}] Tracking LOST (port ${this.port})`);
        changed = true;
      }
    }
    if (changed) this.h.changed();
    this.h.tick?.(now);
  }
}
