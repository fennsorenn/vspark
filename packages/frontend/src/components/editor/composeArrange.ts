/**
 * Arranging several selected compose layers: even spacing and matching sizes
 * (the "Arrange" entries of the layer context menus).
 *
 * **Decided** (user, 2026-12-26): a right-click action on two or more selected
 * layers, in the layer list and the preview; spacing by equal gaps and by
 * equal centre distances, horizontally and vertically, the two outermost
 * layers staying where they are; plus "same width / height" to the average of
 * the selection.
 *
 * As built (implementation choices, not decided): the arithmetic is in the
 * parent box's px, so it works for any anchor and unit; layers in different
 * parents are arranged per parent; a rotated layer is spaced by its bounding
 * box; locked layers (`config.locked`) are left out entirely; a size change
 * keeps each layer's centre in place. Saved values are used (not clip or graph
 * overrides), since saved values are what is written.
 */
import type { TFunction } from 'i18next';
import type { ComposeLayerRecord } from '../../api/client';
import { composeAllNow } from '../../mesh/compose';
import { commitLayerPatch } from '../../mesh/layerWrites';
import { meshBatch } from '../../mesh/peer';
import { anchorFromEdge, edgeFromAnchor } from './composeAnchor';
import { parentPxSize } from './composeHitTest';
import type { ContextMenuItem } from './ContextMenu';
import { parentIdOf, rootsIn } from '../../mesh/tree';

export type ArrangeMode =
  | 'gapsH'
  | 'gapsV'
  | 'centresH'
  | 'centresV'
  | 'sameWidth'
  | 'sameHeight';

export const ARRANGE_MODES: readonly ArrangeMode[] = [
  'gapsH',
  'gapsV',
  'centresH',
  'centresV',
  'sameWidth',
  'sameHeight',
];

type Patch = Partial<Pick<ComposeLayerRecord, 'x' | 'y' | 'width' | 'height'>>;

const toPx = (
  v: number,
  cfg: Record<string, unknown>,
  unit: string,
  basis: number
): number => (cfg[unit] === '%' && basis > 0 ? (v / 100) * basis : v);
const fromPx = (
  px: number,
  cfg: Record<string, unknown>,
  unit: string,
  basis: number
): number => (cfg[unit] === '%' && basis > 0 ? (px / basis) * 100 : px);

/** One layer along one axis, in its parent's px. */
interface Span {
  layer: ComposeLayerRecord;
  /** Own (unrotated) size and start edge. */
  size: number;
  start: number;
  /** Bounding box half-extent (rotation applied) and centre. */
  half: number;
  centre: number;
}

function spanOf(
  l: ComposeLayerRecord,
  axis: 'h' | 'v',
  pw: number,
  ph: number
): Span {
  const cfg = l.config;
  const w = toPx(l.width, cfg, 'widthUnit', pw);
  const h = toPx(l.height, cfg, 'heightUnit', ph);
  const r = (l.rotation * Math.PI) / 180;
  const c = Math.abs(Math.cos(r));
  const s = Math.abs(Math.sin(r));
  if (axis === 'h') {
    const start = edgeFromAnchor(l.anchorH, toPx(l.x, cfg, 'xUnit', pw), w, pw);
    return {
      layer: l,
      size: w,
      start,
      half: (w / 2) * c + (h / 2) * s,
      centre: start + w / 2,
    };
  }
  const start = edgeFromAnchor(l.anchorV, toPx(l.y, cfg, 'yUnit', ph), h, ph);
  return {
    layer: l,
    size: h,
    start,
    half: (w / 2) * s + (h / 2) * c,
    centre: start + h / 2,
  };
}

/** The stored x (or y) that puts a layer's own box at `start` px. */
function positionAt(
  sp: Span,
  axis: 'h' | 'v',
  start: number,
  basis: number
): number {
  const l = sp.layer;
  return axis === 'h'
    ? fromPx(
        anchorFromEdge(l.anchorH, start, sp.size, basis),
        l.config,
        'xUnit',
        basis
      )
    : fromPx(
        anchorFromEdge(l.anchorV, start, sp.size, basis),
        l.config,
        'yUnit',
        basis
      );
}

/** New centres for one group of layers sharing a parent. */
function spacedCentres(spans: Span[], byGaps: boolean): number[] {
  const n = spans.length;
  const first = spans[0]!;
  const last = spans[n - 1]!;
  if (!byGaps) {
    const step = (last.centre - first.centre) / (n - 1);
    return spans.map((_, i) => first.centre + i * step);
  }
  const from = first.centre - first.half;
  const to = last.centre + last.half;
  const total = spans.reduce((a, s) => a + 2 * s.half, 0);
  const gap = (to - from - total) / (n - 1);
  const out: number[] = [];
  let pos = from;
  for (const s of spans) {
    out.push(pos + s.half);
    pos += 2 * s.half + gap;
  }
  return out;
}

/**
 * The patches that arrange `selected` (ids) by `mode`. `layers` is the scene's
 * layer list; `frameW` × `frameH` the compose scene's size in px. Layers
 * whose values don't change get no patch. Pure — unit-tested in
 * composeArrange.test.ts.
 */
export function arrangeLayers(
  mode: ArrangeMode,
  selected: readonly string[],
  layers: readonly ComposeLayerRecord[],
  frameW: number,
  frameH: number
): Map<string, Patch> {
  const out = new Map<string, Patch>();
  const chosen = selected
    .map((id) => layers.find((l) => l.id === id))
    .filter(
      (l): l is ComposeLayerRecord =>
        !!l && l.kind !== 'compose_scene' && l.config.locked !== true
    );
  const groups = new Map<string, ComposeLayerRecord[]>();
  for (const l of chosen) {
    const key = parentIdOf(l);
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  const put = (id: string, p: Patch) => out.set(id, { ...out.get(id), ...p });

  for (const group of groups.values()) {
    const { w: pw, h: ph } = parentPxSize(group[0]!, layers, frameW, frameH);
    if (mode === 'sameWidth' || mode === 'sameHeight') {
      if (group.length < 2) continue;
      const axis = mode === 'sameWidth' ? 'h' : 'v';
      const basis = axis === 'h' ? pw : ph;
      const spans = group.map((l) => spanOf(l, axis, pw, ph));
      const avg = spans.reduce((a, s) => a + s.size, 0) / spans.length;
      for (const s of spans) {
        if (Math.abs(s.size - avg) < 1e-9) continue;
        const sizeKey = axis === 'h' ? 'width' : 'height';
        const unit = axis === 'h' ? 'widthUnit' : 'heightUnit';
        const resized = { ...s, size: avg };
        put(s.layer.id, {
          [sizeKey]: fromPx(avg, s.layer.config, unit, basis),
          [axis === 'h' ? 'x' : 'y']: positionAt(
            resized,
            axis,
            s.centre - avg / 2,
            basis
          ),
        });
      }
      continue;
    }
    if (group.length < 3) continue;
    const axis = mode === 'gapsH' || mode === 'centresH' ? 'h' : 'v';
    const basis = axis === 'h' ? pw : ph;
    const spans = group
      .map((l) => spanOf(l, axis, pw, ph))
      .sort((a, b) => a.centre - b.centre);
    const centres = spacedCentres(spans, mode === 'gapsH' || mode === 'gapsV');
    spans.forEach((s, i) => {
      const move = centres[i]! - s.centre;
      if (Math.abs(move) < 1e-9) return;
      put(s.layer.id, {
        [axis === 'h' ? 'x' : 'y']: positionAt(s, axis, s.start + move, basis),
      });
    });
  }
  return out;
}

/** Whether `mode` can do anything for this selection: spacing needs three
 *  unlocked layers in one parent, a size match two. */
export function canArrange(
  mode: ArrangeMode,
  selected: readonly string[],
  layers: readonly ComposeLayerRecord[]
): boolean {
  const need = mode === 'sameWidth' || mode === 'sameHeight' ? 2 : 3;
  const counts = new Map<string, number>();
  for (const id of selected) {
    const l = layers.find((x) => x.id === id);
    if (!l || l.kind === 'compose_scene' || l.config.locked === true) continue;
    const key = parentIdOf(l);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.values()].some((n) => n >= need);
}

/** Arrange the layers `ids` (one undo step). */
export function arrangeNow(mode: ArrangeMode, ids: readonly string[]): void {
  const all = composeAllNow();
  const first = all.find((l) => ids.includes(l.id));
  if (!first) return;
  const sceneId = rootsIn(all)(first);
  const scene = all.find((l) => l.id === sceneId);
  const patches = arrangeLayers(
    mode,
    ids,
    all,
    scene?.width ?? 1920,
    scene?.height ?? 1080
  );
  if (patches.size === 0) return;
  meshBatch(() => {
    for (const [id, p] of patches) commitLayerPatch(id, p);
  });
}

/** The "Arrange" submenu for the selected layers `ids` (namespace
 *  `compose`); entries that can't change anything are greyed out. */
export function arrangeMenu(
  t: TFunction,
  ids: readonly string[]
): ContextMenuItem {
  const all = composeAllNow();
  const entry = (mode: ArrangeMode): ContextMenuItem => ({
    kind: 'item',
    label: t(`tree.arrange.${mode}`),
    className: `vs-compose-arrange-${mode}`,
    disabled: !canArrange(mode, ids, all),
    onClick: () => arrangeNow(mode, ids),
  });
  return {
    kind: 'submenu',
    label: t('tree.arrange.label'),
    className: 'vs-compose-arrange',
    items: [
      entry('gapsH'),
      entry('gapsV'),
      { kind: 'divider' },
      entry('centresH'),
      entry('centresV'),
      { kind: 'divider' },
      entry('sameWidth'),
      entry('sameHeight'),
    ],
  };
}
