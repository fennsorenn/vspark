/**
 * Anchors of compose layers, on one axis. A layer's x (or y) measures from the
 * parent's left / top edge, its right / bottom edge, or — `center` — from the
 * parent's centre to the layer's centre (positive: right / down). These turn a
 * position into the layer's left (or top) edge in parent px and back, so every
 * caller (render, hit test, drag, resize, snap, anchor switch) agrees.
 */

/** `left` / `top` → start, `right` / `bottom` → end. */
type Anchor = string;
const isEnd = (a: Anchor) => a === 'right' || a === 'bottom';

/** The layer's near edge (left / top), px from the parent's, given its
 *  offset `pos` and size `size` in px within a parent `parent` px wide/tall. */
export function edgeFromAnchor(
  anchor: Anchor,
  pos: number,
  size: number,
  parent: number
): number {
  if (anchor === 'center') return (parent - size) / 2 + pos;
  return isEnd(anchor) ? parent - pos - size : pos;
}

/** The inverse of {@link edgeFromAnchor}: the offset that puts the layer's
 *  near edge at `edge`. */
export function anchorFromEdge(
  anchor: Anchor,
  edge: number,
  size: number,
  parent: number
): number {
  if (anchor === 'center') return edge - (parent - size) / 2;
  return isEnd(anchor) ? parent - edge - size : edge;
}

/** CSS for one axis of an absolutely positioned layer: the property to set
 *  (`left` / `right`, `top` / `bottom`) and its value. `pos` and `size` are
 *  CSS lengths (px or %, relative to the parent). */
export function anchorCss(
  axis: 'h' | 'v',
  anchor: Anchor,
  pos: string,
  size: string
): Record<string, string> {
  const start = axis === 'h' ? 'left' : 'top';
  const end = axis === 'h' ? 'right' : 'bottom';
  if (anchor === 'center')
    return { [start]: `calc(50% - (${size}) / 2 + (${pos}))` };
  return { [isEnd(anchor) ? end : start]: pos };
}
