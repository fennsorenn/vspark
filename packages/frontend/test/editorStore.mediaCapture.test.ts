/**
 * Media capture state in the editor store (UX B3b): the Media window reports
 * which captures run so the top bar can show them, "Stop all" is a request
 * the window listens for, and highlighting the Media button while it is
 * hidden opens the window instead.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useEditorStore } from '../src/store/editorStore';

// jsdom has no CSS.escape; the handles used here need no escaping.
globalThis.CSS ??= { escape: (s: string) => s } as typeof CSS;

beforeEach(() => {
  useEditorStore.setState({
    mediaCapture: { mic: false, camera: false },
    mediaStopNonce: 0,
    mediaModalOpen: false,
  });
});

describe('mediaCapture', () => {
  it('merges partial updates', () => {
    useEditorStore.getState().setMediaCapture({ mic: true });
    expect(useEditorStore.getState().mediaCapture).toEqual({
      mic: true,
      camera: false,
    });
    useEditorStore.getState().setMediaCapture({ camera: true });
    expect(useEditorStore.getState().mediaCapture).toEqual({
      mic: true,
      camera: true,
    });
  });

  it('keeps the same object when nothing changes', () => {
    const before = useEditorStore.getState().mediaCapture;
    useEditorStore.getState().setMediaCapture({ mic: false, camera: false });
    expect(useEditorStore.getState().mediaCapture).toBe(before);
  });

  it('stopMediaCapture bumps the stop request', () => {
    useEditorStore.getState().stopMediaCapture();
    useEditorStore.getState().stopMediaCapture();
    expect(useEditorStore.getState().mediaStopNonce).toBe(2);
  });
});

describe('highlight_control on the Media button', () => {
  it('opens the Media window while the button is not on screen', () => {
    useEditorStore.getState().dispatchUiAction({
      type: 'highlight_control',
      handle: 'topbar-media',
    });
    expect(useEditorStore.getState().mediaModalOpen).toBe(true);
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
    expect(useEditorStore.getState().mediaModalOpen).toBe(false);
    btn.remove();
  });

  it('leaves other missing handles alone', () => {
    useEditorStore.getState().dispatchUiAction({
      type: 'highlight_control',
      handle: 'vs-topbar-media-newtab',
    });
    expect(useEditorStore.getState().mediaModalOpen).toBe(false);
  });
});
