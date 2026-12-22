import { SignalNode, BoneRotations, Blendshapes } from '@vspark/shared/signal';
import { Node, type Emitter } from '@vspark/shared/node';
import { valueIn, valueOut, eventOut } from '@vspark/shared/node_decorators';
import { VmcPacketReader, type VmcFrame } from '../../vmc/vmc_packet.js';
import { UdpSource } from '../udp_source.js';
import { trackingGraceMs } from '../../behaviors/tracking_grace.js';

/**
 * Entry point for VMC / RhyLive / motiontracker UDP data. Listens on `port`
 * (through the shared socket pool, so several sources on one port each see
 * every packet) from graph start, and moves when the port changes. Fires
 * `bones` / `arkit` per packet, and `status` when `connected` / `tracking`
 * change — wire those into a Tracking Status node to report them for the
 * behavior. `node`: the avatar, whose tracking grace period applies.
 */
@SignalNode({
  label: 'VMC Packet Source',
  description:
    'Receives UDP packets from a VMC-compatible app on a port. Fires bone and ARKit data as events, and reports whether a sender is connected and tracking.',
  tags: ['input'],
  color: '#1a3a5a',
})
export class VmcPacketSource extends Node {
  static readonly kind = 'vmc_packet_source';

  @valueIn('port', 'Float') port!: () => number | undefined;
  @valueIn('node', 'SceneNode') node!: () => string | undefined;

  @eventOut('bones', 'BoneRotations') bones!: Emitter<BoneRotations>;
  @eventOut('arkit', 'ArkitBlendshapes') arkit!: Emitter<Blendshapes>;
  @eventOut('status', 'Trigger') status!: Emitter<void>;

  @valueOut('connected', 'Bool') connected = (): boolean =>
    this.source.connected;
  /** Undefined until the sender's own signal says (plain bone senders never). */
  @valueOut('tracking', 'Bool') tracking = (): boolean | undefined =>
    this.source.tracking ?? undefined;
  @valueOut('remoteAddress', 'String') remoteAddress = (): string =>
    this.source.remoteAddress;

  private reader = new VmcPacketReader();
  private readonly source = new UdpSource<VmcFrame>({
    name: 'VMC',
    read: (buf) => this.reader.read(buf),
    frame: (f) => {
      if (Object.keys(f.bones).length > 0)
        this.bones.emit(BoneRotations.fromRecord(f.bones));
      if (Object.keys(f.arkit).length > 0)
        this.arkit.emit(Blendshapes.fromRecord(f.arkit));
    },
    changed: () => this.status.emit(undefined),
    graceMs: () => trackingGraceMs(this.node() || undefined),
  });

  protected override onGraphStart(): void {
    this.listen();
  }

  /** The port may have changed: move if it did. */
  protected override onInputsChanged(): void {
    this.listen();
  }

  private listen(): void {
    const before = this.source.port;
    this.source.listen(Number(this.port() ?? 0));
    if (this.source.port !== before) this.reader = new VmcPacketReader();
  }

  protected override onUnbind(): void {
    this.source.close({ quiet: true });
  }
}
