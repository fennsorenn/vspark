/**
 * Group selection and Ungroup (B24, COMP-12, decision 39): the position
 * maths (nothing moves on screen, units kept), the rules for what can be
 * grouped, one undo step each, and Ctrl+G / Ctrl+Shift+G by physical key.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { docsOf, seedEditor, testPeer } from './helpers/mesh';
import { useSelectionStore } from '../src/store/selectionStore';
import type { ComposeLayerRecord } from '../src/api/client';
import {
  groupBlockedNow,
  groupLayers,
  planGroup,
  planUngroup,
  ungroupLayers,
} from '../src/components/editor/composeGroup';
import { groupKey } from '../src/components/editor/composeKeys';
import { asDoc } from '../../shared/test/helpers/docs';
import { withParent } from '@fennsorenn/mesh';
import { parentIdOf } from '../src/mesh/tree';

const layer = (
  id: string,
  parentId: string | null,
  extra: Partial<ComposeLayerRecord> = {}
): ComposeLayerRecord =>
  asDoc('compose_layer', {
    id,
    projectId: 'p1',
    rootComposeSceneId: 'cs',
    cameraNodeId: null,
    parentId,
    name: id,
    kind: 'text',
    assetId: null,
    config: {},
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    rotation: 0,
    anchorH: 'left',
    anchorV: 'top',
    orderKey: 'a0',
    visible: true,
    ...extra,
  });

const scene = layer('cs', null, {
  kind: 'compose_scene',
  name: 'Overlay',
  width: 1920,
  height: 1080,
});

/** The layer's box on screen (stage px), unrotated corners' centre and size
 *  plus its absolute rotation — enough to tell whether it moved. */
function screenBox(id: string, layers: readonly ComposeLayerRecord[]) {
  const byId = new Map(layers.map((l) => [l.id, l]));
  const chain: ComposeLayerRecord[] = [];
  for (let l = byId.get(id); l && l.kind !== 'compose_scene'; )
    (chain.unshift(l), (l = byId.get(parentIdOf(l))));
  // Walk down from the stage: each level's centre in screen px and angle.
  let pw = 1920;
  let ph = 1080;
  let originX = 0; // the parent box's top-left on screen…
  let originY = 0;
  let angle = 0; // …and its rotation (radians)
  let cx = 0;
  let cy = 0;
  let w = 0;
  let h = 0;
  for (const l of chain) {
    const px = (v: number, u: string, b: number) =>
      l.config[u] === '%' ? (v / 100) * b : v;
    w = px(l.width, 'widthUnit', pw);
    h = px(l.height, 'heightUnit', ph);
    const xv = px(l.x, 'xUnit', pw);
    const yv = px(l.y, 'yUnit', ph);
    const left =
      l.anchorH === 'center'
        ? (pw - w) / 2 + xv
        : l.anchorH === 'right'
          ? pw - xv - w
          : xv;
    const top =
      l.anchorV === 'center'
        ? (ph - h) / 2 + yv
        : l.anchorV === 'bottom'
          ? ph - yv - h
          : yv;
    // Local centre → screen, through the parent's rotation about its centre.
    const lx = left + w / 2 - pw / 2;
    const ly = top + h / 2 - ph / 2;
    const pcx = originX;
    const pcy = originY;
    cx = pcx + lx * Math.cos(angle) - ly * Math.sin(angle);
    cy = pcy + lx * Math.sin(angle) + ly * Math.cos(angle);
    angle += (l.rotation * Math.PI) / 180;
    originX = cx;
    originY = cy;
    pw = w;
    ph = h;
  }
  const deg = ((((angle * 180) / Math.PI) % 360) + 360) % 360;
  return { cx: cx + 960, cy: cy + 540, w, h, deg };
}

function expectSameBox(
  a: ReturnType<typeof screenBox>,
  b: ReturnType<typeof screenBox>
) {
  for (const k of ['cx', 'cy', 'w', 'h'] as const)
    expect(b[k]).toBeCloseTo(a[k], 6);
  const d = Math.abs(a.deg - b.deg) % 360;
  expect(Math.min(d, 360 - d)).toBeCloseTo(0, 6);
}

/** A layer moved into `parentId` with a plan's changes. */
const under = (
  l: ComposeLayerRecord,
  parentId: string,
  c: { patch: Partial<ComposeLayerRecord>; orderKey: string }
): ComposeLayerRecord =>
  withParent(
    { ...l, ...c.patch, orderKey: c.orderKey },
    { rtype: 'compose_layer', id: parentId }
  );

/** Apply a plan to a layer list (what the writes would do). */
function applyGroup(
  layers: ComposeLayerRecord[],
  plan: Exclude<ReturnType<typeof planGroup>, { blocked: unknown }>
): ComposeLayerRecord[] {
  const group = layer('G', plan.parentId, {
    kind: 'group',
    ...plan.group,
    orderKey: plan.orderKey,
  });
  return [
    ...layers.map((l) => {
      const c = plan.children.find((x) => x.id === l.id);
      return c ? under(l, 'G', c) : l;
    }),
    group,
  ];
}

describe('planGroup / planUngroup (position maths)', () => {
  const layers = [
    scene,
    layer('px', null, { x: 100, y: 50, width: 200, height: 100 }),
    // % units, anchored bottom-right
    layer('pct', null, {
      x: 10,
      y: 20,
      width: 25,
      height: 10,
      anchorH: 'right',
      anchorV: 'bottom',
      config: {
        xUnit: '%',
        yUnit: '%',
        widthUnit: '%',
        heightUnit: '%',
      },
      orderKey: 'a1',
    }),
    // centred and rotated
    layer('rot', null, {
      x: -200,
      y: 100,
      width: 300,
      height: 60,
      rotation: 30,
      anchorH: 'center',
      anchorV: 'center',
      orderKey: 'a2',
    }),
  ];
  const ids = ['px', 'pct', 'rot'];

  it('fits the group around its children and keeps them on screen', () => {
    const plan = planGroup(ids, layers, 1920, 1080);
    if ('blocked' in plan) throw new Error(plan.blocked);
    expect(plan.parentId).toBe('cs');
    // The bounding box starts at the left-most / top-most edge drawn.
    expect(plan.group.x).toBeCloseTo(100, 6);
    expect(plan.group.y).toBeCloseTo(50, 6);
    const after = applyGroup(layers, plan);
    for (const id of ids)
      expectSameBox(screenBox(id, layers), screenBox(id, after));
  });

  it('keeps each child’s units and anchors', () => {
    const plan = planGroup(ids, layers, 1920, 1080);
    if ('blocked' in plan) throw new Error(plan.blocked);
    const after = applyGroup(layers, plan);
    const pct = after.find((l) => l.id === 'pct')!;
    expect(pct.config.widthUnit).toBe('%');
    expect(pct.anchorH).toBe('right');
    // 25% of 1920 px is 480 px; now a share of the group's width.
    expect((pct.width / 100) * plan.group.width).toBeCloseTo(480, 6);
  });

  it('keeps the children’s stack order and takes the front-most’s place', () => {
    const plan = planGroup(ids, layers, 1920, 1080);
    if ('blocked' in plan) throw new Error(plan.blocked);
    expect(plan.children.map((c) => c.id)).toEqual(['px', 'pct', 'rot']);
    const keys = plan.children.map((c) => c.orderKey);
    expect([...keys].sort()).toEqual(keys);
    expect(plan.orderKey).toBe('a2');
  });

  it('ungroups back to the same screen boxes, also from a rotated group', () => {
    const plan = planGroup(ids, layers, 1920, 1080);
    if ('blocked' in plan) throw new Error(plan.blocked);
    const grouped = applyGroup(layers, plan).map((l) =>
      // Turn and move the group after grouping: the children follow it.
      l.id === 'G' ? { ...l, rotation: 45, x: l.x + 40 } : l
    );
    const un = planUngroup('G', grouped, 1920, 1080);
    expect(un).not.toBeNull();
    const after = grouped
      .filter((l) => l.id !== 'G')
      .map((l) => {
        const c = un!.children.find((x) => x.id === l.id);
        return c ? under(l, un!.parentId, c) : l;
      });
    for (const id of ids)
      expectSameBox(screenBox(id, grouped), screenBox(id, after));
    // The rotation is folded into each child.
    expect(after.find((l) => l.id === 'px')!.rotation).toBeCloseTo(45, 6);
    expect(after.find((l) => l.id === 'pct')!.config.xUnit).toBe('%');
  });

  it('puts the children in the group’s place in the stack', () => {
    const ls = [
      scene,
      layer('back', null, { orderKey: 'a1' }),
      layer('G', null, { kind: 'group', orderKey: 'a2' }),
      layer('front', null, { orderKey: 'a3' }),
      layer('k1', 'G', { orderKey: 'a1' }),
      layer('k2', 'G', { orderKey: 'a2' }),
    ];
    const un = planUngroup('G', ls, 1920, 1080)!;
    const [k1, k2] = un.children.map((c) => c.orderKey);
    expect(k1! > 'a1' && k1! < k2! && k2! < 'a3').toBe(true);
  });

  it('refuses layers in different parents, locked layers and parts', () => {
    const ls = [
      scene,
      layer('g', null, { kind: 'group' }),
      layer('a', null),
      layer('b', 'g'),
      layer('locked', null, { config: { locked: true } }),
    ];
    expect(planGroup(['a', 'b'], ls, 1920, 1080)).toEqual({
      blocked: 'parent',
    });
    expect(planGroup(['a', 'locked'], ls, 1920, 1080)).toEqual({
      blocked: 'locked',
    });
    expect(planGroup(['a'], ls, 1920, 1080, (id) => id === 'a')).toEqual({
      blocked: 'composite',
    });
    // A layer inside another chosen one goes along with it.
    expect('blocked' in planGroup(['g', 'b', 'a'], ls, 1920, 1080)).toBe(false);
    expect(planUngroup('a', ls, 1920, 1080)).toBeNull();
  });
});

describe('groupLayers / ungroupLayers (documents)', () => {
  beforeEach(() => {
    seedEditor({
      projectId: 'p1',
      composeLayers: [
        scene,
        layer('a', null, { x: 100, y: 100, orderKey: 'a1' }),
        layer('b', null, { x: 400, y: 300, orderKey: 'a2' }),
        layer('c', null, { x: 900, y: 50, orderKey: 'a3' }),
      ],
    });
    useSelectionStore.getState().clearSelection('compose_layer');
  });
  const docs = () => docsOf<ComposeLayerRecord>('compose_layer');
  const doc = (id: string) => docs().find((l) => l.id === id)!;

  it('groups as one undo step and selects the group', () => {
    expect(groupBlockedNow(['a', 'b'])).toBe('none');
    expect(groupLayers(['a', 'b'])).toBe(true);
    const group = docs().find((l) => l.kind === 'group')!;
    expect(group).toMatchObject({
      x: 100,
      y: 100,
      width: 400,
      height: 300,
      name: 'Group Layer',
    });
    expect(doc('a')).toMatchObject({ x: 0, y: 0 });
    expect(parentIdOf(doc('a'))).toBe(group.id);
    expect(doc('b')).toMatchObject({ x: 300, y: 200 });
    expect(parentIdOf(doc('b'))).toBe(group.id);
    expect(parentIdOf(doc('c'))).toBe('cs');
    expect(useSelectionStore.getState().selections.compose_layer?.ids).toEqual([
      group.id,
    ]);

    testPeer().undo();
    expect(docs().some((l) => l.kind === 'group')).toBe(false);
    expect(doc('a')).toMatchObject({ x: 100, y: 100 });
    expect(parentIdOf(doc('a'))).toBe('cs');
    expect(doc('b')).toMatchObject({ x: 400, y: 300 });
    expect(parentIdOf(doc('b'))).toBe('cs');
  });

  it('ungroups as one undo step and selects the children', () => {
    groupLayers(['a', 'b']);
    const group = docs().find((l) => l.kind === 'group')!;
    expect(ungroupLayers([group.id])).toBe(true);
    expect(docs().some((l) => l.kind === 'group')).toBe(false);
    expect(doc('a')).toMatchObject({ x: 100, y: 100 });
    expect(parentIdOf(doc('a'))).toBe('cs');
    expect(doc('b')).toMatchObject({ x: 400, y: 300 });
    expect(parentIdOf(doc('b'))).toBe('cs');
    expect(
      [
        ...(useSelectionStore.getState().selections.compose_layer?.ids ?? []),
      ].sort()
    ).toEqual(['a', 'b']);

    testPeer().undo();
    expect(docs().find((l) => l.id === group.id)?.kind).toBe('group');
    expect(doc('a')).toMatchObject({ x: 0, y: 0 });
    expect(parentIdOf(doc('a'))).toBe(group.id);
    expect(doc('b')).toMatchObject({ x: 300, y: 200 });
    expect(parentIdOf(doc('b'))).toBe(group.id);
  });

  it('does nothing when the layers can’t be grouped', () => {
    groupLayers(['a', 'b']);
    const group = docs().find((l) => l.kind === 'group')!;
    expect(groupBlockedNow(['a', 'c'])).toBe('parent');
    expect(groupLayers(['a', 'c'])).toBe(false);
    expect(docs().filter((l) => l.kind === 'group')).toHaveLength(1);
    expect(ungroupLayers(['c'])).toBe(false);
    expect(parentIdOf(doc('a'))).toBe(group.id);
  });
});

describe('Ctrl+G / Ctrl+Shift+G', () => {
  const k = (init: KeyboardEventInit) => new KeyboardEvent('keydown', init);
  it('matches by physical key', () => {
    expect(groupKey(k({ code: 'KeyG', key: 'g', ctrlKey: true }))).toBe(
      'group'
    );
    expect(
      groupKey(k({ code: 'KeyG', key: 'G', ctrlKey: true, shiftKey: true }))
    ).toBe('ungroup');
    expect(groupKey(k({ code: 'KeyG', metaKey: true }))).toBe('group');
    expect(groupKey(k({ code: 'KeyG' }))).toBeNull();
    expect(groupKey(k({ code: 'KeyG', ctrlKey: true, altKey: true }))).toBe(
      null
    );
    expect(groupKey(k({ code: 'KeyH', key: 'g', ctrlKey: true }))).toBeNull();
  });
});
