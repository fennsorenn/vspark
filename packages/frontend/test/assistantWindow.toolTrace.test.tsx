/**
 * The assistant trace names what a tool call did in the UI language, keeps
 * the internal tool name only as a tooltip, and says why a call failed (U173).
 */
import { describe, it, expect } from 'vitest';
import { renderWithProviders, screen, i18n } from './helpers/render';
import { useAssistantStore } from '../src/store/assistantStore';
import { AssistantWindow } from '../src/components/editor/AssistantWindow';

// jsdom has no Element.scrollTo; the window auto-scrolls to the newest entry.
Element.prototype.scrollTo = function () {};

describe('AssistantWindow tool trace', () => {
  it('shows translated phrases and the failure reason', async () => {
    useAssistantStore.setState({
      open: true,
      available: true,
      streaming: false,
      entries: [
        {
          id: 't1',
          kind: 'tool',
          toolName: 'create_scene_node',
          ok: true,
        },
        {
          id: 't2',
          kind: 'tool',
          toolName: 'delete_compose_layer',
          ok: false,
          result: 'layer not found\nstack…',
        },
      ],
    });
    await i18n.changeLanguage('de');
    try {
      const { container } = renderWithProviders(<AssistantWindow />);
      expect(screen.getByText('Objekt erstellen')).toBeTruthy();
      expect(screen.getByText('Fehlgeschlagen: layer not found')).toBeTruthy();
      expect(container.textContent).not.toContain('create_scene_node');
      expect(
        container.querySelector('[title="create_scene_node"]')
      ).toBeTruthy();
    } finally {
      await i18n.changeLanguage('en');
      useAssistantStore.setState({ open: false, entries: [] });
    }
  });
});
