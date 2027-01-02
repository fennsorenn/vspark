/** composeArrange: even spacing and average sizes for selected layers. */
import { describe, expect, it } from 'vitest';
import {
  arrangeLayers,
  canArrange,
} from '../src/components/editor/composeArrange';
import type { ComposeLayerRecord } from '../src/api/client';
import { asDoc } from '../../shared/test/helpers/docs';

const FW = 1000;
const FH = 500;

function rec(
  id: string,
  over: Partial<ComposeLayerRecord> = {}
): ComposeLayerRecord {
  return asDoc('compose_layer', {
    id,
    kind: 'image',
    parentId: null,
    rootComposeSceneId: 'scene',
    anchorH: 'left',
    anchorV: 'top',
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    rotation: 0,
    visible: true,
    config: {},
    ...over,
  });
}
const run = (
  mode: Parameters<typeof arrangeLayers>[0],
  layers: ComposeLayerRecord[],
  ids = layers.map((l) => l.id)
) => Object.fromEntries(arrangeLayers(mode, ids, layers, FW, FH));

describe('spacing', () => {
  // a: 0–100, b: 150–350 (200 wide), c: 500–550 (50 wide). Span 0–550,
  // widths 350 → two gaps of 100.
  const row = [
    rec('a', { x: 0 }),
    rec('b', { x: 150, width: 200 }),
    rec('c', { x: 500, width: 50 }),
  ];

  it('equal gaps: the outermost stay, the middle one moves', () => {
    expect(run('gapsH', row)).toEqual({ b: { x: 200 } });
  });

  it('equal centres: centres 50 and 525 → the middle centre at 287.5', () => {
    expect(run('centresH', row)).toEqual({ b: { x: 187.5 } });
  });

  it('orders by position, not by selection order', () => {
    expect(run('gapsH', row, ['c', 'a', 'b'])).toEqual({ b: { x: 200 } });
  });

  it('vertical, with a bottom anchor and % units', () => {
    const col = [
      rec('a', { y: 0 }),
      rec('b', { y: 10 }),
      rec('c', { anchorV: 'bottom', y: 0 }), // bottom edge at 500: top 400
    ];
    // Span 0–500, heights 300 → gaps 100: b's top at 200.
    expect(run('gapsV', col)).toEqual({ b: { y: 200 } });
    const pct = [
      rec('a'),
      rec('b', { y: 2, config: { yUnit: '%' } }),
      rec('c', { y: 400 }),
    ];
    // Same span; b at 40 % = 200 px.
    expect(run('gapsV', pct)).toEqual({ b: { y: 40 } });
  });

  it('a right-anchored layer keeps its anchor', () => {
    const r = [
      rec('a'),
      rec('b', { anchorH: 'right', x: 800 }),
      rec('c', { x: 900 }),
    ];
    // b's left edge is 1000 - 800 - 100 = 100; the gaps put it at 450 → x 450 from the right.
    expect(run('gapsH', r)).toEqual({ b: { x: 450 } });
  });

  it('needs three unlocked layers in one parent; locked ones are left out', () => {
    expect(canArrange('gapsH', ['a', 'b'], row)).toBe(false);
    expect(canArrange('gapsH', ['a', 'b', 'c'], row)).toBe(true);
    const locked = [
      ...row.slice(0, 2),
      rec('c', { x: 500, width: 50, config: { locked: true } }),
    ];
    expect(canArrange('gapsH', ['a', 'b', 'c'], locked)).toBe(false);
    expect(run('gapsH', locked)).toEqual({});
  });

  it('arranges each parent on its own', () => {
    const group = rec('g', { kind: 'group', width: 500, height: 500 });
    const kids = [
      rec('k1', { parentId: 'g', x: 0 }),
      rec('k2', { parentId: 'g', x: 50 }),
      rec('k3', { parentId: 'g', x: 400 }),
    ];
    // Inside the 500-wide group: span 0–500, widths 300 → k2 at 200.
    expect(
      run('gapsH', [group, ...kids, ...row], ['k1', 'k2', 'k3', 'a', 'b', 'c'])
    ).toEqual({
      k2: { x: 200 },
      b: { x: 200 },
    });
  });
});

describe('same size (average)', () => {
  it('every layer gets the average width, keeping its centre', () => {
    const l = [
      rec('a', { x: 0, width: 100 }),
      rec('b', { x: 300, width: 300 }),
    ];
    // Average 200: a's centre 50 → x -50; b's centre 450 → x 350.
    expect(run('sameWidth', l)).toEqual({
      a: { width: 200, x: -50 },
      b: { width: 200, x: 350 },
    });
  });

  it('works in % and leaves a layer of the average size alone', () => {
    const l = [
      rec('a', { height: 20, config: { heightUnit: '%' } }), // 100 px
      rec('b', { height: 200 }),
      rec('c', { height: 150 }),
    ];
    // Average 150 px: a → 30 %, centred at 50 → y -25; b → y 25.
    expect(run('sameHeight', l)).toEqual({
      a: { height: 30, y: -25 },
      b: { height: 150, y: 25 },
    });
  });
});
