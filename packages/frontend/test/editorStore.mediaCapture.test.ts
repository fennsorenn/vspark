/**
 * Media capture state in the editor store (UX B3b): the Media window reports
 * which captures run so the top bar can show them, "Stop all" is a request
 * the window listens for, and highlighting the Media button while it is
 * hidden opens the window instead.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useEditorStore } from '../src/store/editorStore';
import { useMediaStore } from '../src/store/mediaStore';

// jsdom has no CSS.escape; the handles used here need no escaping.
globalThis.CSS ??= { escape: (s: string) => s } as typeof CSS;

beforeEach(() => {
  useMediaStore.setState({
    mediaCapture: { mic: false, camera: false },
    mediaStopNonce: 0,
    mediaModalOpen: false,
  });
});

describe('mediaCapture', () => {
  it('merges partial updates', () => {
    useMediaStore.getState().setMediaCapture({ mic: true });
    expect(useMediaStore.getState().mediaCapture).toEqual({
      mic: true,
      camera: false,
    });
    useMediaStore.getState().setMediaCapture({ camera: true });
    expect(useMediaStore.getState().mediaCapture).toEqual({
      mic: true,
      camera: true,
    });
  });

  it('keeps the same object when nothing changes', () => {
    const before = useMediaStore.getState().mediaCapture;
    useMediaStore.getState().setMediaCapture({ mic: false, camera: false });
    expect(useMediaStore.getState().mediaCapture).toBe(before);
  });

  it('stopMediaCapture bumps the stop request', () => {
    useMediaStore.getState().stopMediaCapture();
    useMediaStore.getState().stopMediaCapture();
    expect(useMediaStore.getState().mediaStopNonce).toBe(2);
  });
});

describe('highlight_control on the Media button', () => {
  it('opens the Media window while the button is not on screen', () => {
    useEditorStore.getState().dispatchUiAction({
      type: 'highlight_control',
      handle: 'topbar-media',
    });
    expect(useMediaStore.getState().mediaModalOpen).toBe(true);
  });

  it('only pulses the button when it is there', () => {
    const btn = document.createElement('button');
    btn.className = 'vs-topbar-media';
    document.body.appendChild(btn);
    btn.scrollIntoView = () => {};
    useEditorStore.getState().dispatchUiAction({
      type: 'highlight_control',
      handle: 'vs-topbar-media',
    });
    expect(useMediaStore.getState().mediaModalOpen).toBe(false);
    btn.remove();
  });

  it('leaves other missing handles alone', () => {
    useEditorStore.getState().dispatchUiAction({
      type: 'highlight_control',
      handle: 'vs-topbar-media-newtab',
    });
    expect(useMediaStore.getState().mediaModalOpen).toBe(false);
  });
});
