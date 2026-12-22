import { SignalNode } from '@vspark/shared/signal';
import { Node } from '@vspark/shared/node';
import { eventIn, valueIn } from '@vspark/shared/node_decorators';
import { publishTracking } from '../../mesh/status.js';
import { broadcastBus } from '../../broadcast/bus.js';

/**
 * Reports a mocap source's state for a behavior: whether a sender is
 * connected (the status dot) and whether it is tracking (avatars fall back to
 * idle when not). Publishes what changed each time `update` fires; when
 * tracking is lost it also drops the behavior's pose slot on the bus, so the
 * merge falls back to other producers. When the graph ends (the behavior is
 * disabled or removed, or its graph rebuilt) it reports a live connection and
 * tracking as gone — the source stops with the graph.
 */
@SignalNode({
  label: 'Tracking Status',
  description:
    "Publishes a tracking source's connection and tracking state for a behavior, shown in the editor and used by avatars to fall back to idle.",
  tags: ['output'],
  color: '#7a3a6a',
})
export class TrackingStatus extends Node {
  static readonly kind = 'tracking_status';

  @valueIn('behaviorId', 'String') behaviorId!: () => string | undefined;
  @valueIn('connected', 'Bool') connected!: () => boolean | undefined;
  @valueIn('tracking', 'Bool') tracking!: () => boolean | undefined;
  @valueIn('remoteAddress', 'String') remoteAddress!: () => string | undefined;

  /** What was last published, and for which behavior. */
  private sent: {
    behaviorId: string;
    connected: boolean;
    tracking: boolean | null;
  } | null = null;

  @eventIn('update', 'Trigger')
  update(): void {
    const behaviorId = this.behaviorId();
    if (!behaviorId) return;
    if (this.sent && this.sent.behaviorId !== behaviorId) this.lose();
    const prev = this.sent ?? { behaviorId, connected: false, tracking: null };
    const connected = this.connected() === true;
    const t = this.tracking();
    // Unknown stays unknown: a source that never tracked has nothing to lose.
    const tracking = t === undefined ? prev.tracking : t;
    this.sent = { behaviorId, connected, tracking };
    if (connected !== prev.connected)
      publishTracking(
        connected
          ? { behaviorId, connected, remoteAddress: this.remoteAddress() ?? '' }
          : { behaviorId, connected }
      );
    if (tracking !== prev.tracking && tracking !== null) {
      publishTracking({ behaviorId, tracking });
      if (!tracking) broadcastBus.removeBehavior(behaviorId);
    }
  }

  /** Report the live state of the last behavior as gone. */
  private lose(): void {
    const s = this.sent;
    this.sent = null;
    if (!s) return;
    if (s.connected)
      publishTracking({ behaviorId: s.behaviorId, connected: false });
    if (s.tracking === true) {
      publishTracking({ behaviorId: s.behaviorId, tracking: false });
      broadcastBus.removeBehavior(s.behaviorId);
    }
  }

  protected override onUnbind(): void {
    this.lose();
  }
}
