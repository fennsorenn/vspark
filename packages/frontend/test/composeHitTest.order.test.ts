/**
 * Click picking returns layers front-most first in PAINT order: siblings as
 * they are listed (back to front), and a group's children inside that group's
 * slot, wherever the list has them.
 */
import { describe, it, expect } from 'vitest';
import { layersAtClientPoint } from '../src/components/editor/composeHitTest';
import type { ComposeLayerRecord } from '../src/api/client';
import { asDoc } from '../../shared/test/helpers/docs';

const L = (id: string, parentId: string | null = null): ComposeLayerRecord =>
  asDoc('compose_layer', {
    id,
    parentId,
    rootComposeSceneId: 'cs',
    kind: 'image',
    name: id,
    config: {},
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    rotation: 0,
    anchorH: 'left',
    anchorV: 'top',
    visible: true,
  });

const rect = { left: 0, top: 0, width: 100, height: 100 } as DOMRect;

describe('layersAtClientPoint order', () => {
  it('puts the last sibling first', () => {
    const hits = layersAtClientPoint(rect, [L('back'), L('front')], 50, 50);
    expect(hits).toEqual(['front', 'back']);
  });

  it("keeps a group's children in the group's slot", () => {
    // Parents before children: the child is listed last, but it is inside the
    // back group.
    const layers = [L('group'), L('sibling'), L('child', 'group')];
    expect(layersAtClientPoint(rect, layers, 50, 50)).toEqual([
      'sibling',
      'child',
      'group',
    ]);
  });
});
