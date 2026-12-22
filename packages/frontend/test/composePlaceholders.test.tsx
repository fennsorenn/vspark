/**
 * Placeholders for unconfigured or broken layers are an editor affordance:
 * the editor shows them, an output (viewer mode) renders nothing in their place.
 */
import { describe, it, expect } from 'vitest';
import { renderWithProviders } from './helpers/render';
import { ComposeLayerStack } from '../src/components/editor/ComposeLayerStack';
import type { ComposeLayerRecord } from '../src/api/client';

const base = (
  id: string,
  kind: ComposeLayerRecord['kind'],
  config: Record<string, unknown> = {},
  extra: Partial<ComposeLayerRecord> = {}
): ComposeLayerRecord => ({
  id,
  projectId: 'p1',
  rootComposeSceneId: 'cs1',
  cameraNodeId: null,
  parentId: null,
  name: id,
  kind,
  assetId: null,
  config,
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  rotation: 0,
  anchorH: 'left',
  anchorV: 'top',
  orderKey: 'a',
  visible: true,
  ...extra,
});

// Each case: a layer and the placeholder text the editor shows for it.
const cases: [string, ComposeLayerRecord, string][] = [
  ['no camera', base('cam', 'camera_view'), 'No camera'],
  ['no scene chosen', base('inc', 'scene_include'), 'no scene'],
  [
    'recursive include',
    base('inc2', 'scene_include', { includeSceneId: 'cs1' }),
    'recursive include',
  ],
  ['no audio', base('aud', 'audio'), 'no audio'],
  ['empty template', base('feed', 'feed', { template: '' }), 'empty template'],
  [
    'template syntax error',
    base('feed2', 'feed', { template: '<div ${' }),
    'template syntax error',
  ],
];

describe('compose placeholders', () => {
  it.each(cases)('%s: shown in the editor', (_name, layer, text) => {
    const { container } = renderWithProviders(
      <ComposeLayerStack
        layers={[layer]}
        assets={[]}
        mode="editor"
        includeChain={['cs1']}
      />
    );
    expect(container.textContent).toContain(text);
  });

  it.each(cases)('%s: nothing on an output', (_name, layer, text) => {
    const { container } = renderWithProviders(
      <ComposeLayerStack
        layers={[layer]}
        assets={[]}
        mode="viewer"
        includeChain={['cs1']}
      />
    );
    expect(container.textContent).not.toContain(text);
  });
});
