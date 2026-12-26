/**
 * Per-page tab titles (U19): most specific part first, then "vspark".
 */
import { describe, expect, it } from 'vitest';
import { renderHook } from './helpers/render';
import { I18nextProvider } from 'react-i18next';
import type { ReactNode } from 'react';
import { i18n } from './helpers/render';
import { documentTitle, useDocumentTitle } from '../src/hooks/useDocumentTitle';

describe('document titles', () => {
  it('joins the parts, skipping missing ones, and ends with the app name', () => {
    expect(documentTitle('vspark')).toBe('vspark');
    expect(documentTitle('vspark', 'My Show', 'Editor')).toBe(
      'My Show — Editor — vspark'
    );
    expect(documentTitle('vspark', undefined, 'Viewer', ' ', null)).toBe(
      'Viewer — vspark'
    );
  });

  it('sets the tab title and follows changes', () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
    );
    const { rerender } = renderHook(
      ({ name }: { name?: string }) => useDocumentTitle(name, 'Editor'),
      { wrapper, initialProps: { name: undefined as string | undefined } }
    );
    expect(document.title).toBe('Editor — vspark');
    rerender({ name: 'Renamed' });
    expect(document.title).toBe('Renamed — Editor — vspark');
  });
});
