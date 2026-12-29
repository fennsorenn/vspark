/** The shared floating window (UX B2): title-bar buttons, Escape through
 *  the escape stack (focus-scoped for long-lived windows, plan D64),
 *  remembered places kept on screen (D65), and the compose view's keys
 *  staying out of a focused window. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { renderHook } from '@testing-library/react';

vi.mock('../src/mesh/layerWrites', () => ({
  commitLayerPatch: () => {},
  previewLayerFields: () => {},
}));
vi.mock('../src/mesh/peer', async (orig) => ({
  ...(await orig<object>()),
  meshBatch: (fn: () => unknown) => fn(),
}));
vi.mock('../src/mesh/compose', () => ({ composeLayersNow: () => [] }));

import { renderWithProviders } from './helpers/render';
import { FloatingWindow } from '../src/components/FloatingWindow';
import {
  inEscapeScope,
  overlayOpen,
  useEscapeKey,
} from '../src/hooks/useEscapeKey';
import {
  clampPlace,
  resetWindowPlacesForTests,
  setWindowPlace,
  windowPlace,
} from '../src/lib/windowPlaces';
import { useComposeKeys } from '../src/components/editor/composeKeys';
import { useSelectionStore } from '../src/store/selectionStore';

const escape = (target: EventTarget = document.body) =>
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    );
  });

const place = () => ({ x: 40, y: 50 });

// jsdom has no PointerEvent: without it fireEvent.pointerDown drops the
// coordinates and the button.
if (!('PointerEvent' in window))
  (window as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent =
    MouseEvent;

let sizeSpy: ReturnType<typeof vi.spyOn>[] = [];
beforeEach(() => {
  localStorage.clear();
  resetWindowPlacesForTests();
  window.innerWidth = 1000;
  window.innerHeight = 700;
  sizeSpy = [
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(300),
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(200),
  ];
});
afterEach(() => {
  cleanup();
  sizeSpy.forEach((s) => s.mockRestore());
});

describe('clampPlace', () => {
  it('keeps a window that fits wholly on screen', () => {
    expect(clampPlace({ x: 900, y: 650 }, 300, 200, 1000, 700)).toEqual({
      x: 700,
      y: 500,
    });
    expect(clampPlace({ x: -50, y: -10 }, 300, 200, 1000, 700)).toEqual({
      x: 0,
      y: 0,
    });
  });
  it('pins a window larger than the screen to its top-left corner', () => {
    expect(clampPlace({ x: 100, y: 100 }, 1200, 900, 1000, 700)).toEqual({
      x: 0,
      y: 0,
    });
  });
  it('shrinks a remembered size to the screen, not below the minimum', () => {
    expect(
      clampPlace({ x: 0, y: 0, w: 1500, h: 900 }, 0, 0, 1000, 700, 380, 280)
    ).toEqual({ x: 0, y: 0, w: 1000, h: 700 });
    expect(
      clampPlace({ x: 0, y: 0, w: 900, h: 500 }, 0, 0, 300, 200, 380, 280)
    ).toEqual({ x: 0, y: 0, w: 380, h: 280 });
  });
});

describe('FloatingWindow title bar', () => {
  it('shows only the buttons it is given, in the fixed order', () => {
    const onClose = vi.fn();
    const onCollapse = vi.fn();
    const onPopOut = vi.fn();
    renderWithProviders(
      <FloatingWindow
        id="t"
        title="Test window"
        defaultPlace={place}
        onClose={onClose}
        collapsed={false}
        onToggleCollapse={onCollapse}
        onPopOut={onPopOut}
        help={{ topic: 'overview', tip: 'About this window' }}
        closeClassName="vs-test-close"
      >
        body
      </FloatingWindow>
    );
    const bar = screen.getByRole('dialog', { name: 'Test window' })
      .firstElementChild as HTMLElement;
    const labels = [...bar.querySelectorAll('button')].map((b) =>
      b.getAttribute('aria-label')
    );
    expect(labels).toEqual([
      'Collapse',
      'Open in a separate window',
      'About this window',
      'Close (Esc)',
    ]);
    const close = screen.getByRole('button', { name: 'Close (Esc)' });
    expect(close.className).toContain('vs-window-close');
    expect(close.className).toContain('vs-test-close');
    expect(close.textContent).toBe('✕');
    fireEvent.click(close);
    fireEvent.click(screen.getByRole('button', { name: 'Collapse' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Open in a separate window' })
    );
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onCollapse).toHaveBeenCalledTimes(1);
    expect(onPopOut).toHaveBeenCalledTimes(1);
  });

  it('has no buttons beyond the ones asked for', () => {
    renderWithProviders(
      <FloatingWindow id="t" title="Bare" defaultPlace={place} movable={false}>
        body
      </FloatingWindow>
    );
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('labels the collapse button Expand while collapsed', () => {
    renderWithProviders(
      <FloatingWindow
        id="t"
        title="W"
        defaultPlace={place}
        collapsed
        onToggleCollapse={() => {}}
      >
        body
      </FloatingWindow>
    );
    const b = screen.getByRole('button', { name: 'Expand' });
    expect(b.textContent).toBe('+');
    expect(b.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('FloatingWindow place', () => {
  it('opens at its default place, then where it was dragged to', () => {
    const view = renderWithProviders(
      <FloatingWindow id="drag" title="W" defaultPlace={place}>
        body
      </FloatingWindow>
    );
    const win = screen.getByRole('dialog');
    expect(win.style.left).toBe('40px');
    expect(win.style.top).toBe('50px');
    const bar = win.firstElementChild as HTMLElement;
    fireEvent.pointerDown(bar, { clientX: 50, clientY: 60, button: 0 });
    act(() => {
      window.dispatchEvent(
        new MouseEvent('pointermove', { clientX: 150, clientY: 160 })
      );
      window.dispatchEvent(new MouseEvent('pointerup'));
    });
    expect(win.style.left).toBe('140px');
    expect(win.style.top).toBe('150px');
    expect(windowPlace('drag')).toEqual({ x: 140, y: 150 });

    view.unmount();
    renderWithProviders(
      <FloatingWindow id="drag" title="W" defaultPlace={place}>
        body
      </FloatingWindow>
    );
    expect(screen.getByRole('dialog').style.left).toBe('140px');
  });

  it('keeps a drag on screen', () => {
    renderWithProviders(
      <FloatingWindow id="drag" title="W" defaultPlace={place}>
        body
      </FloatingWindow>
    );
    const win = screen.getByRole('dialog');
    fireEvent.pointerDown(win.firstElementChild!, {
      clientX: 50,
      clientY: 60,
      button: 0,
    });
    act(() => {
      window.dispatchEvent(
        new MouseEvent('pointermove', { clientX: 5000, clientY: -500 })
      );
      window.dispatchEvent(new MouseEvent('pointerup'));
    });
    expect(win.style.left).toBe('700px');
    expect(win.style.top).toBe('0px');
  });

  it('pulls a remembered place back onto a smaller screen without forgetting it', () => {
    setWindowPlace('big', { x: 1500, y: 900 });
    renderWithProviders(
      <FloatingWindow id="big" title="W" defaultPlace={place}>
        body
      </FloatingWindow>
    );
    const win = screen.getByRole('dialog');
    expect(win.style.left).toBe('700px');
    expect(win.style.top).toBe('500px');
    expect(windowPlace('big')).toEqual({ x: 1500, y: 900 });
  });

  it('moves back on screen when the browser window shrinks', () => {
    setWindowPlace('r', { x: 650, y: 100 });
    renderWithProviders(
      <FloatingWindow id="r" title="W" defaultPlace={place}>
        body
      </FloatingWindow>
    );
    const win = screen.getByRole('dialog');
    expect(win.style.left).toBe('650px');
    act(() => {
      window.innerWidth = 800;
      window.dispatchEvent(new Event('resize'));
    });
    expect(win.style.left).toBe('500px');
  });

  it('remembers the size of a resizable window', () => {
    renderWithProviders(
      <FloatingWindow
        id="rs"
        title="W"
        defaultPlace={place}
        resizable={{
          minW: 200,
          minH: 100,
          defaultSize: () => ({ w: 400, h: 300 }),
        }}
        resizeClassName="vs-test-resize"
      >
        body
      </FloatingWindow>
    );
    const win = screen.getByRole('dialog');
    expect(win.style.width).toBe('400px');
    const grip = win.querySelector('.vs-window-resize')!;
    expect(grip.className).toContain('vs-test-resize');
    fireEvent.pointerDown(grip, { clientX: 0, clientY: 0 });
    act(() => {
      window.dispatchEvent(
        new MouseEvent('pointermove', { clientX: 50, clientY: -500 })
      );
      window.dispatchEvent(new MouseEvent('pointerup'));
    });
    expect(win.style.width).toBe('450px');
    expect(win.style.height).toBe('100px');
    expect(windowPlace('rs')).toEqual({ x: 40, y: 50, w: 450, h: 100 });
  });

  it('a fixed window ignores drags and stored places', () => {
    setWindowPlace('fixed', { x: 300, y: 300 });
    renderWithProviders(
      <FloatingWindow id="fixed" title="W" defaultPlace={place} movable={false}>
        body
      </FloatingWindow>
    );
    const win = screen.getByRole('dialog');
    expect(win.style.left).toBe('40px');
    fireEvent.pointerDown(win.firstElementChild!, { clientX: 0, clientY: 0 });
    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 100 }));
      window.dispatchEvent(new MouseEvent('pointerup'));
    });
    expect(win.style.left).toBe('40px');
  });
});

describe('FloatingWindow Escape', () => {
  it('a focus-scoped window closes on Escape only with focus inside it', () => {
    const onClose = vi.fn();
    renderWithProviders(
      <FloatingWindow
        id="e"
        title="W"
        defaultPlace={place}
        onClose={onClose}
        focusOnOpen={false}
      >
        <input aria-label="field" />
      </FloatingWindow>
    );
    expect(overlayOpen()).toBe(false);
    escape(document.body);
    expect(onClose).not.toHaveBeenCalled();
    const field = screen.getByRole('textbox', { name: 'field' });
    expect(inEscapeScope(field)).toBe(true);
    expect(inEscapeScope(document.body)).toBe(false);
    field.focus();
    escape(field);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('takes focus when it opens, so Escape reaches it at once', () => {
    const onClose = vi.fn();
    renderWithProviders(
      <FloatingWindow id="e" title="W" defaultPlace={place} onClose={onClose}>
        body
      </FloatingWindow>
    );
    const win = screen.getByRole('dialog');
    expect(document.activeElement).toBe(win);
    escape(win);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('leaves focus in a text field when it is shown', () => {
    const onClose = vi.fn();
    const ui = (hidden: boolean) => (
      <>
        <textarea aria-label="chat" />
        <FloatingWindow
          id="e"
          title="W"
          defaultPlace={place}
          onClose={onClose}
          hidden={hidden}
        >
          body
        </FloatingWindow>
      </>
    );
    const { rerender } = renderWithProviders(ui(true));
    const chat = screen.getByRole('textbox', { name: 'chat' });
    chat.focus();
    rerender(ui(false));
    expect(document.activeElement).toBe(chat);
    escape(chat);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('leaves focus in another floating window when it is shown', () => {
    const ui = (hidden: boolean) => (
      <>
        <FloatingWindow id="a" title="A" defaultPlace={place} onClose={vi.fn()}>
          <button>in a</button>
        </FloatingWindow>
        <FloatingWindow
          id="b"
          title="B"
          defaultPlace={place}
          onClose={vi.fn()}
          hidden={hidden}
        >
          body
        </FloatingWindow>
      </>
    );
    const { rerender } = renderWithProviders(ui(true));
    const btn = screen.getByRole('button', { name: 'in a' });
    btn.focus();
    rerender(ui(false));
    expect(document.activeElement).toBe(btn);
  });

  it('a modal opened above it takes Escape first', () => {
    const onClose = vi.fn();
    const onModal = vi.fn();
    renderWithProviders(
      <FloatingWindow id="e" title="W" defaultPlace={place} onClose={onClose}>
        body
      </FloatingWindow>
    );
    const modal = renderHook(() => useEscapeKey(onModal));
    const win = screen.getByRole('dialog');
    escape(win);
    expect(onModal).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    modal.unmount();
    escape(win);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a global window closes on Escape wherever focus is, and counts as an overlay', () => {
    const onClose = vi.fn();
    renderWithProviders(
      <FloatingWindow
        id="g"
        title="W"
        defaultPlace={place}
        onClose={onClose}
        escape="global"
      >
        body
      </FloatingWindow>
    );
    expect(overlayOpen()).toBe(true);
    escape(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a hidden window leaves the stack', () => {
    const onClose = vi.fn();
    renderWithProviders(
      <FloatingWindow
        id="h"
        title="W"
        defaultPlace={place}
        onClose={onClose}
        escape="global"
        hidden
      >
        body
      </FloatingWindow>
    );
    expect(screen.getByRole('dialog', { hidden: true }).style.display).toBe(
      'none'
    );
    expect(overlayOpen()).toBe(false);
    escape(document.body);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('compose keys and floating windows', () => {
  function Compose() {
    useComposeKeys(() => undefined);
    return null;
  }
  beforeEach(() => {
    useSelectionStore.setState({ selectedComposeLayerId: 'L1' });
  });

  it('Escape with focus in a window closes the window and keeps the layer selection', () => {
    const onClose = vi.fn();
    renderWithProviders(
      <>
        <Compose />
        <FloatingWindow id="c" title="W" defaultPlace={place} onClose={onClose}>
          body
        </FloatingWindow>
      </>
    );
    const win = screen.getByRole('dialog');
    escape(win);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(useSelectionStore.getState().selectedComposeLayerId).toBe('L1');
  });

  it('Escape elsewhere still clears the layer selection while a window is open', () => {
    const onClose = vi.fn();
    renderWithProviders(
      <>
        <Compose />
        <FloatingWindow
          id="c"
          title="W"
          defaultPlace={place}
          onClose={onClose}
          focusOnOpen={false}
        >
          body
        </FloatingWindow>
      </>
    );
    escape(document.body);
    expect(onClose).not.toHaveBeenCalled();
    expect(useSelectionStore.getState().selectedComposeLayerId).toBeNull();
  });
});
