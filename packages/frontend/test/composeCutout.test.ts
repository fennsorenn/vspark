/**
 * Cut-out layers: which siblings a cut-out masks, and the mask that leaves
 * its box see-through (composeCutout).
 */
import { describe, it, expect } from 'vitest';
import type { ComposeLayerRecord } from '../src/api/client';
import {
  cutoutInsetsOf,
  cutoutInsetsVersion,
  cutoutMask,
  cutoutsAbove,
  setCutoutInsets,
  subscribeCutoutInsets,
  type CutoutInsets,
} from '../src/components/editor/composeCutout';

const layer = (over: Partial<ComposeLayerRecord>): ComposeLayerRecord =>
  ({
    id: 'l',
    projectId: 'p',
    rootComposeSceneId: 's',
    cameraNodeId: null,
    parentId: null,
    name: 'L',
    kind: 'image',
    assetId: null,
    config: {},
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    rotation: 0,
    anchorH: 'left',
    anchorV: 'top',
    orderKey: 'a',
    visible: true,
    ...over,
  }) as ComposeLayerRecord;

describe('cut-outs', () => {
  it('cut the layers below them, not the ones above; hidden ones cut nothing', () => {
    const bg = layer({ id: 'bg' });
    const c1 = layer({ id: 'c1', kind: 'cutout' });
    const mid = layer({ id: 'mid' });
    const c2 = layer({ id: 'c2', kind: 'cutout' });
    const off = layer({ id: 'off', kind: 'cutout', visible: false });
    const top = layer({ id: 'top' });
    const above = cutoutsAbove([bg, c1, mid, c2, off, top]);
    expect(above.map((a) => a.map((c) => c.id))).toEqual([
      ['c1', 'c2'],
      ['c2'],
      ['c2'],
      [],
      [],
      [],
    ]);
  });

  it('a graph-driven visible override wins over the saved flag (audit 2026-12-22)', () => {
    const bg = layer({ id: 'bg' });
    const hiddenByGraph = layer({ id: 'g1', kind: 'cutout' });
    const shownByGraph = layer({ id: 'g2', kind: 'cutout', visible: false });
    const above = cutoutsAbove([bg, hiddenByGraph, shownByGraph], {
      g1: false,
      g2: true,
    });
    expect(above[0]!.map((c) => c.id)).toEqual(['g2']);
  });

  it('no cut-out: no mask', () => {
    expect(cutoutMask([])).toBeUndefined();
  });

  it('a px hole at the layer position; holes add up', () => {
    const m = cutoutMask([
      layer({ kind: 'cutout', x: 40, y: 60, width: 1400, height: 800 }),
      layer({
        kind: 'cutout',
        x: 20,
        y: 30,
        width: 300,
        height: 200,
        anchorH: 'right',
        anchorV: 'bottom',
      }),
    ])!;
    expect(m.maskPosition).toBe(
      '0 0, left calc(0% + 40px) top calc(0% + 60px), right calc(0% + 20px) bottom calc(0% + 30px)'
    );
    expect(m.maskSize).toBe(
      '100% 100%, calc(0% + 1400px) calc(0% + 800px), calc(0% + 300px) calc(0% + 200px)'
    );
    expect(m.maskComposite).toBe('subtract, add');
    expect(m.WebkitMaskComposite).toBe('source-out, source-over');
    expect(String(m.maskImage).split('linear-gradient').length - 1).toBe(3);
  });

  it('percent sizes and a centred anchor land where the layer does', () => {
    // A 50%-wide hole at 10% from the left: 10% of the box is q × (box −
    // hole) with q = 0.1 / 0.5.
    const m = cutoutMask([
      layer({
        kind: 'cutout',
        x: 10,
        width: 50,
        y: 0,
        height: 100,
        config: { xUnit: '%', widthUnit: '%' },
      }),
    ])!;
    expect(String(m.maskPosition)).toContain('left calc(20% + 0px)');
    expect(String(m.maskSize)).toContain('calc(50% + 0px) calc(0% + 100px)');
    // Centred 200px wide, 50px right of the centre: 50% of (box − 200) + 50.
    const c = cutoutMask([
      layer({ kind: 'cutout', x: 50, width: 200, anchorH: 'center' }),
    ])!;
    expect(String(c.maskPosition)).toContain('left calc(50% + 50px)');
  });

  it('a framed cut-out cuts only its inside: the box shrunk by the insets', () => {
    const ins: Record<string, CutoutInsets> = {
      a: { top: 46, right: 14, bottom: 14, left: 14 },
      b: { top: 0, right: 5, bottom: 0, left: 10 },
    };
    const m = cutoutMask(
      [
        layer({
          id: 'a',
          kind: 'cutout',
          x: 40,
          y: 60,
          width: 1400,
          height: 800,
        }),
        layer({
          id: 'b',
          kind: 'cutout',
          x: 20,
          y: 30,
          width: 300,
          height: 200,
          anchorH: 'right',
          anchorV: 'bottom',
        }),
        layer({ id: 'c', kind: 'cutout', x: 1, y: 2, width: 3, height: 4 }),
      ],
      (id) => ins[id]
    )!;
    expect(m.maskPosition).toBe(
      '0 0, left calc(0% + 54px) top calc(0% + 106px), ' +
        // From the right edge: the right inset moves it in.
        'right calc(0% + 25px) bottom calc(0% + 30px), ' +
        // No insets: the whole box, as before.
        'left calc(0% + 1px) top calc(0% + 2px)'
    );
    expect(m.maskSize).toBe(
      '100% 100%, max(0px, calc(0% + 1372px)) max(0px, calc(0% + 740px)), ' +
        'max(0px, calc(0% + 285px)) calc(0% + 200px), ' +
        'calc(0% + 3px) calc(0% + 4px)'
    );
  });

  it('insets with percent sizes and a centred anchor', () => {
    // 50% wide at 10%, 10px off each side: q = 0.1 / 0.5, the px part
    // 10 + 0.2 × (−20).
    const p = cutoutMask(
      [
        layer({
          kind: 'cutout',
          x: 10,
          width: 50,
          config: { xUnit: '%', widthUnit: '%' },
        }),
      ],
      () => ({ top: 0, right: 10, bottom: 0, left: 10 })
    )!;
    expect(String(p.maskPosition)).toContain('left calc(20% + 6px)');
    expect(String(p.maskSize)).toContain('max(0px, calc(50% + -20px))');
    // Centred 200px wide, 50px right of the centre, insets 10 / 30: starts at
    // −100 + 50 + 10 px from the centre line, 160px wide.
    const c = cutoutMask(
      [layer({ kind: 'cutout', x: 50, width: 200, anchorH: 'center' })],
      () => ({ top: 0, right: 30, bottom: 0, left: 10 })
    )!;
    expect(String(c.maskPosition)).toContain('left calc(50% + 40px)');
    expect(String(c.maskSize)).toContain('max(0px, calc(0% + 160px))');
  });

  it('measured insets: set, unchanged, cleared only by their owner', () => {
    const one = {};
    const two = {};
    let calls = 0;
    const off = subscribeCutoutInsets(() => calls++);
    const v0 = cutoutInsetsVersion();
    const i = { top: 1, right: 2, bottom: 3, left: 4 };
    setCutoutInsets('x', i, one);
    expect(cutoutInsetsOf('x')).toEqual(i);
    // The same values (within half a px) change nothing.
    setCutoutInsets('x', { ...i, top: 1.2 }, two);
    expect(calls).toBe(1);
    // `two` measured last: `one` going away keeps the value.
    setCutoutInsets('x', null, one);
    expect(cutoutInsetsOf('x')).toEqual(i);
    setCutoutInsets('x', null, two);
    expect(cutoutInsetsOf('x')).toBeUndefined();
    expect(calls).toBe(2);
    expect(cutoutInsetsVersion()).toBe(v0 + 2);
    off();
  });
});
