/**
 * Dropping a drawer asset into a compose scene: onto a layer of the matching
 * kind it replaces that layer's asset (Shift adds a new layer instead); onto a
 * group it becomes a child; elsewhere it is a new layer in the target group.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const writes = vi.hoisted(() => ({
  commitLayerPath: vi.fn(),
  commitLayerCreate: vi.fn(async (_scene: string, spec: object) => ({
    id: 'new',
    ...spec,
  })),
}));
vi.mock('../src/mesh/layerWrites', () => writes);

vi.mock('../src/mesh/compose', async (orig) => ({
  ...(await orig<object>()),
  composeLayersNow: () => [
    {
      id: 'F',
      kind: 'frame',
      config: { look: { id: 'builtin:frame.solid', vars: {} } },
    },
  ],
}));
vi.mock('../src/mesh/looks', async (orig) => ({
  ...(await orig<object>()),
  looksNow: () => [],
}));

import { dropAssetIntoCompose } from '../src/components/editor/createKinds';

const image = { id: 'a1', kind: 'image', name: 'Logo' };

describe('dropAssetIntoCompose', () => {
  beforeEach(() => vi.clearAllMocks());

  it('replaces the asset of a matching layer', async () => {
    await dropAssetIntoCompose(image, 'cs', {
      onto: { id: 'L', kind: 'image', parentId: null },
    });
    expect(writes.commitLayerPath).toHaveBeenCalledWith('L', 'assetId', 'a1');
    expect(writes.commitLayerCreate).not.toHaveBeenCalled();
  });

  it('makes an image the 9-slice image of a frame it is dropped onto', async () => {
    await dropAssetIntoCompose(image, 'cs', {
      onto: { id: 'F', kind: 'frame', parentId: null },
    });
    // The frame (a solid look) switches to the built-in 9-slice look.
    expect(writes.commitLayerPath).toHaveBeenCalledWith('F', 'config', {
      look: { id: 'builtin:frame.image', vars: { image: 'a1' } },
    });
    expect(writes.commitLayerCreate).not.toHaveBeenCalled();
  });

  it('adds a video next to a frame instead', async () => {
    await dropAssetIntoCompose({ id: 'v', kind: 'video', name: 'Clip' }, 'cs', {
      onto: { id: 'F', kind: 'frame', parentId: null },
    });
    expect(writes.commitLayerPath).not.toHaveBeenCalled();
    expect(writes.commitLayerCreate).toHaveBeenCalled();
  });

  it('adds next to a matching layer when Shift is held', async () => {
    await dropAssetIntoCompose(image, 'cs', {
      onto: { id: 'L', kind: 'image', parentId: 'G' },
      add: true,
    });
    expect(writes.commitLayerPath).not.toHaveBeenCalled();
    expect(writes.commitLayerCreate).toHaveBeenCalledWith(
      'cs',
      expect.objectContaining({ kind: 'image', assetId: 'a1', parentId: 'G' })
    );
  });

  it('nests in a group it is dropped onto', async () => {
    await dropAssetIntoCompose(image, 'cs', {
      onto: { id: 'G', kind: 'group', parentId: null },
    });
    expect(writes.commitLayerCreate).toHaveBeenCalledWith(
      'cs',
      expect.objectContaining({ parentId: 'G' })
    );
  });

  it('adds a video layer onto an image layer (kinds differ)', async () => {
    await dropAssetIntoCompose({ id: 'v', kind: 'video', name: 'Clip' }, 'cs', {
      onto: { id: 'L', kind: 'image', parentId: null },
      at: { x: 10.4, y: 20.6 },
    });
    expect(writes.commitLayerCreate).toHaveBeenCalledWith(
      'cs',
      expect.objectContaining({ kind: 'video', x: 10, y: 21, parentId: null })
    );
  });

  it('refuses assets no layer can show', async () => {
    expect(
      await dropAssetIntoCompose({ id: 'm', kind: 'model', name: 'M' }, 'cs')
    ).toBe(false);
    expect(writes.commitLayerCreate).not.toHaveBeenCalled();
  });
});
