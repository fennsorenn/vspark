import { SignalNode, BoneRotations, Blendshapes } from '@vspark/shared/signal';
import { Node, type Emitter } from '@vspark/shared/node';
import { valueIn, valueOut, eventOut } from '@vspark/shared/node_decorators';
import {
  IFM_HANDSHAKE,
  parseIFacialMocapPacket,
  type IFacialMocapFrame,
} from '../../behaviors/ifacialmocap_receiver/protocol.js';
import { UdpSource, type UdpFrame } from '../udp_source.js';
import { udpSocketPool } from '../../vmc/udp_socket_pool.js';
import { trackingGraceMs } from '../../behaviors/tracking_grace.js';

/** A face that moved less than this between two frames counts as still. */
const TRACKING_THRESHOLD = 0.01;
const HANDSHAKE_IDLE_MS = 1000;
const HANDSHAKE_KEEPALIVE_MS = 5000;

type IfmFrame = IFacialMocapFrame & UdpFrame;

/**
 * Entry point for iFacialMocap UDP data. Listens on `port` from graph start
 * and moves when it changes. `deviceHost` is the *iOS device's* address, not
 * a local bind address: iFacialMocap only streams once the receiver has sent
 * it a handshake, so the node sends one (from the port it listens on) until
 * the device answers, then keeps it alive. Fires `bones` / `arkit` per
 * frame and `status` when `connected` / `tracking` change — wire those into
 * a Tracking Status node. `node`: the avatar, whose grace period applies.
 */
@SignalNode({
  label: 'iFacialMocap Packet Source',
  description:
    'Receives UDP packets from the iFacialMocap iOS app on a port. Fires head/eye bone rotations and ARKit blendshapes as events, and reports whether the phone is connected and tracking.',
  tags: ['input'],
  color: '#1a3a5a',
})
export class IFacialMocapPacketSource extends Node {
  static readonly kind = 'ifacialmocap_packet_source';

  @valueIn('deviceHost', 'String') deviceHost!: () => string | undefined;
  @valueIn('port', 'Float') port!: () => number | undefined;
  @valueIn('invertPitch', 'Bool') invertPitch!: () => boolean | undefined;
  @valueIn('invertYaw', 'Bool') invertYaw!: () => boolean | undefined;
  @valueIn('invertRoll', 'Bool') invertRoll!: () => boolean | undefined;
  @valueIn('node', 'SceneNode') node!: () => string | undefined;

  @eventOut('bones', 'BoneRotations') bones!: Emitter<BoneRotations>;
  @eventOut('arkit', 'ArkitBlendshapes') arkit!: Emitter<Blendshapes>;
  @eventOut('status', 'Trigger') status!: Emitter<void>;

  @valueOut('connected', 'Bool') connected = (): boolean =>
    this.source.connected;
  @valueOut('tracking', 'Bool') tracking = (): boolean | undefined =>
    this.source.tracking ?? undefined;
  @valueOut('remoteAddress', 'String') remoteAddress = (): string =>
    this.source.remoteAddress;

  private prevSignature: number[] = [];
  private lastHandshake = 0;
  private host = '';
  private readonly source = new UdpSource<IfmFrame>({
    name: 'iFacialMocap',
    read: (buf) => {
      // Anything we can't parse isn't ours (the port may be shared).
      const f = parseIFacialMocapPacket(buf.toString('utf8'), {
        invertPitch: this.invertPitch() === true,
        invertYaw: this.invertYaw() === true,
        invertRoll: this.invertRoll() === true,
      }) as IfmFrame | null;
      if (!f) return null;
      // The app keeps sending its last values when it loses the face, so
      // silence alone can't tell tracking from idling: compare frames.
      if (this.prevSignature.length === f.signature.length) {
        let diff = 0;
        for (let i = 0; i < f.signature.length; i++)
          diff += Math.abs(f.signature[i] - this.prevSignature[i]);
        f.motion = diff > TRACKING_THRESHOLD ? 'moving' : 'still';
      }
      this.prevSignature = f.signature;
      return f;
    },
    frame: (f) => {
      if (Object.keys(f.bones).length > 0)
        this.bones.emit(BoneRotations.fromRecord(f.bones));
      if (Object.keys(f.arkit).length > 0)
        this.arkit.emit(Blendshapes.fromRecord(f.arkit));
    },
    changed: () => this.status.emit(undefined),
    graceMs: () => trackingGraceMs(this.node() || undefined),
    // The socket is bound: nudge the device at once.
    bound: () => this.handshake(),
    disconnected: () => {
      this.prevSignature = [];
    },
    tick: (now) => {
      const due = this.source.connected
        ? HANDSHAKE_KEEPALIVE_MS
        : HANDSHAKE_IDLE_MS;
      if (now - this.lastHandshake >= due) this.handshake();
    },
  });

  protected override onGraphStart(): void {
    this.listen();
  }

  /** The port or the device may have changed. */
  protected override onInputsChanged(): void {
    this.listen();
  }

  private listen(): void {
    const host = (this.deviceHost() ?? '').trim();
    const port = Number(this.port() ?? 0);
    if (host !== this.host && this.source.port) {
      // A new device: start over so the handshake goes to it at once.
      this.source.close();
    }
    this.host = host;
    const before = this.source.port;
    this.source.listen(port);
    if (this.source.port !== before) {
      this.prevSignature = [];
      this.lastHandshake = 0;
    }
  }

  /** Ask the device to (keep) streaming; it must come from the port we
   *  listen on, hence the pool's send. Nothing without a device address
   *  (the app can also be pointed at this machine from the phone). */
  private handshake(): void {
    if (!this.host || !this.source.port) return;
    const sent = udpSocketPool.send(
      this.source.port,
      Buffer.from(IFM_HANDSHAKE, 'utf8'),
      this.host,
      this.source.port
    );
    if (sent) this.lastHandshake = Date.now();
  }

  protected override onUnbind(): void {
    this.source.close({ quiet: true });
  }
}
