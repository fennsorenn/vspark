/**
 * "Back to app" on the help page (U22): in the popped-out help window it
 * returns to the app window that opened it and closes itself; opened on its
 * own it navigates to the start page.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { fireEvent, i18n, render } from './helpers/render';
import { DocsPage } from '../src/pages/DocsPage';

beforeAll(() => {
  // jsdom has no layout: the doc viewer scrolls to its anchor.
  Element.prototype.scrollTo ??= () => {};
});

function renderDocs() {
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={['/docs/overview']}>
        <Routes>
          <Route path="/docs/:topic" element={<DocsPage />} />
          <Route path="/" element={<div>start page</div>} />
        </Routes>
      </MemoryRouter>
    </I18nextProvider>
  );
}

afterEach(() => {
  Object.defineProperty(window, 'opener', { value: null, configurable: true });
  vi.restoreAllMocks();
});

describe('help page Back to app', () => {
  it('in a popup: focuses the opener and closes itself', () => {
    const opener = { closed: false, focus: vi.fn() };
    Object.defineProperty(window, 'opener', {
      value: opener,
      configurable: true,
    });
    const close = vi.spyOn(window, 'close').mockImplementation(() => {});
    const { container } = renderDocs();
    fireEvent.click(container.querySelector('.vs-docs-back')!);
    expect(opener.focus).toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
  });

  it('on its own: goes to the start page', () => {
    const close = vi.spyOn(window, 'close').mockImplementation(() => {});
    const { container } = renderDocs();
    fireEvent.click(container.querySelector('.vs-docs-back')!);
    expect(close).not.toHaveBeenCalled();
    expect(container.textContent).toContain('start page');
  });
});
