/**
 * The assistant on the shared window (UX B2, plan D68): in attach mode the
 * first Escape only ends attach mode, the next one closes the window; the
 * draft survives closing.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  renderWithProviders,
  screen,
} from './helpers/render';
import { useAssistantStore } from '../src/store/assistantStore';
import { AssistantWindow } from '../src/components/editor/AssistantWindow';
import { AttachOverlay } from '../src/components/editor/AttachOverlay';

// jsdom has no Element.scrollTo; the window auto-scrolls to the newest entry.
Element.prototype.scrollTo = function () {};

const escape = (target: EventTarget) =>
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    );
  });

afterEach(() => {
  cleanup();
  useAssistantStore.setState({
    open: false,
    attachMode: false,
    draft: '',
    entries: [],
  });
});

describe('AssistantWindow Escape', () => {
  it('ends attach mode first, then closes', () => {
    useAssistantStore.setState({ open: true, available: true });
    renderWithProviders(
      <>
        <AssistantWindow />
        <AttachOverlay />
      </>
    );
    fireEvent.click(document.querySelector('.vs-assistant-attach')!);
    expect(useAssistantStore.getState().attachMode).toBe(true);
    const input = screen.getByRole('textbox');
    input.focus();
    escape(input);
    expect(useAssistantStore.getState().attachMode).toBe(false);
    expect(useAssistantStore.getState().open).toBe(true);
    escape(input);
    expect(useAssistantStore.getState().open).toBe(false);
  });

  it('keeps the draft when the window closes and reopens', () => {
    useAssistantStore.setState({ open: true, available: true });
    const view = renderWithProviders(<AssistantWindow />);
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'make it spin' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Close (Esc)' }));
    expect(useAssistantStore.getState().open).toBe(false);
    view.rerender(<AssistantWindow />);
    act(() => useAssistantStore.setState({ open: true }));
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe(
      'make it spin'
    );
  });
});
