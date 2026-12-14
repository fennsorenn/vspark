import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  renderWithProviders,
  screen,
  fireEvent,
  waitFor,
  act,
} from './helpers/render';
import {
  ColorPicker,
  formatColor,
  parseColor,
} from '../src/components/ColorPicker';

const hexField = () =>
  document.querySelector('.vs-color-picker-hex') as HTMLInputElement;
const eyedropper = () => document.querySelector('.vs-color-picker-eyedropper');
const alphaSlider = () =>
  document.querySelector('.react-colorful__alpha') as HTMLElement | null;

afterEach(() => {
  delete (window as unknown as { EyeDropper?: unknown }).EyeDropper;
});

describe('parseColor / formatColor', () => {
  it('reads hex, rgb() and transparent as #rrggbbaa', () => {
    expect(parseColor('#f80')).toBe('#ff8800ff');
    expect(parseColor('FF8800')).toBe('#ff8800ff');
    expect(parseColor('#ff880080')).toBe('#ff880080');
    expect(parseColor('rgba(255, 0, 0, 0.5)')).toBe('#ff000080');
    expect(parseColor('rgb(0 255 0 / 50%)')).toBe('#00ff0080');
    expect(parseColor('transparent')).toBe('#00000000');
    expect(parseColor('')).toBeNull();
    expect(parseColor(undefined)).toBeNull();
    expect(parseColor('not a colour')).toBeNull();
  });

  it('writes #rrggbb when opaque or without alpha', () => {
    expect(formatColor('#ff8800ff', true)).toBe('#ff8800');
    expect(formatColor('#ff880080', true)).toBe('#ff880080');
    expect(formatColor('#ff880080', false)).toBe('#ff8800');
  });
});

describe('ColorPicker', () => {
  it('shows a swatch for an empty value', () => {
    renderWithProviders(
      <ColorPicker value="" onChange={() => {}} className="vs-test-color" />
    );
    const swatch = document.querySelector('.vs-test-color') as HTMLElement;
    expect(swatch).toBeTruthy();
    expect(swatch.classList.contains('vs-color-picker')).toBe(true);
    expect(swatch.dataset.color).toBe('');
  });

  it('shows a swatch for an #rrggbbaa value', () => {
    renderWithProviders(
      <ColorPicker
        value="#11223380"
        onChange={() => {}}
        alpha
        className="vs-test-color"
      />
    );
    const swatch = document.querySelector('.vs-test-color') as HTMLElement;
    expect(swatch.dataset.color).toBe('#11223380');
  });

  it('commits a typed hex code on Enter', () => {
    const onChange = vi.fn();
    renderWithProviders(
      <ColorPicker
        value="#000000"
        onChange={onChange}
        alpha
        className="vs-test-color"
      />
    );
    fireEvent.click(document.querySelector('.vs-test-color')!);
    const field = hexField();
    expect(field.value).toBe('#000000');
    fireEvent.change(field, { target: { value: '#ff000080' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('#ff000080');
  });

  it('drops transparency when alpha is off', () => {
    const onChange = vi.fn();
    renderWithProviders(
      <ColorPicker
        value="#000000"
        onChange={onChange}
        className="vs-test-color"
      />
    );
    fireEvent.click(document.querySelector('.vs-test-color')!);
    expect(alphaSlider()).toBeNull();
    expect(screen.getByText('This colour has no transparency.')).toBeTruthy();
    const field = hexField();
    fireEvent.change(field, { target: { value: '#ff000080' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('#ff0000');
  });

  it('shows the alpha slider when alpha is on', () => {
    renderWithProviders(
      <ColorPicker
        value="#000000"
        onChange={() => {}}
        alpha
        className="vs-test-color"
      />
    );
    fireEvent.click(document.querySelector('.vs-test-color')!);
    expect(alphaSlider()).not.toBeNull();
  });

  it('previews while adjusting and commits once on release', () => {
    const onChange = vi.fn();
    const onPreview = vi.fn();
    renderWithProviders(
      <ColorPicker
        value="#ff0000"
        onChange={onChange}
        onPreview={onPreview}
        className="vs-test-color"
      />
    );
    fireEvent.click(document.querySelector('.vs-test-color')!);
    const hue = document.querySelector(
      '.react-colorful__hue .react-colorful__interactive'
    ) as HTMLElement;
    fireEvent.keyDown(hue, { key: 'ArrowRight', keyCode: 39 });
    fireEvent.keyDown(hue, { key: 'ArrowRight', keyCode: 39 });
    expect(onPreview).toHaveBeenCalledTimes(2);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyUp(hue, { key: 'ArrowRight', keyCode: 39 });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toMatch(/^#[0-9a-f]{6}$/);
    expect(onChange.mock.calls[0][0]).not.toBe('#ff0000');
  });

  it('commits a typed hex code when closed by an outside click', () => {
    const onChange = vi.fn();
    renderWithProviders(
      <div>
        <span className="outside">x</span>
        <ColorPicker value="" onChange={onChange} className="vs-test-color" />
      </div>
    );
    fireEvent.click(document.querySelector('.vs-test-color')!);
    fireEvent.change(hexField(), { target: { value: '00f' } });
    fireEvent.pointerDown(document.querySelector('.outside')!);
    expect(hexField()).toBeNull();
    expect(onChange).toHaveBeenCalledWith('#0000ff');
  });

  it('ignores an unreadable hex entry', () => {
    const onChange = vi.fn();
    renderWithProviders(
      <ColorPicker
        value="#123456"
        onChange={onChange}
        className="vs-test-color"
      />
    );
    fireEvent.click(document.querySelector('.vs-test-color')!);
    const field = hexField();
    fireEvent.change(field, { target: { value: 'zzz' } });
    fireEvent.blur(field);
    expect(onChange).not.toHaveBeenCalled();
    expect(field.value).toBe('#123456');
  });

  it('hides the eyedropper without the EyeDropper API', () => {
    renderWithProviders(
      <ColorPicker
        value="#000000"
        onChange={() => {}}
        className="vs-test-color"
      />
    );
    fireEvent.click(document.querySelector('.vs-test-color')!);
    expect(hexField()).toBeTruthy();
    expect(eyedropper()).toBeNull();
  });

  it('picks from the screen with the EyeDropper API, keeping alpha', async () => {
    const open = vi.fn().mockResolvedValue({ sRGBHex: '#00ff00' });
    (window as unknown as { EyeDropper: unknown }).EyeDropper = class {
      open = open;
    };
    const onChange = vi.fn();
    renderWithProviders(
      <ColorPicker
        value="#ff000080"
        onChange={onChange}
        alpha
        className="vs-test-color"
      />
    );
    fireEvent.click(document.querySelector('.vs-test-color')!);
    const btn = eyedropper();
    expect(btn).toBeTruthy();
    await act(async () => {
      fireEvent.click(btn!);
    });
    expect(open).toHaveBeenCalled();
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('#00ff0080'));
  });

  it('closes on Escape and on an outside click', () => {
    renderWithProviders(
      <div>
        <span className="outside">x</span>
        <ColorPicker
          value="#000000"
          onChange={() => {}}
          className="vs-test-color"
        />
      </div>
    );
    const swatch = document.querySelector('.vs-test-color')!;
    fireEvent.click(swatch);
    expect(hexField()).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(hexField()).toBeNull();
    fireEvent.click(swatch);
    expect(hexField()).toBeTruthy();
    fireEvent.pointerDown(document.querySelector('.outside')!);
    expect(hexField()).toBeNull();
  });
});
