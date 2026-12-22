/**
 * LookVarsEditor: a group's values stay together, and values not set on the
 * level being edited are drawn paler.
 */
import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import type { ResolvedVar, VarSource } from '@vspark/shared/looks';
import { LookVarsEditor } from '../src/components/looks/LookVarsEditor';
import { renderWithProviders } from './helpers/render';

const v = (key: string, group: string, source: VarSource): ResolvedVar =>
  ({
    key,
    decl: { type: 'text', default: '', label: key, group },
    value: 'x',
    source,
    bound: 'x',
    boundSource: 'default',
  }) as ResolvedVar;

const control = (label: string) =>
  screen.getByTitle(label).parentElement!.lastElementChild as HTMLElement;

describe('LookVarsEditor', () => {
  const resolved = [
    v('A', 'window', 'element'),
    v('B', 'colours', 'theme'),
    v('C', 'window', 'default'),
  ];
  const props = { onSet: vi.fn(), onReset: vi.fn(), onPreview: vi.fn() };

  it("keeps a group's values together", () => {
    renderWithProviders(
      <LookVarsEditor resolved={resolved} level="element" {...props} />
    );
    const labels = screen.getAllByTitle(/^[ABC]$/).map((e) => e.textContent);
    expect(labels).toEqual(['A', 'C', 'B']);
  });

  it('draws values from another level paler', () => {
    renderWithProviders(
      <LookVarsEditor resolved={resolved} level="element" {...props} />
    );
    expect(control('A').style.opacity).toBe('1');
    expect(control('B').style.opacity).toBe('0.5');
    expect(control('C').style.opacity).toBe('0.5');
  });

  it("on the look, its fallback is its own; the theme's is inherited", () => {
    renderWithProviders(
      <LookVarsEditor resolved={resolved} level="look" {...props} />
    );
    expect(control('C').style.opacity).toBe('1');
    expect(control('B').style.opacity).toBe('0.5');
    expect(control('A').style.opacity).toBe('0.5');
  });
});
