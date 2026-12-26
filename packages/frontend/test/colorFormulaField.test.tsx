/**
 * Colour values as formulas in the look editor (user decision 2026-12-21):
 * the result as a swatch, errors explained, ƒ switches modes, and the adjust
 * helper writes a CSS formula over the values in scope.
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import type { ResolvedVar } from '@vspark/shared/looks';
import { LookVarsEditor } from '../src/components/looks/LookVarsEditor';
import { renderWithProviders } from './helpers/render';

const c = (
  key: string,
  value: string | null,
  extra: Partial<ResolvedVar> = {}
): ResolvedVar =>
  ({
    key,
    decl: { type: 'color', label: key },
    value,
    source: 'theme',
    bound: value,
    boundSource: 'theme',
    ...extra,
  }) as ResolvedVar;

const props = () => ({ onSet: vi.fn(), onReset: vi.fn(), onPreview: vi.fn() });

describe('colour formulas in the editor', () => {
  it('shows a formula with its result, and why when it fails', () => {
    const resolved = [
      c('accent', '#336699'),
      c('line', '#1f5080', {
        formula: 'oklch(from var(--accent) calc(l - 0.1) c h)',
      }),
      c('bad', null, {
        formula: 'var(--nope)',
        error: { code: 'unknown-name', detail: 'nope' },
      }),
    ];
    const { container } = renderWithProviders(
      <LookVarsEditor resolved={resolved} level="theme" {...props()} />
    );
    const formulas = container.querySelectorAll<HTMLInputElement>(
      '.vs-look-var-formula'
    );
    expect([...formulas].map((f) => f.value)).toEqual([
      resolved[1]!.formula,
      'var(--nope)',
    ]);
    expect(
      (container.querySelector('.vs-look-var-result') as HTMLElement).title
    ).toBe('#1f5080');
    expect(screen.getByText(/Unknown value: nope/)).toBeTruthy();
  });

  it('a formula over a value with no colour yet waits instead of failing (U201)', () => {
    const resolved = [
      c('frame', null, { source: 'fallback' }),
      c('frame-text', null, {
        source: 'default',
        formula: 'contrast-color(var(--frame))',
      }),
    ];
    const { container } = renderWithProviders(
      <LookVarsEditor resolved={resolved} level="theme" {...props()} />
    );
    expect(container.querySelector('.vs-look-var-error')).toBeNull();
    expect(screen.getByText(/which has no colour yet/)).toBeTruthy();
  });

  it('the adjust helper writes a formula over the values in scope', () => {
    const p = props();
    const resolved = [
      c('accent', '#336699'),
      c('surface', '#ffffff'),
      c('line', '#000000'),
    ];
    const { container } = renderWithProviders(
      <LookVarsEditor resolved={resolved} level="theme" {...p} />
    );
    // ƒ on "line" opens the helper.
    fireEvent.click(container.querySelectorAll('.vs-look-var-fx')[2]!);
    const panel = container.querySelector('.vs-color-adjust')!;
    fireEvent.change(panel.querySelector('.vs-color-adjust-base')!, {
      target: { value: 'var(--accent)' },
    });
    fireEvent.change(panel.querySelector('.vs-color-adjust-lightness')!, {
      target: { value: '-10' },
    });
    fireEvent.change(panel.querySelector('.vs-color-adjust-mix')!, {
      target: { value: 'var(--surface)' },
    });
    expect(p.onPreview).toHaveBeenLastCalledWith(
      'line',
      'color-mix(in oklch, oklch(from var(--accent) calc(l - 0.1) c h) 70%, var(--surface))'
    );
    // Its own value isn't offered.
    const bases = [
      ...panel.querySelectorAll('.vs-color-adjust-base option'),
    ].map((o) => (o as HTMLOptionElement).value);
    expect(bases).not.toContain('var(--line)');
    fireEvent.click(panel.querySelector('.vs-color-adjust-apply')!);
    expect(p.onSet).toHaveBeenCalledWith(
      'line',
      expect.stringMatching(/^color-mix/)
    );
  });

  it('back to a plain colour keeps what it shows', () => {
    const p = props();
    const resolved = [
      c('accent', '#336699'),
      c('line', '#1f5080', {
        formula: 'oklch(from var(--accent) calc(l - 0.1) c h)',
      }),
    ];
    const { container } = renderWithProviders(
      <LookVarsEditor resolved={resolved} level="theme" {...p} />
    );
    fireEvent.click(container.querySelectorAll('.vs-look-var-fx')[1]!);
    expect(p.onSet).toHaveBeenCalledWith('line', '#1f5080');
  });
});
