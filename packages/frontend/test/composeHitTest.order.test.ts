/**
 * Click picking returns layers front-most first in PAINT order: siblings by
 * (orderKey, id) in byte order, and a group's children inside that group's
 * slot. It used to sort all layers flat with the case-folding `localeCompare`,
 * so a back group's child could be picked over a front sibling of the group,
 * and mixed-case keys ('V' vs 'k') came out swapped.
 */
import { describe, it, expect } from 'vitest';
import { layersAtClientPoint } from '../src/components/editor/composeHitTest';
import type { ComposeLayerRecord } from '../src/api/client';
import { asDoc } from '../../shared/test/helpers/docs';

const L = (
  id: string,
  orderKey: string,
  parentId: string | null = null
): ComposeLayerRecord =>
  asDoc('compose_layer', {
    id,
    orderKey,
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
  it('ranks mixed-case keys in byte order (k is in front of V)', () => {
    const hits = layersAtClientPoint(
      rect,
      [L('back', 'V'), L('front', 'k')],
      50,
      50
    );
    expect(hits).toEqual(['front', 'back']);
  });

  it("keeps a group's children in the group's slot", () => {
    const layers = [
      L('group', 'F'),
      L('child', 'z', 'group'), // highest key, but inside the back group
      L('sibling', 'V'),
    ];
    expect(layersAtClientPoint(rect, layers, 50, 50)).toEqual([
      'sibling',
      'child',
      'group',
    ]);
  });
});
