import { SignalNode, mkEvent } from '@vspark/shared/signal';
import { Node, type Emitter } from '@vspark/shared/node';
import { valueIn, eventOut } from '@vspark/shared/node_decorators';

/**
 * Fires a `tick` trigger at a configurable interval, from the moment its graph
 * starts until it stops — in any graph, with no help from the host. `hz` is a
 * value input (wire it or set `config.hz`), read again before every tick.
 */
@SignalNode({
  label: 'Clock',
  description:
    'Fires a trigger at a configurable interval. Connect the interval value port to control Hz, or set it via config.',
  tags: ['input'],
  color: '#4a7a5a',
})
export class Clock extends Node {
  static readonly kind = 'clock';

  @valueIn('hz', 'Float') hz!: () => number | undefined;
  @eventOut('tick', 'Trigger') tick!: Emitter<void>;

  private timer: ReturnType<typeof setTimeout> | null = null;

  /** Ticks from bind to dispose, re-reading `hz` (wired or set) before each
   *  tick, so a change applies from the next one. */
  protected override onBind(): void {
    const schedule = () => {
      const hz = Number(this.hz());
      const ms = Math.max(1, Math.round(1000 / (hz > 0 ? hz : 30)));
      this.timer = setTimeout(() => {
        this.tick.emit(undefined);
        schedule();
      }, ms);
      // A clock does not keep the process alive on its own.
      (this.timer as { unref?: () => void }).unref?.();
    };
    schedule();
  }

  protected override onUnbind(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
