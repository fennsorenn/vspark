/**
 * uiActions: the assistant's UI actions. Highlighting the Media button while
 * it is hidden opens the Media window instead (UX B3b).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useMediaStore } from '../src/store/mediaStore';
import { dispatchUiAction } from '../src/store/uiActions';

// jsdom has no CSS.escape; the handles used here need no escaping.
globalThis.CSS ??= { escape: (s: string) => s } as typeof CSS;

beforeEach(() => {
  useMediaStore.setState({ mediaModalOpen: false });
});

describe('highlight_control on the Media button', () => {
  it('opens the Media window while the button is not on screen', () => {
    dispatchUiAction({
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
    dispatchUiAction({
      type: 'highlight_control',
      handle: 'vs-topbar-media',
    });
    expect(useMediaStore.getState().mediaModalOpen).toBe(false);
    btn.remove();
  });

  it('leaves other missing handles alone', () => {
    dispatchUiAction({
      type: 'highlight_control',
      handle: 'vs-topbar-media-newtab',
    });
    expect(useMediaStore.getState().mediaModalOpen).toBe(false);
  });
});
