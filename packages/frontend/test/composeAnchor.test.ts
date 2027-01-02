/**
 * Compose layer anchors on one axis: start (left / top), end (right / bottom)
 * and centre (the layer's centre offset from the parent's centre). Rendering,
 * hit-testing and resizing all go through the same edge ↔ offset helpers, and
 * '%' values measure against the parent's box.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const writes = vi.hoisted(() => ({
  commitLayerPatch: vi.fn(),
  previewLayerFields: vi.fn(),
}));
vi.mock('../src/mesh/layerWrites', () => writes);

import {
  anchorCss,
  anchorFromEdge,
  edgeFromAnchor,
} from '../src/components/editor/composeAnchor';
import {
  layerFrame,
  parentPxSize,
} from '../src/components/editor/composeHitTest';
import { startResize } from '../src/components/editor/composeLayerInteractions';
import { useComposeViewStore } from '../src/store/composeViewStore';
import type { ComposeLayerRecord } from '../src/api/client';
import { asDoc } from '../../shared/test/helpers/docs';

const L = (
  o: Partial<ComposeLayerRecord> & { id: string }
): ComposeLayerRecord =>
  asDoc('compose_layer', {
    parentId: null,
    orderKey: 'a',
    rootComposeSceneId: 'cs',
    kind: 'image',
    name: o.id,
    config: {},
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    rotation: 0,
    anchorH: 'left',
    anchorV: 'top',
    visible: true,
    ...o,
  });

describe('edgeFromAnchor / anchorFromEdge', () => {
  it('start, end and centre', () => {
    expect(edgeFromAnchor('left', 10, 100, 1000)).toBe(10);
    expect(edgeFromAnchor('right', 10, 100, 1000)).toBe(890);
    expect(edgeFromAnchor('center', 10, 100, 1000)).toBe(460);
    expect(edgeFromAnchor('center', 0, 100, 1000)).toBe(450);
    expect(edgeFromAnchor('bottom', 0, 100, 500)).toBe(400);
  });

  it('are inverses', () => {
    for (const a of ['left', 'center', 'right', 'top', 'bottom'])
      expect(anchorFromEdge(a, edgeFromAnchor(a, 37, 120, 800), 120, 800)).toBe(
        37
      );
  });
});

describe('anchorCss', () => {
  it('sets the anchored side; centre uses calc on the start side', () => {
    expect(anchorCss('h', 'left', '10px', '50%')).toEqual({ left: '10px' });
    expect(anchorCss('v', 'bottom', '5%', '20px')).toEqual({ bottom: '5%' });
    expect(anchorCss('h', 'center', '10px', '50%')).toEqual({
      left: 'calc(50% - (50%) / 2 + (10px))',
    });
  });
});

describe('hit-test frame', () => {
  it('a centred child sits in the middle of its parent, in % of the parent', () => {
    const g = L({ id: 'g', x: 100, y: 100, width: 400, height: 200 });
    const c = L({
      id: 'c',
      parentId: 'g',
      anchorH: 'center',
      anchorV: 'center',
      width: 50,
      height: 50,
      config: { widthUnit: '%', heightUnit: '%' },
    });
    const byId = new Map([g, c].map((l) => [l.id, l]));
    const f = layerFrame({ width: 1920, height: 1080 }, c, byId);
    expect(f.cx).toBeCloseTo(300); // 100 + 400 / 2
    expect(f.cy).toBeCloseTo(200);
    expect(f.hx).toBeCloseTo(100); // 50 % of 400, halved
  });

  it('parentPxSize is the parent box, or the frame at the top', () => {
    const g = L({
      id: 'g',
      width: 50,
      height: 50,
      config: { widthUnit: '%', heightUnit: '%' },
    });
    const c = L({ id: 'c', parentId: 'g' });
    expect(parentPxSize(c, [g, c], 1000, 600)).toEqual({ w: 500, h: 300 });
    expect(parentPxSize(g, [g, c], 1000, 600)).toEqual({ w: 1000, h: 600 });
  });
});

describe('resize keeps the opposite edge, whatever the anchor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useComposeViewStore.setState({ composeSnapEnabled: false });
  });

  const drag = (layer: ComposeLayerRecord, edge: 'e' | 'w', dx: number) => {
    const patches: Partial<ComposeLayerRecord>[] = [];
    startResize(
      { clientX: 0, clientY: 0 },
      layer,
      edge,
      (p) => patches.push(p),
      {
        width: 1000,
        height: 1000,
        angle: 0,
        scale: 1,
      } as never
    );
    window.dispatchEvent(
      new MouseEvent('pointermove', { clientX: dx, clientY: 0 })
    );
    window.dispatchEvent(new MouseEvent('pointerup'));
    return patches.at(-1)!;
  };

  it('left anchor, east edge: grows, x stays', () => {
    expect(drag(L({ id: 'a', x: 100 }), 'e', 50)).toMatchObject({
      width: 150,
      x: 100,
    });
  });

  it('right anchor, east edge: grows to the right, the left edge stays', () => {
    // left edge = 1000 - 100 - 100 = 800; new right edge 950 → x = 50
    expect(
      drag(L({ id: 'a', x: 100, anchorH: 'right' }), 'e', 50)
    ).toMatchObject({
      width: 150,
      x: 50,
    });
  });

  it('centre anchor, west edge: the right edge stays, the centre moves', () => {
    // box 450..550; left → 400: width 150, centre 475 → x = 475 - 500 = -25
    expect(drag(L({ id: 'a', anchorH: 'center' }), 'w', -50)).toMatchObject({
      width: 150,
      x: -25,
    });
  });

  it('keeps % units in %', () => {
    const p = drag(
      L({ id: 'a', x: 10, width: 10, config: { xUnit: '%', widthUnit: '%' } }),
      'e',
      100
    );
    expect(p.width).toBeCloseTo(20);
    expect(p.x).toBeCloseTo(10);
  });
});
