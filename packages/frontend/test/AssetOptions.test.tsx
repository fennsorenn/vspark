/**
 * File pickers grouped by theme (theme assets): the project's own files
 * first, then a heading per theme in theme order; file fields show a file's
 * name (theme files name their theme) and commit its URL.
 */
import { describe, it, expect, vi } from 'vitest';
import type { Theme } from '@vspark/shared/looks';
import type { AssetFile } from '../src/api/client';
import {
  AssetOptions,
  AssetUrlInput,
} from '../src/components/editor/AssetOptions';
import { fireEvent, renderWithProviders } from './helpers/render';
import { seedEditor } from './helpers/mesh';

const theme = (
  id: string,
  order: string,
  assets: Record<string, true>
): Theme => ({
  id,
  projectId: 'p',
  name: id.toUpperCase(),
  sourceId: '',
  version: '',
  order,
  own: false,
  vars: {},
  defaults: {},
  assets,
});

const file = (id: string): AssetFile =>
  ({ id, name: `${id}.svg`, url: `/u/${id}.svg` }) as AssetFile;

const files = [file('x'), file('y'), file('w')];

describe('AssetOptions', () => {
  it('lists the project files first, then a group per theme', () => {
    seedEditor({
      projectId: 'p',
      themes: [theme('b', 'a1', { x: true }), theme('a', 'a0', { y: true })],
    });
    const { container } = renderWithProviders(
      <select>
        <AssetOptions assets={files} />
      </select>
    );
    const select = container.querySelector('select')!;
    const top = [...select.children].map((el) =>
      el.tagName === 'OPTGROUP'
        ? [el.getAttribute('label'), [...el.children].map((o) => o.textContent)]
        : el.textContent
    );
    expect(top).toEqual([
      'w.svg',
      ['Theme: A', ['y.svg']],
      ['Theme: B', ['x.svg']],
    ]);
  });

  it('a file field shows the file name, the path as tooltip', () => {
    seedEditor({ projectId: 'p', themes: [theme('a', 'a0', { y: true })] });
    const { container } = renderWithProviders(
      <AssetUrlInput
        listId="l"
        assets={files}
        value="/u/x.svg"
        onCommit={() => {}}
      />
    );
    const input = container.querySelector('input')!;
    expect(input.value).toBe('x.svg');
    expect(input.title).toBe('/u/x.svg');
    // Suggestions keep the picker order; a theme's file names its theme.
    const opts = [...container.querySelectorAll('option')].map((o) =>
      o.getAttribute('value')
    );
    expect(opts).toEqual(['x.svg', 'w.svg', 'y.svg (A)']);
  });

  it('a picked name commits its URL; other text commits as typed', () => {
    seedEditor({ projectId: 'p', themes: [theme('a', 'a0', { y: true })] });
    const onCommit = vi.fn();
    const { container } = renderWithProviders(
      <AssetUrlInput listId="l" assets={files} value="" onCommit={onCommit} />
    );
    const input = container.querySelector('input')!;
    fireEvent.change(input, { target: { value: 'y.svg (A)' } });
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenLastCalledWith('/u/y.svg');
    fireEvent.change(input, { target: { value: 'https://e.com/a.png' } });
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenLastCalledWith('https://e.com/a.png');
  });

  it('an unknown URL is shown as is', () => {
    seedEditor({ projectId: 'p', themes: [] });
    const { container } = renderWithProviders(
      <AssetUrlInput
        listId="l"
        assets={files}
        value="https://e.com/a.png"
        onCommit={() => {}}
      />
    );
    expect(container.querySelector('input')!.value).toBe('https://e.com/a.png');
  });
});
