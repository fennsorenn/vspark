/**
 * The Blend, Fit and text Weight dropdowns name their options in the UI
 * language instead of showing raw CSS values (U95).
 */
import { describe, it, expect, vi } from 'vitest';
import { DialogProvider } from '../src/components/DialogProvider';
import { renderWithProviders, i18n } from './helpers/render';
import type { ComposeLayerRecord } from '../src/api/client';

vi.mock('../src/hooks/useTrackClipRecorder', () => ({
  useTrackClipRecorder: () => ({
    canRecord: false,
    recordKeyframe: vi.fn(),
    recordKeyframes: vi.fn(),
  }),
}));

import { ComposeLayerProperties } from '../src/components/editor/ComposeLayerProperties';

const layer = (kind: string, config: Record<string, unknown> = {}) =>
  ({
    id: 'l1',
    projectId: 'p1',
    rootComposeSceneId: 'cs1',
    cameraNodeId: null,
    parentId: 'cs1',
    name: 'Layer',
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
    sceneOrder: 0,
    cameraOrder: 0,
    visible: true,
    createdAt: '',
    updatedAt: '',
  }) as unknown as ComposeLayerRecord;

const optionTexts = (sel: Element | null) =>
  [...(sel?.querySelectorAll('option') ?? [])].map((o) => o.textContent);

describe('compose layer dropdown options', () => {
  it('shows translated blend and fit names, not CSS values', async () => {
    await i18n.changeLanguage('de');
    try {
      const { container } = renderWithProviders(
        <DialogProvider>
          <ComposeLayerProperties layer={layer('image')} />
        </DialogProvider>
      );
      const blend = optionTexts(container.querySelector('.vs-layer-blend'));
      expect(blend).toContain('Hartes Licht');
      expect(blend).not.toContain('hard-light');
      const fit = [...container.querySelectorAll('select')].find((s) =>
        s.querySelector('option[value="cover"]')
      );
      expect(optionTexts(fit ?? null)).toEqual([
        'Ausfüllen (beschneiden)',
        'Einpassen',
        'Strecken',
      ]);
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('translates the text weight options', async () => {
    await i18n.changeLanguage('de');
    try {
      const { container } = renderWithProviders(
        <DialogProvider>
          <ComposeLayerProperties layer={layer('text', { text: 'Hi' })} />
        </DialogProvider>
      );
      expect(optionTexts(container.querySelector('.vs-text-weight'))).toEqual([
        'Normal',
        'Fett',
      ]);
    } finally {
      await i18n.changeLanguage('en');
    }
  });
});
