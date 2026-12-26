/**
 * New nodes and layers are named in the UI language, from the kinds.json
 * labels (U198).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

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
  composeLayersNow: () => [],
}));
vi.mock('../src/mesh/looks', async (orig) => ({
  ...(await orig<object>()),
  looksNow: () => [],
}));

import i18n from '../src/i18n';
import {
  NODE_KIND_DEFS,
  createLayer,
  nextNodeName,
} from '../src/components/editor/createKinds';

describe('default names follow the UI language', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await i18n.changeLanguage('de');
  });
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('names a new node after its translated kind', () => {
    const point = NODE_KIND_DEFS.find((d) => d.i18nKey === 'light_point')!;
    expect(nextNodeName(point, 'scene-1')).toBe('Punktlicht');
  });

  it('names a new layer after its translated kind', async () => {
    await createLayer('cs', 'text');
    const spec = writes.commitLayerCreate.mock.calls[0][1] as {
      name: string;
    };
    expect(spec.name).toBe('Textebene');
  });
});
