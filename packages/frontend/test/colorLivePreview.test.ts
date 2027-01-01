/**
 * A colour being dragged previews on the mesh's lossy channel (the composed
 * document shows it to every page, nothing is stored or put on the undo
 * stack); releasing commits once, which clears the preview.
 */
import { describe, expect, it } from 'vitest';
import { previewLayerPath, commitLayerPath } from '../src/mesh/layerWrites';
import { previewSettingWrites } from '../src/mesh/composites';
import { seedEditor, testPeer } from './helpers/mesh';
import { typedCollection } from '@vspark/shared/models';

const layer = {
  id: 'L1',
  kind: 'text',
  name: 'Text',
  parentId: null,
  rootComposeSceneId: 'S1',
  config: { color: '#ffffff', text: 'hi' },
};

describe('colour live preview', () => {
  it('a preview shows in the document without changing what is stored', () => {
    seedEditor({ composeLayers: [layer] });
    const col = typedCollection<Record<string, unknown>>(
      testPeer(),
      'compose_layer'
    );
    previewLayerPath('L1', 'config.color', '#ff000080');
    expect((col.get('L1')?.config as { color: string }).color).toBe(
      '#ff000080'
    );
    expect((col.replica.raw('L1')?.config as { color: string }).color).toBe(
      '#ffffff'
    );
    // Siblings of the previewed field stay.
    expect((col.get('L1')?.config as { text: string }).text).toBe('hi');

    commitLayerPath('L1', 'config', { ...layer.config, color: '#00ff00' });
    expect((col.get('L1')?.config as { color: string }).color).toBe('#00ff00');
    expect((col.replica.raw('L1')?.config as { color: string }).color).toBe(
      '#00ff00'
    );
  });

  it('a composite setting previews the writes it would commit', () => {
    seedEditor({ composeLayers: [{ ...layer, id: 'L2' }] });
    const col = typedCollection<Record<string, unknown>>(
      testPeer(),
      'compose_layer'
    );
    previewSettingWrites([
      {
        rtype: 'compose_layer',
        id: 'L2',
        path: 'config.color',
        value: '#123456',
      },
    ]);
    expect((col.get('L2')?.config as { color: string }).color).toBe('#123456');
    expect((col.replica.raw('L2')?.config as { color: string }).color).toBe(
      '#ffffff'
    );
  });
});
