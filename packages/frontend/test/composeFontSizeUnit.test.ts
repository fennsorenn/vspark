/**
 * A text layer's font size can be in % of its own height, so text inside an
 * alert built in % scales when the alert is resized. Switching the unit in
 * the properties converts the value through the layer's px height, which is
 * resolved through the '%' sizes of the layer and its ancestors.
 */
import { describe, it, expect } from 'vitest';
import {
  convertFontSize,
  layerPxSize,
} from '../src/components/editor/composeHitTest';
import type { ComposeLayerRecord } from '../src/api/client';
import { asDoc } from '../../shared/test/helpers/docs';

const L = (
  id: string,
  parentId: string | null,
  width: number,
  height: number,
  config: Record<string, unknown> = {}
): ComposeLayerRecord =>
  asDoc('compose_layer', {
    id,
    parentId,
    orderKey: 'a',
    rootComposeSceneId: 'cs',
    kind: 'text',
    name: id,
    config,
    x: 0,
    y: 0,
    width,
    height,
    rotation: 0,
    anchorH: 'left',
    anchorV: 'top',
    visible: true,
  });

const PCT = { widthUnit: '%', heightUnit: '%' };

describe('layerPxSize', () => {
  it('takes a px layer as it is', () => {
    const a = L('a', null, 320, 350);
    expect(layerPxSize(a, [a], 1920, 1080)).toEqual({ w: 320, h: 350 });
  });

  it('resolves % through the parent chain', () => {
    const group = L('g', null, 320, 350);
    const caption = L('c', 'g', 100, 20, PCT);
    expect(layerPxSize(caption, [group, caption], 1920, 1080)).toEqual({
      w: 320,
      h: 70,
    });
  });

  it('resolves a % root against the compose frame', () => {
    const group = L('g', null, 50, 50, PCT);
    const caption = L('c', 'g', 50, 10, PCT);
    expect(layerPxSize(caption, [group, caption], 1920, 1080)).toEqual({
      w: 480,
      h: 54,
    });
  });

  it('stops on a parent cycle', () => {
    const a = L('a', 'b', 50, 50, PCT);
    const b = L('b', 'a', 50, 50, PCT);
    expect(() => layerPxSize(a, [a, b], 100, 100)).not.toThrow();
  });
});

describe('convertFontSize', () => {
  it('px → % of the height, to one decimal', () => {
    expect(convertFontSize(40, 100, '%')).toBe(40);
    expect(convertFontSize(16, 70, '%')).toBe(22.9);
  });

  it('% → whole px, at least 1', () => {
    expect(convertFontSize(40, 100, 'px')).toBe(40);
    expect(convertFontSize(22.9, 70, 'px')).toBe(16);
    expect(convertFontSize(0.1, 10, 'px')).toBe(1);
  });
});
