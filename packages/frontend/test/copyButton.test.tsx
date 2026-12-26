/**
 * CopyButton (U63, U176): copying says so — ✓ on success, ✕ when the
 * browser refuses — and goes back to idle after a moment.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderWithProviders, screen } from './helpers/render';
import { CopyButton } from '../src/components/CopyButton';

function mockClipboard(writeText: (s: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
}

afterEach(() => vi.useRealTimers());

describe('CopyButton', () => {
  it('copies the text and shows Copied for a moment', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn(() => Promise.resolve());
    mockClipboard(writeText);
    renderWithProviders(
      <CopyButton className="vs-x" text="http://a/b" title="Copy URL" />
    );
    const button = screen.getByRole('button', { name: 'Copy URL' });
    expect(button.textContent).toBe('⎘');
    await act(async () => {
      button.click();
    });
    expect(writeText).toHaveBeenCalledWith('http://a/b');
    expect(button.textContent).toBe('✓');
    expect(button.getAttribute('title')).toBe('Copied');
    act(() => vi.advanceTimersByTime(1600));
    expect(button.textContent).toBe('⎘');
  });

  it('says so when copying fails', async () => {
    mockClipboard(() => Promise.reject(new Error('denied')));
    renderWithProviders(<CopyButton className="vs-x" text="t" label="Copy" />);
    const button = screen.getByRole('button', { name: 'Copy' });
    await act(async () => {
      button.click();
    });
    expect(button.textContent).toBe('✕');
    expect(button.getAttribute('title')).toBe("Couldn't copy");
  });
});
