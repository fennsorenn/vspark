/**
 * The Media window reports its capture state to the editor store (UX B3b),
 * so the top bar can show a red dot while it is hidden, and stops both
 * captures on the top bar's "Stop all" request.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderWithProviders, screen, userEvent } from './helpers/render';
import { useEditorStore } from '../src/store/editorStore';

const mics: { stop: ReturnType<typeof vi.fn> }[] = [];
const cams: { stop: ReturnType<typeof vi.fn> }[] = [];

vi.mock('../src/media/MicCapture', () => ({
  MicCapture: class {
    static getDevices = async () => [];
    active = true;
    onLevelChange: unknown = null;
    start = vi.fn(async () => {});
    stop = vi.fn(async () => {});
    setTemplates() {}
    getVisemes() {
      return {};
    }
    constructor() {
      mics.push(this);
    }
  },
}));
vi.mock('../src/media/CameraCapture', () => ({
  CAMERA_ENDED: 'camera_ended',
  CameraCapture: class {
    static getDevices = async () => [];
    static drawLandmarksSync() {}
    onError: unknown = null;
    onResult: unknown = null;
    onRawResult: unknown = null;
    video = null;
    start = vi.fn(async () => {});
    stop = vi.fn(async () => {});
    constructor() {
      cams.push(this);
    }
  },
}));
vi.mock('../src/hooks/useLipsyncUplink', () => ({
  useLipsyncUplink: () => {},
}));

const { MediaInputWindow } = await import('../src/components/MediaInputWindow');

// The level bar and preview draw on a canvas jsdom does not implement.
vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

const capture = () => useEditorStore.getState().mediaCapture;

beforeEach(() => {
  mics.length = 0;
  cams.length = 0;
  act(() =>
    useEditorStore.setState({
      mediaCapture: { mic: false, camera: false },
      mediaStopNonce: 0,
    })
  );
});

const startButtons = () => screen.getAllByRole('button', { name: '● Start' });

describe('MediaInputWindow capture state', () => {
  it('reports the microphone and the camera while they run', async () => {
    renderWithProviders(<MediaInputWindow visible />);
    const [mic, cam] = startButtons();
    await userEvent.click(mic!);
    expect(capture()).toEqual({ mic: true, camera: false });
    await userEvent.click(cam!);
    expect(capture()).toEqual({ mic: true, camera: true });
  });

  it('keeps reporting while hidden', async () => {
    const { rerender } = renderWithProviders(<MediaInputWindow visible />);
    await userEvent.click(startButtons()[0]!);
    rerender(<MediaInputWindow visible={false} />);
    expect(capture().mic).toBe(true);
  });

  it('"Stop all" stops both captures', async () => {
    renderWithProviders(<MediaInputWindow visible />);
    const [mic, cam] = startButtons();
    await userEvent.click(mic!);
    await userEvent.click(cam!);
    await act(async () => useEditorStore.getState().stopMediaCapture());
    expect(capture()).toEqual({ mic: false, camera: false });
    expect(mics[0]!.stop).toHaveBeenCalled();
    expect(cams[0]!.stop).toHaveBeenCalled();
    expect(startButtons()).toHaveLength(2);
  });

  it('clears the state when it unmounts', async () => {
    const { unmount } = renderWithProviders(<MediaInputWindow visible />);
    await userEvent.click(startButtons()[0]!);
    unmount();
    expect(capture()).toEqual({ mic: false, camera: false });
  });
});
