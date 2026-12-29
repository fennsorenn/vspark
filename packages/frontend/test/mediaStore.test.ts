/**
 * mediaStore: media capture state (UX B3b) — the Media window reports which
 * captures run so the top bar can show them, and "Stop all" is a request the
 * window listens for — and the editor audio preview flag.
 */
import { beforeEach, describe, expect, it, test } from 'vitest';
import { useMediaStore } from '../src/store/mediaStore';

beforeEach(() => {
  useMediaStore.setState({
    mediaCapture: { mic: false, camera: false },
    mediaStopNonce: 0,
    mediaModalOpen: false,
    editorAudioPreviewEnabled: false,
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

describe('setEditorAudioPreviewEnabled', () => {
  test('sets the audio preview flag', () => {
    expect(useMediaStore.getState().editorAudioPreviewEnabled).toBe(false);
    useMediaStore.getState().setEditorAudioPreviewEnabled(true);
    expect(useMediaStore.getState().editorAudioPreviewEnabled).toBe(true);
  });
});
