/**
 * File pickers grouped by theme (theme assets): the project's own files
 * first, then a heading per theme in theme order; suggestion lists keep the
 * order and name the theme in the label.
 */
import { describe, it, expect } from 'vitest';
import type { Theme } from '@vspark/shared/looks';
import type { AssetFile } from '../src/api/client';
import {
  AssetOptions,
  AssetSuggestions,
} from '../src/components/editor/AssetOptions';
import { renderWithProviders } from './helpers/render';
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

  it('suggestions: same order, theme files labelled with their theme', () => {
    seedEditor({ projectId: 'p', themes: [theme('a', 'a0', { y: true })] });
    const { container } = renderWithProviders(
      <datalist>
        <AssetSuggestions assets={files} />
      </datalist>
    );
    const opts = [...container.querySelectorAll('option')].map((o) => [
      o.getAttribute('value'),
      o.getAttribute('label'),
    ]);
    expect(opts).toEqual([
      ['/u/x.svg', 'x.svg'],
      ['/u/w.svg', 'w.svg'],
      ['/u/y.svg', 'y.svg (A)'],
    ]);
  });
});
