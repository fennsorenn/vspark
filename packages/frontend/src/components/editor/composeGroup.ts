/**
 * Group selection and Ungroup for compose layers (COMP-12): Ctrl+G /
 * Ctrl+Shift+G and the entries in the compose layer menu.
 *
 * **Decided** (user, 2026-12-28, plan decision 39): Group comes with Ungroup;
 * the layers keep their units and their positions are recomputed, so nothing
 * moves on screen; each is one undo step.
 *
 * As built (implementation choices, not decided):
 *   - Grouping needs every chosen layer under the same parent (a layer inside
 *     another chosen one goes along with it); otherwise, and for locked
 *     layers and composite parts, the entry is disabled with a hint.
 *   - The new group is a plain `group` layer in px, anchored top-left, whose
 *     box is the bounding box of its children (rotation included). It takes
 *     the front-most child's place in the stack; the children keep their
 *     order inside it.
 *   - Ungroup moves a group's children into the group's place in the stack
 *     of its parent and deletes the group. A rotated group's rotation is
 *     folded into each child (position and angle). What the group itself
 *     carried (opacity, a colour set, logic) is not carried over.
 *   - The arithmetic uses saved values, not clip or graph overrides, since
 *     saved values are what is written (as Arrange does).
 */
import i18n from 'i18next';
import { randomUUID } from '@fennsorenn/mesh';
import { compareByOrder, keysBetween } from '@vspark/shared/orderKeys';
import { useProjectStore } from '../../store/projectStore';
import { useSelectionStore } from '../../store/selectionStore';
import { type ComposeLayerRecord } from '../../api/client';
import { composeAllNow } from '../../mesh/compose';
import { commitGroupLayers, commitUngroupLayer } from '../../mesh/layerWrites';
import { isCompositeRoot, owningCompositeId } from '../../mesh/composites';
import { topmostIds } from '../../store/listSelection';
import { anchorFromEdge, edgeFromAnchor } from './composeAnchor';
import { parentPxSize } from './composeHitTest';
import { uniqueName } from './createKinds';

type Geometry = Pick<
  ComposeLayerRecord,
  'x' | 'y' | 'width' | 'height' | 'rotation'
>;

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

/** A layer's own box in its parent's px: near edges, size, centre. */
interface Box {
  left: number;
  top: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

function boxOf(l: ComposeLayerRecord, pw: number, ph: number): Box {
  const cfg = l.config;
  const w = toPx(l.width, cfg, 'widthUnit', pw);
  const h = toPx(l.height, cfg, 'heightUnit', ph);
  const left = edgeFromAnchor(l.anchorH, toPx(l.x, cfg, 'xUnit', pw), w, pw);
  const top = edgeFromAnchor(l.anchorV, toPx(l.y, cfg, 'yUnit', ph), h, ph);
  return { left, top, w, h, cx: left + w / 2, cy: top + h / 2 };
}

/** The stored geometry that puts `l` (same units and anchors) at a box of
 *  `w` × `h` px centred on (cx, cy) in a parent `pw` × `ph` px. */
function geometryAt(
  l: ComposeLayerRecord,
  cx: number,
  cy: number,
  w: number,
  h: number,
  rotation: number,
  pw: number,
  ph: number
): Geometry {
  const cfg = l.config;
  return {
    x: fromPx(anchorFromEdge(l.anchorH, cx - w / 2, w, pw), cfg, 'xUnit', pw),
    y: fromPx(anchorFromEdge(l.anchorV, cy - h / 2, h, ph), cfg, 'yUnit', ph),
    width: fromPx(w, cfg, 'widthUnit', pw),
    height: fromPx(h, cfg, 'heightUnit', ph),
    rotation,
  };
}

/** Keep an angle in (-180, 180]. */
function normAngle(deg: number): number {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return a;
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

/** Only the fields that change. */
function diff(l: ComposeLayerRecord, g: Geometry): Partial<Geometry> {
  const out: Partial<Geometry> = {};
  for (const k of ['x', 'y', 'width', 'height', 'rotation'] as const)
    if (!near(l[k], g[k])) out[k] = g[k];
  return out;
}

export type GroupBlock = 'none' | 'parent' | 'locked' | 'composite';

export interface GroupPlan {
  sceneId: string;
  parentId: string | null;
  /** The new group's box in the parent's px, top-left anchored. */
  group: { x: number; y: number; width: number; height: number };
  /** The group's place in its parent's stack. */
  orderKey: string;
  /** Per child (back first): its new order key and changed geometry. */
  children: {
    id: string;
    orderKey: string;
    patch: Partial<Geometry>;
  }[];
}

/** The layers a Group acts on: the outermost of `ids` (a layer inside
 *  another chosen one goes along with it), back to front. */
function groupMembers(
  ids: readonly string[],
  layers: readonly ComposeLayerRecord[]
): ComposeLayerRecord[] {
  const byId = new Map(layers.map((l) => [l.id, l]));
  return topmostIds(ids, (id) => byId.get(id)?.parentId ?? null)
    .map((id) => byId.get(id))
    .filter((l): l is ComposeLayerRecord => !!l && l.kind !== 'compose_scene')
    .sort(compareByOrder);
}

/**
 * What grouping `ids` would do, or why it can't. `partOf(id)` says whether
 * a layer is a composite's part. Pure — unit-tested in composeGroup.test.ts.
 */
export function planGroup(
  ids: readonly string[],
  layers: readonly ComposeLayerRecord[],
  frameW: number,
  frameH: number,
  partOf: (id: string) => boolean = () => false
): GroupPlan | { blocked: Exclude<GroupBlock, 'none'> | 'empty' } {
  const members = groupMembers(ids, layers);
  if (members.length === 0) return { blocked: 'empty' };
  const first = members[0]!;
  const parentId = first.parentId ?? null;
  const sceneId = first.rootComposeSceneId ?? '';
  if (
    members.some(
      (l) =>
        (l.parentId ?? null) !== parentId || l.rootComposeSceneId !== sceneId
    )
  )
    return { blocked: 'parent' };
  if (members.some((l) => l.config.locked === true))
    return { blocked: 'locked' };
  if (members.some((l) => partOf(l.id))) return { blocked: 'composite' };

  const { w: pw, h: ph } = parentPxSize(first, layers, frameW, frameH);
  const boxes = members.map((l) => ({ l, b: boxOf(l, pw, ph) }));
  // The bounding box of every child as drawn (rotated about its centre).
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { l, b } of boxes) {
    const r = (l.rotation * Math.PI) / 180;
    const c = Math.abs(Math.cos(r));
    const s = Math.abs(Math.sin(r));
    const hx = (b.w / 2) * c + (b.h / 2) * s;
    const hy = (b.w / 2) * s + (b.h / 2) * c;
    minX = Math.min(minX, b.cx - hx);
    maxX = Math.max(maxX, b.cx + hx);
    minY = Math.min(minY, b.cy - hy);
    maxY = Math.max(maxY, b.cy + hy);
  }
  const gw = maxX - minX;
  const gh = maxY - minY;
  const keys = keysBetween(null, null, members.length);
  return {
    sceneId,
    parentId,
    group: { x: minX, y: minY, width: gw, height: gh },
    // The front-most child leaves this level, so its key is free.
    orderKey: members[members.length - 1]!.orderKey,
    children: boxes.map(({ l, b }, i) => ({
      id: l.id,
      orderKey: keys[i]!,
      patch: diff(
        l,
        geometryAt(l, b.cx - minX, b.cy - minY, b.w, b.h, l.rotation, gw, gh)
      ),
    })),
  };
}

export interface UngroupPlan {
  groupId: string;
  parentId: string | null;
  children: {
    id: string;
    orderKey: string;
    patch: Partial<Geometry>;
  }[];
}

/**
 * What ungrouping `groupId` would do, or null when it isn't a group that
 * can be ungrouped (a composite or a composite's part, or locked). Pure —
 * unit-tested in composeGroup.test.ts.
 */
export function planUngroup(
  groupId: string,
  layers: readonly ComposeLayerRecord[],
  frameW: number,
  frameH: number,
  compositeBlocked: (id: string) => boolean = () => false
): UngroupPlan | null {
  const group = layers.find((l) => l.id === groupId);
  if (!group || group.kind !== 'group') return null;
  if (group.config.locked === true || compositeBlocked(group.id)) return null;
  const parentId = group.parentId ?? null;
  const { w: pw, h: ph } = parentPxSize(group, layers, frameW, frameH);
  const g = boxOf(group, pw, ph);
  const kids = layers
    .filter((l) => l.parentId === group.id)
    .sort(compareByOrder);
  // The group's place among its siblings: the children go in its gap.
  const sibs = layers
    .filter(
      (l) =>
        (l.parentId ?? null) === parentId &&
        l.rootComposeSceneId === group.rootComposeSceneId &&
        l.kind !== 'compose_scene'
    )
    .sort(compareByOrder);
  const at = sibs.findIndex((l) => l.id === group.id);
  const keys = keysBetween(
    sibs[at - 1]?.orderKey ?? null,
    sibs[at + 1]?.orderKey ?? null,
    kids.length
  );
  const r = (group.rotation * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return {
    groupId,
    parentId,
    children: kids.map((l, i) => {
      const b = boxOf(l, g.w, g.h);
      // Child centre relative to the group's centre, turned by the group's
      // rotation (CSS rotate: clockwise on screen, y down).
      const dx = b.cx - g.w / 2;
      const dy = b.cy - g.h / 2;
      const cx = g.cx + dx * cos - dy * sin;
      const cy = g.cy + dx * sin + dy * cos;
      const rot = group.rotation
        ? normAngle(l.rotation + group.rotation)
        : l.rotation;
      return {
        id: l.id,
        orderKey: keys[i]!,
        patch: diff(l, geometryAt(l, cx, cy, b.w, b.h, rot, pw, ph)),
      };
    }),
  };
}

// ---- Against the documents --------------------------------------------------

const RTYPE = 'compose_layer';

function sceneFrame(
  all: readonly ComposeLayerRecord[],
  sceneId: string | null | undefined
): { w: number; h: number } {
  const scene = all.find((l) => l.id === sceneId);
  return { w: scene?.width ?? 1920, h: scene?.height ?? 1080 };
}

/** The layers Ctrl+G and Ctrl+Shift+G act on: the selection, else the one
 *  selected layer. */
export function selectedLayerIds(): string[] {
  const st = useSelectionStore.getState();
  const many = st.selections.compose_layer?.ids ?? [];
  if (many.length) return [...many];
  return st.selectedComposeLayerId ? [st.selectedComposeLayerId] : [];
}

/** Why grouping `ids` is not possible right now ('none' when it is). */
export function groupBlockedNow(ids: readonly string[]): GroupBlock | 'empty' {
  const all = composeAllNow();
  const first = all.find((l) => ids.includes(l.id));
  const { w, h } = sceneFrame(all, first?.rootComposeSceneId);
  const plan = planGroup(
    ids,
    all,
    w,
    h,
    (id) => !!owningCompositeId(RTYPE, id)
  );
  return 'blocked' in plan ? plan.blocked : 'none';
}

/** Wrap the layers `ids` in a new group layer and select it — one undo
 *  step. False when they can't be grouped. */
export function groupLayers(ids: readonly string[]): boolean {
  const all = composeAllNow();
  const first = all.find((l) => ids.includes(l.id));
  const { w, h } = sceneFrame(all, first?.rootComposeSceneId);
  const plan = planGroup(
    ids,
    all,
    w,
    h,
    (id) => !!owningCompositeId(RTYPE, id)
  );
  if ('blocked' in plan) return false;
  const st = useProjectStore.getState();
  const stSel = useSelectionStore.getState();
  const taken = new Set(
    all.filter((l) => l.rootComposeSceneId === plan.sceneId).map((l) => l.name)
  );
  const group = {
    id: randomUUID(),
    projectId: st.projectId ?? '',
    rootComposeSceneId: plan.sceneId,
    cameraNodeId: null,
    parentId: plan.parentId,
    name: uniqueName(
      i18n.t('kinds:layerName.group', { defaultValue: 'Group Layer' }),
      taken
    ),
    kind: 'group',
    assetId: null,
    config: {},
    ...plan.group,
    rotation: 0,
    anchorH: 'left',
    anchorV: 'top',
    orderKey: plan.orderKey,
    visible: true,
  } as ComposeLayerRecord;
  void commitGroupLayers(group, plan.children);
  stSel.setSelection(RTYPE, [group.id]);
  return true;
}

/** Whether `id` is a group that Ungroup can dissolve. */
export function canUngroupNow(id: string): boolean {
  const all = composeAllNow();
  const layer = all.find((l) => l.id === id);
  if (!layer) return false;
  const { w, h } = sceneFrame(all, layer.rootComposeSceneId);
  return !!planUngroup(id, all, w, h, compositeBlocked);
}

const compositeBlocked = (id: string) =>
  isCompositeRoot(RTYPE, id) || !!owningCompositeId(RTYPE, id);

/** Ungroup every group among `ids`: each group's children move into its
 *  place and the group goes — one undo step; the children end up selected.
 *  False when none of them is a group that can be ungrouped. */
export function ungroupLayers(ids: readonly string[]): boolean {
  const all = composeAllNow();
  const byId = new Map(all.map((l) => [l.id, l]));
  // A group inside another one being ungrouped goes along as it is.
  const outer = topmostIds(
    ids.filter((id) => byId.get(id)?.kind === 'group'),
    (id) => byId.get(id)?.parentId ?? null
  );
  const plans = outer
    .map((id) => {
      const layer = byId.get(id);
      if (!layer) return null;
      const { w, h } = sceneFrame(all, layer.rootComposeSceneId);
      return planUngroup(id, all, w, h, compositeBlocked);
    })
    .filter((p): p is UngroupPlan => !!p);
  if (!plans.length) return false;
  void commitUngroupLayer(plans);
  const kids = plans.flatMap((p) => p.children.map((c) => c.id));
  const st = useSelectionStore.getState();
  if (kids.length) st.setSelection(RTYPE, kids);
  else st.clearSelection(RTYPE);
  return true;
}
