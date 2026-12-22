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
 * its stored position (not an animated one). A cut-out with a frame cuts only
 * the frame's inside: the box shrunk by the insets measured on the page
 * (where the frame shows its content, `CutoutFrame` in ComposeLayerStack), so
 * the frame's border and rounded corners show what lies below them.
 */
import type { CSSProperties } from 'react';
import type { ComposeLayerRecord } from '../../api/client';

/** How far a cut-out frame's inside sits from the cut-out's edges, in px of
 *  the layer's own (unscaled) box. */
export interface CutoutInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

// ── Measured insets, by cut-out layer id ───────────────────────────────────
// Written by the cut-out's frame once it is laid out, read by the sibling
// list that masks the layers below. A plain store (not the editor store): the
// stream page has no editor store, and the values are page-local layout.

const insetsById = new Map<string, { insets: CutoutInsets; owner: object }>();
const listeners = new Set<() => void>();
let version = 0;

const sameInsets = (a: CutoutInsets, b: CutoutInsets) =>
  Math.abs(a.top - b.top) < 0.5 &&
  Math.abs(a.right - b.right) < 0.5 &&
  Math.abs(a.bottom - b.bottom) < 0.5 &&
  Math.abs(a.left - b.left) < 0.5;

/** Set (or with null clear) the measured insets of cut-out `id`. `owner` is
 *  the frame instance that measured them: a clear only removes its own
 *  value, so a second copy of the layer on the page keeps working. */
export function setCutoutInsets(
  id: string,
  insets: CutoutInsets | null,
  owner: object
): void {
  const cur = insetsById.get(id);
  if (insets === null) {
    if (!cur || cur.owner !== owner) return;
    insetsById.delete(id);
  } else {
    if (cur && sameInsets(cur.insets, insets)) {
      cur.owner = owner;
      return;
    }
    insetsById.set(id, { insets, owner });
  }
  version++;
  for (const l of listeners) l();
}

export function cutoutInsetsOf(id: string): CutoutInsets | undefined {
  return insetsById.get(id)?.insets;
}

export function subscribeCutoutInsets(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Changes whenever any measured insets change (useSyncExternalStore). */
export function cutoutInsetsVersion(): number {
  return version;
}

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
 *  starts where the layer does. `inStart` / `inEnd` shrink the hole by that
 *  many px from the layer's start / end edge (a frame's inside). */
function holeAxis(
  pos: number,
  posUnit: unknown,
  size: number,
  sizeUnit: unknown,
  anchor: string,
  start: 'left' | 'top',
  end: 'right' | 'bottom',
  inStart = 0,
  inEnd = 0
): { position: string; size: string } {
  let sz = linear(size, sizeUnit);
  let off = linear(pos, posUnit);
  let edge: string = start;
  if (anchor === 'center')
    off = { a: 0.5 - sz.a / 2 + off.a, b: -sz.b / 2 + off.b };
  else if (anchor === end) edge = end;
  const inset = inStart !== 0 || inEnd !== 0;
  if (inset) {
    // Measured from the edge the offset counts from.
    off = { a: off.a, b: off.b + (edge === end ? inEnd : inStart) };
    sz = { a: sz.a, b: sz.b - inStart - inEnd };
  }
  const q = sz.a < 1 ? off.a / (1 - sz.a) : 0;
  const c = off.b + q * sz.b;
  const s = `calc(${num(sz.a * 100)}% + ${num(sz.b)}px)`;
  return {
    position: `${edge} calc(${num(q * 100)}% + ${num(c)}px)`,
    // A frame thicker than its box leaves no hole (a negative size would
    // void the whole mask).
    size: inset ? `max(0px, ${s})` : s,
  };
}

/** The mask on the host of a layer the `cutouts` above it cut; undefined
 *  when there are none. `insetsOf` gives a framed cut-out's measured insets
 *  (none: the hole is its whole box). */
export function cutoutMask(
  cutouts: readonly ComposeLayerRecord[],
  insetsOf: (id: string) => CutoutInsets | undefined = () => undefined
): CSSProperties | undefined {
  if (cutouts.length === 0) return undefined;
  const fill = 'linear-gradient(#000 0 0)';
  const images = [fill];
  const positions = ['0 0'];
  const sizes = ['100% 100%'];
  for (const c of cutouts) {
    const cfg = c.config ?? {};
    const ins = insetsOf(c.id);
    const h = holeAxis(
      c.x,
      cfg.xUnit,
      c.width,
      cfg.widthUnit,
      c.anchorH ?? 'left',
      'left',
      'right',
      ins?.left,
      ins?.right
    );
    const v = holeAxis(
      c.y,
      cfg.yUnit,
      c.height,
      cfg.heightUnit,
      c.anchorV ?? 'top',
      'top',
      'bottom',
      ins?.top,
      ins?.bottom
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
  siblings: readonly ComposeLayerRecord[],
  /** Graph-driven `visible` overrides by layer id (they win over the saved
   *  flag, as in the layer's own rendering). */
  visibleOverrides: Readonly<Record<string, boolean>> = {}
): ComposeLayerRecord[][] {
  const out: ComposeLayerRecord[][] = siblings.map(() => []);
  const above: ComposeLayerRecord[] = [];
  for (let i = siblings.length - 1; i >= 0; i--) {
    out[i] = [...above];
    const l = siblings[i];
    if (l.kind === 'cutout' && (visibleOverrides[l.id] ?? l.visible !== false))
      above.unshift(l);
  }
  return out;
}
