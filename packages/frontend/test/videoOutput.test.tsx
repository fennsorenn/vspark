/**
 * Settings → Video: the off-air switch and rate are the project's
 * `video_settings` document (not undoable), and a page listed off air in the
 * server's `video_route` caps its frame loop at the route's rate.
 */
import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { MeshProvider } from '@vspark/mesh-react';
import type { ReactNode } from 'react';
import { renderWithProviders, userEvent, act } from './helpers/render';
import { testPeer } from './helpers/mesh';
import { useEditorStore } from '../src/store/editorStore';
import {
  videoRouteId,
  videoSettingsId,
  type VideoRouteDoc,
  type VideoSettingsDoc,
} from '@vspark/shared/videoOutput';

const setFrameCap = vi.fn();
vi.mock('../src/components/frameBudget', async (orig) => ({
  ...(await orig<object>()),
  setFrameCap: (fps: number | null) => setFrameCap(fps),
}));
const { VideoPanel } = await import('../src/components/editor/VideoPanel');
const { offAirCap, useOffAirFrameCap } = await import('../src/video/offAir');

const P = 'proj-video';

describe('VideoPanel', () => {
  it('switches the off-air setting on, off the undo stack', async () => {
    useEditorStore.setState({ projectId: P });
    renderWithProviders(<VideoPanel />);
    const box = document.querySelector<HTMLInputElement>('.vs-video-off-air')!;
    expect(box.checked).toBe(false);
    await userEvent.click(box);
    const doc = testPeer()
      .collection<VideoSettingsDoc>('video_settings')
      .get(videoSettingsId(P));
    expect(doc).toMatchObject({ offAirThrottle: true, offAirFps: 2 });
    expect(testPeer().undo()).toBe(false);
    expect(document.querySelector('.vs-video-off-air-status')).toBeTruthy();
  });
});

describe('off-air frame cap', () => {
  const route = (offAir: string[], fps = 2): VideoRouteDoc => ({
    id: videoRouteId(P),
    projectId: P,
    offAir,
    fps,
  });

  it('applies only to the pages the route lists', () => {
    expect(offAirCap(route(['vp:me'], 0), 'vp:me')).toBe(0);
    expect(offAirCap(route(['vp:other']), 'vp:me')).toBeNull();
    expect(offAirCap(undefined, 'vp:me')).toBeNull();
  });

  it('follows the route and lifts the cap on unmount', () => {
    setFrameCap.mockClear();
    const peer = testPeer();
    const routes = peer.collection<VideoRouteDoc>('video_route');
    const wrapper = ({ children }: { children: ReactNode }) => (
      <MeshProvider peer={peer}>{children}</MeshProvider>
    );
    const { unmount } = renderHook(() => useOffAirFrameCap(P), { wrapper });
    expect(setFrameCap).toHaveBeenLastCalledWith(null);
    act(() => {
      routes.create(route([`vp:${peer.id}`], 3));
    });
    expect(setFrameCap).toHaveBeenLastCalledWith(3);
    unmount();
    expect(setFrameCap).toHaveBeenLastCalledWith(null);
  });
});
