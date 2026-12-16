/**
 * Cut-out layers: which siblings a cut-out masks, and the mask that leaves
 * its box see-through (composeCutout).
 */
import { describe, it, expect } from 'vitest';
import type { ComposeLayerRecord } from '../src/api/client';
import {
  cutoutMask,
  cutoutsAbove,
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
});
