import { SignalNode } from '@vspark/shared/signal';
import { Node } from '@vspark/shared/node';
import { valueIn, valueOut } from '@vspark/shared/node_decorators';
import { convertColor, parseColor, toHex } from '@vspark/shared/looks';

type Lab = [number, number, number, number];

/** A colour as OKLab + alpha, or null when `v` isn't one. */
function labOf(v: string): Lab | null {
  const r = parseColor(v);
  if (!('color' in r)) return null;
  const [l, a, b] = convertColor(r.color, 'oklab').c.map((x) => x ?? 0);
  return [l!, a!, b!, r.color.alpha];
}

const hexOf = ([l, a, b, alpha]: Lab): string =>
  toHex({ space: 'oklab', c: [l, a, b], alpha });

const now = (): number => performance.now();

/**
 * Eases a value toward its input over time instead of jumping: a number, or
 * a colour (mixed in OKLab, so a colour change passes through the colours
 * between, not through grey). `time`: seconds to get nearly all the way
 * (95 %); 0 or empty passes the input through. Pulled by whatever reads it —
 * wire a Clock to the node that writes the value (e.g. Set Object Property)
 * so the fade has steps.
 */
@SignalNode({
  label: 'Smooth',
  description:
    'Eases a number or a colour toward its input over "time" seconds instead of jumping (colours mix in OKLab). Pull it on a Clock tick, e.g. into Set Object Property, so the change has steps.',
  tags: ['math'],
  color: '#4a7a5a',
})
export class Smooth extends Node {
  static readonly kind = 'smooth';

  @valueIn('value', 'Any') input!: () => unknown;
  @valueIn('time', 'Float') time!: () => unknown;

  private num: number | null = null;
  private lab: Lab | null = null;
  private at = 0;

  @valueOut('value', 'Any') value = (): unknown => {
    const target = this.input();
    const t = Number(this.time());
    const at = now();
    const dt = this.at ? (at - this.at) / 1000 : 0;
    this.at = at;
    // How far toward the target this step goes: 95 % after `time`.
    const k = t > 0 && Number.isFinite(t) ? 1 - Math.exp((-3 * dt) / t) : 1;

    if (typeof target === 'number' && Number.isFinite(target)) {
      this.lab = null;
      this.num =
        this.num === null ? target : this.num + (target - this.num) * k;
      return this.num;
    }
    if (typeof target === 'string') {
      const to = labOf(target);
      if (to) {
        this.num = null;
        const from = this.lab ?? to;
        this.lab = from.map((v, i) => v + (to[i]! - v) * k) as Lab;
        return hexOf(this.lab);
      }
    }
    // Anything else passes through and restarts the easing.
    this.num = null;
    this.lab = null;
    return target;
  };
}
