/**
 * Pasting several copied behaviors / camera effects onto a node (multi-select
 * step 9): all are created in one undo step; a camera's effects it already
 * has (and duplicates among the copies) are skipped.
 */
import { describe, expect, it } from 'vitest';
import {
  pasteBehaviors,
  pasteEffects,
} from '../src/hooks/useComponentSelection';
import { clipboardOf } from '../src/clipboard';
import { testPeer } from './helpers/mesh';
import { typedCollection } from '@vspark/shared/models';
import { putDoc } from './helpers/mesh';
import { parentIdOf } from '../src/mesh/tree';

const kindsOn = (rtype: string, nodeId: string) =>
  typedCollection<{ id: string; kind: string }>(testPeer(), rtype)
    .all()
    .filter((x) => parentIdOf(x) === nodeId)
    .map((x) => x.kind)
    .sort();

describe('pasting several behaviors or effects', () => {
  it('behaviors: all pasted, one undo removes them', async () => {
    putDoc(testPeer().collection('scene_node'), { id: 'n1', name: 'Avatar' });
    const body = (kind: string) => ({ kind, enabled: true, config: {} });
    await pasteBehaviors(
      'n1',
      clipboardOf([
        { kind: 'node-component', component: body('breathing') },
        { kind: 'node-component', component: body('blink') },
      ])
    );
    expect(kindsOn('behavior', 'n1')).toEqual(['blink', 'breathing']);
    testPeer().undo();
    expect(kindsOn('behavior', 'n1')).toEqual([]);
  });

  it('effects: kinds the camera has (or repeated copies) are skipped', async () => {
    putDoc(testPeer().collection('scene_node'), { id: 'cam', name: 'Cam' });
    const fx = (kind: string) => ({
      kind: 'camera-effect' as const,
      effect: { kind, enabled: true, config: {} },
    });
    await pasteEffects(
      'cam',
      clipboardOf([fx('bloom'), fx('vignette'), fx('vignette')]),
      ['bloom']
    );
    expect(kindsOn('camera_effect', 'cam')).toEqual(['vignette']);
  });
});
