/**
 * Cut-out layers: a `cutout` layer draws nothing itself (only the frame it may
 * carry) and makes the layers below it — its siblings lower in the stack, with
 * everything inside them — see-through across its box, so what sits behind
 * the stream output (a game capture in OBS) shows there.
 *
 * Each layer of a sibling list is rendered inside a host that fills the
 * parent's box; a layer below cut-outs gets a CSS mask on its host: the whole
 * box minus each cut-out's box. The host is always there (with no mask when
 * nothing cuts it), so adding a cut-out never remounts the layers below — a
 * video keeps playing.
 *
 * The hole is the cut-out's unrotated box (its rotation is not applied) at
 * its stored position (not an animated one).
 */
import type { CSSProperties } from 'react';
import type { ComposeLayerRecord } from '../../api/client';

/** `a` × the parent's size + `b` px. */
interface Linear {
  a: number;
  b: number;
}

function linear(value: number, unit: unknown): Linear {
  return unit === '%' ? { a: value / 100, b: 0 } : { a: 0, b: value };
}

const num = (n: number) => +n.toFixed(4);

/** One axis of a hole: its mask-position component and mask-size. A
 *  percentage in mask-position places the image's point at the box's point,
 *  i.e. measures q × (box − image): solve q and the px offset so the hole
 *  starts where the layer does. */
function holeAxis(
  pos: number,
  posUnit: unknown,
  size: number,
  sizeUnit: unknown,
  anchor: string,
  start: 'left' | 'top',
  end: 'right' | 'bottom'
): { position: string; size: string } {
  const sz = linear(size, sizeUnit);
  let off = linear(pos, posUnit);
  let edge: string = start;
  if (anchor === 'center')
    off = { a: 0.5 - sz.a / 2 + off.a, b: -sz.b / 2 + off.b };
  else if (anchor === end) edge = end;
  const q = sz.a < 1 ? off.a / (1 - sz.a) : 0;
  const c = off.b + q * sz.b;
  return {
    position: `${edge} calc(${num(q * 100)}% + ${num(c)}px)`,
    size: `calc(${num(sz.a * 100)}% + ${num(sz.b)}px)`,
  };
}

/** The mask on the host of a layer the `cutouts` above it cut; undefined
 *  when there are none. */
export function cutoutMask(
  cutouts: readonly ComposeLayerRecord[]
): CSSProperties | undefined {
  if (cutouts.length === 0) return undefined;
  const fill = 'linear-gradient(#000 0 0)';
  const images = [fill];
  const positions = ['0 0'];
  const sizes = ['100% 100%'];
  for (const c of cutouts) {
    const cfg = c.config ?? {};
    const h = holeAxis(
      c.x,
      cfg.xUnit,
      c.width,
      cfg.widthUnit,
      c.anchorH ?? 'left',
      'left',
      'right'
    );
    const v = holeAxis(
      c.y,
      cfg.yUnit,
      c.height,
      cfg.heightUnit,
      c.anchorV ?? 'top',
      'top',
      'bottom'
    );
    images.push(fill);
    positions.push(`${h.position} ${v.position}`);
    sizes.push(`${h.size} ${v.size}`);
  }
  // The box minus the union of the holes: the box (top layer) subtracts what
  // is below it, the holes add up.
  const standard = ['subtract', ...cutouts.slice(1).map(() => 'add')];
  // The older -webkit- syntax (OBS's browser source on older versions):
  // source-out = the layer where the ones below are not.
  const legacy = ['source-out', ...cutouts.slice(1).map(() => 'source-over')];
  return {
    WebkitMaskImage: images.join(', '),
    WebkitMaskPosition: positions.join(', '),
    WebkitMaskSize: sizes.join(', '),
    WebkitMaskRepeat: 'no-repeat',
    WebkitMaskComposite: legacy.join(', '),
    maskImage: images.join(', '),
    maskPosition: positions.join(', '),
    maskSize: sizes.join(', '),
    maskRepeat: 'no-repeat',
    maskComposite: standard.join(', '),
  } as CSSProperties;
}

/** For each layer of `siblings` (back to front), the visible cut-outs above
 *  it among them. */
export function cutoutsAbove(
  siblings: readonly ComposeLayerRecord[]
): ComposeLayerRecord[][] {
  const out: ComposeLayerRecord[][] = siblings.map(() => []);
  const above: ComposeLayerRecord[] = [];
  for (let i = siblings.length - 1; i >= 0; i--) {
    out[i] = [...above];
    const l = siblings[i];
    if (l.kind === 'cutout' && l.visible !== false) above.unshift(l);
  }
  return out;
}
