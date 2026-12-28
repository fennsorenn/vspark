/**
 * Colour values as formulas in the look editor (user decision 2026-12-21):
 * the result as a swatch, errors explained, ƒ switches modes, and the adjust
 * helper writes a CSS formula over the values in scope. The helper is a
 * floating window with before/after swatches that cancels when its row goes
 * away (LOOKS-10, plan decision 3).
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
    // ƒ on "line" opens the helper (a window on the page, not in the row).
    fireEvent.click(container.querySelectorAll('.vs-look-var-fx')[2]!);
    const panel = document.querySelector('.vs-color-adjust')!;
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

  const formulaRows = () => [
    c('accent', '#336699'),
    c('surface', '#ffffff'),
    c('line', '#1f5080', { formula: 'var(--accent)' }),
  ];
  const win = () =>
    document.querySelector<HTMLElement>('.vs-color-formula-window');

  it('the window shows before and after, and the formula it writes', () => {
    const p = props();
    const { container } = renderWithProviders(
      <LookVarsEditor resolved={formulaRows()} level="theme" {...p} />
    );
    fireEvent.click(container.querySelector('.vs-look-var-adjust')!);
    const w = win()!;
    expect(w).toBeTruthy();
    expect(w.textContent).toContain('Colour formula — line');
    expect(
      (w.querySelector('.vs-color-adjust-before') as HTMLElement).title
    ).toBe('#1f5080');
    expect(
      (w.querySelector('.vs-color-adjust-after') as HTMLElement).title
    ).toBe('#336699');
    fireEvent.change(w.querySelector('.vs-color-adjust-lightness')!, {
      target: { value: '20' },
    });
    const text = w.querySelector<HTMLInputElement>('.vs-color-adjust-formula')!;
    expect(text.value).toBe('oklch(from var(--accent) calc(l + 0.2) c h)');
    const after = (w.querySelector('.vs-color-adjust-after') as HTMLElement)
      .title;
    expect(after).toMatch(/^#[0-9a-f]{6}$/);
    expect(after).not.toBe('#336699');
    expect(w.querySelector('.vs-color-adjust-hex')!.textContent).toBe(after);
    // Typing a formula previews it and says what is wrong.
    fireEvent.change(text, { target: { value: 'var(--nope)' } });
    expect(p.onPreview).toHaveBeenLastCalledWith('line', 'var(--nope)');
    expect(w.querySelector('.vs-color-adjust-error')!.textContent).toContain(
      'nope'
    );
    fireEvent.change(text, {
      target: {
        value: 'color-mix(in oklch, var(--accent) 50%, var(--surface))',
      },
    });
    expect(w.querySelector('.vs-color-adjust-error')).toBeNull();
    // The sliders follow the typed formula.
    expect(
      w.querySelector<HTMLSelectElement>('.vs-color-adjust-mix')!.value
    ).toBe('var(--surface)');
    fireEvent.click(w.querySelector('.vs-color-adjust-apply')!);
    expect(p.onSet).toHaveBeenCalledWith(
      'line',
      'color-mix(in oklch, var(--accent) 50%, var(--surface))'
    );
    expect(win()).toBeNull();
  });

  it('✕ and Escape cancel: the value is restored and nothing is written', () => {
    const p = props();
    const { container } = renderWithProviders(
      <LookVarsEditor resolved={formulaRows()} level="theme" {...p} />
    );
    const adjust = container.querySelector('.vs-look-var-adjust')!;
    fireEvent.click(adjust);
    fireEvent.change(win()!.querySelector('.vs-color-adjust-hue')!, {
      target: { value: '30' },
    });
    fireEvent.click(win()!.querySelector('.vs-color-formula-close')!);
    expect(win()).toBeNull();
    expect(p.onPreview).toHaveBeenLastCalledWith('line', 'var(--accent)');
    fireEvent.click(adjust);
    fireEvent.change(win()!.querySelector('.vs-color-adjust-hue')!, {
      target: { value: '60' },
    });
    fireEvent.keyDown(win()!.querySelector('.vs-color-adjust-hue')!, {
      key: 'Escape',
    });
    expect(win()).toBeNull();
    expect(p.onPreview).toHaveBeenLastCalledWith('line', 'var(--accent)');
    expect(p.onSet).not.toHaveBeenCalled();
  });

  it('cancels when its row goes away', () => {
    const p = props();
    const { container, rerender } = renderWithProviders(
      <LookVarsEditor resolved={formulaRows()} level="theme" {...p} />
    );
    fireEvent.click(container.querySelector('.vs-look-var-adjust')!);
    fireEvent.change(win()!.querySelector('.vs-color-adjust-opacity')!, {
      target: { value: '50' },
    });
    expect(p.onPreview).toHaveBeenLastCalledWith(
      'line',
      'oklch(from var(--accent) l c h / 50%)'
    );
    rerender(
      <LookVarsEditor
        resolved={formulaRows().slice(0, 2)}
        level="theme"
        {...p}
      />
    );
    expect(win()).toBeNull();
    expect(p.onPreview).toHaveBeenLastCalledWith('line', 'var(--accent)');
    expect(p.onSet).not.toHaveBeenCalled();
  });

  it('restores the value it was opened on when the field is handed another target', () => {
    const a = props();
    const b = props();
    const { container, rerender } = renderWithProviders(
      <LookVarsEditor resolved={formulaRows()} level="theme" {...a} />
    );
    fireEvent.click(container.querySelector('.vs-look-var-adjust')!);
    fireEvent.change(win()!.querySelector('.vs-color-adjust-opacity')!, {
      target: { value: '50' },
    });
    // Same field instance, now bound to another layer's callbacks.
    rerender(
      <LookVarsEditor
        resolved={formulaRows().map((r) =>
          r.key === 'line' ? { ...r, formula: 'var(--surface)' } : r
        )}
        level="theme"
        {...b}
      />
    );
    fireEvent.click(win()!.querySelector('.vs-color-adjust-cancel')!);
    expect(win()).toBeNull();
    expect(a.onPreview).toHaveBeenLastCalledWith('line', 'var(--accent)');
    expect(b.onPreview).not.toHaveBeenCalled();
    expect(b.onSet).not.toHaveBeenCalled();
  });

  it('closes and restores the first layer when another layer is selected', () => {
    // The inspector keys the layer panel by layer id, so switching layers
    // remounts the fields.
    const a = props();
    const b = props();
    const { container, rerender } = renderWithProviders(
      <LookVarsEditor key="A" resolved={formulaRows()} level="theme" {...a} />
    );
    fireEvent.click(container.querySelector('.vs-look-var-adjust')!);
    fireEvent.change(win()!.querySelector('.vs-color-adjust-opacity')!, {
      target: { value: '50' },
    });
    rerender(
      <LookVarsEditor key="B" resolved={formulaRows()} level="theme" {...b} />
    );
    expect(win()).toBeNull();
    expect(a.onPreview).toHaveBeenLastCalledWith('line', 'var(--accent)');
    expect(b.onPreview).not.toHaveBeenCalled();
  });

  it('only one formula window is open at a time', () => {
    const p = props();
    const resolved = [
      c('accent', '#336699', { formula: 'var(--surface)' }),
      c('surface', '#ffffff'),
      c('line', '#1f5080', { formula: 'var(--accent)' }),
    ];
    const { container } = renderWithProviders(
      <LookVarsEditor resolved={resolved} level="theme" {...p} />
    );
    const [a, b] = container.querySelectorAll('.vs-look-var-adjust');
    fireEvent.click(a!);
    fireEvent.change(win()!.querySelector('.vs-color-adjust-hue')!, {
      target: { value: '30' },
    });
    fireEvent.click(b!);
    const open = document.querySelectorAll('.vs-color-formula-window');
    expect(open).toHaveLength(1);
    expect(open[0]!.textContent).toContain('Colour formula — line');
    // The first one was cancelled.
    expect(p.onPreview).toHaveBeenCalledWith('accent', 'var(--surface)');
  });
});
