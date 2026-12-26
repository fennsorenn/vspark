/**
 * Built-in presets arrive from the server in English; the library shows their
 * name and description in the UI language (U205).
 */
import { describe, it, expect, vi } from 'vitest';
import { renderWithProviders, screen, i18n } from './helpers/render';

vi.mock('../src/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getPresets: () => Promise.resolve([]),
  getBuiltinPresets: () =>
    Promise.resolve([
      {
        id: 'builtin:particles-rain',
        name: 'Rain',
        description: 'Falling rain — fast vertical streaks over a wide area.',
        rootKind: 'scene_node',
      },
      {
        id: 'builtin:unknown-thing',
        name: 'Unknown Thing',
        description: '',
        rootKind: 'scene_node',
      },
    ]),
}));

import { PresetLibrary } from '../src/components/editor/PresetLibrary';
import { DialogProvider } from '../src/components/DialogProvider';

describe('PresetLibrary built-in names', () => {
  it('translates known built-ins and falls back to the server name', async () => {
    await i18n.changeLanguage('de');
    try {
      renderWithProviders(
        <DialogProvider>
          <PresetLibrary />
        </DialogProvider>
      );
      expect(await screen.findByText('Regen')).toBeTruthy();
      expect(screen.getByText(/Fallender Regen/)).toBeTruthy();
      expect(screen.getByText('Unknown Thing')).toBeTruthy();
    } finally {
      await i18n.changeLanguage('en');
    }
  });
});
