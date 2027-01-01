/**
 * Settings → Video: the off-air switch and rate are the project's
 * `video_settings` document (not undoable), and a page listed off air in the
 * server's `video_route` caps its frame loop at the route's rate.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import { renderHook } from '@testing-library/react';
import { MeshProvider } from '@fennsorenn/mesh-react';
import type { ReactNode } from 'react';
import { renderWithProviders, userEvent, act } from './helpers/render';
import { testPeer, hold } from './helpers/mesh';
import { useProjectStore } from '../src/store/projectStore';
import {
  videoRouteId,
  videoSettingsId,
  type VideoRouteDoc,
  type VideoSettingsDoc,
} from '@vspark/shared/videoOutput';
import { typedCollection } from '@vspark/shared/models';
import { putDoc } from './helpers/mesh';

// The page's asset-loading state (drei's useProgress, fed by THREE's loading
// manager), driven by hand here.
const progress = create(() => ({ active: false }));
vi.mock('@react-three/drei', () => ({ useProgress: () => progress() }));

const setFrameCap = vi.fn();
vi.mock('../src/components/frameBudget', async (orig) => ({
  ...(await orig<object>()),
  setFrameCap: (fps: number | null) => setFrameCap(fps),
}));
const { VideoPanel } = await import('../src/components/editor/VideoPanel');
const { offAirCap, useOffAirFrameCap, NOTHING_LOADING_MS, WARM_MS } =
  await import('../src/video/offAir');

const P = 'proj-video';

describe('VideoPanel', () => {
  it('switches the off-air setting on, off the undo stack', async () => {
    hold('project', P);
    useProjectStore.setState({ projectId: P });
    renderWithProviders(<VideoPanel />);
    const box = document.querySelector<HTMLInputElement>('.vs-video-off-air')!;
    expect(box.checked).toBe(false);
    await userEvent.click(box);
    const doc = typedCollection<VideoSettingsDoc>(
      testPeer(),
      'video_settings'
    ).get(videoSettingsId(P));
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

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Mount the hook on a fresh peer, listed off air at 3 fps. */
  function mountOffAir() {
    setFrameCap.mockClear();
    const peer = testPeer();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <MeshProvider peer={peer}>{children}</MeshProvider>
    );
    const hook = renderHook(() => useOffAirFrameCap(P), { wrapper });
    act(() => {
      putDoc(
        typedCollection<VideoRouteDoc>(peer, 'video_route'),
        route([`vp:${peer.id}`], 3)
      );
    });
    return hook;
  }
  const advance = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  const loading = (active: boolean) =>
    act(() => {
      progress.setState({ active });
    });

  it('follows the route once the page has loaded, and lifts the cap on unmount', () => {
    vi.useFakeTimers();
    progress.setState({ active: false });
    const { unmount } = mountOffAir();
    expect(setFrameCap).toHaveBeenLastCalledWith(null);
    advance(NOTHING_LOADING_MS);
    expect(setFrameCap).toHaveBeenLastCalledWith(3);
    unmount();
    expect(setFrameCap).toHaveBeenLastCalledWith(null);
  });

  it('renders at full rate while loading and for a moment after', () => {
    vi.useFakeTimers();
    progress.setState({ active: false });
    const { unmount } = mountOffAir();
    loading(true);
    advance(10_000); // however long the load takes: no cap
    expect(setFrameCap).not.toHaveBeenCalledWith(3);
    loading(false);
    advance(WARM_MS - 1);
    expect(setFrameCap).not.toHaveBeenCalledWith(3);
    advance(1);
    expect(setFrameCap).toHaveBeenLastCalledWith(3);
    // A later load (an avatar added while off air) lifts the cap again.
    loading(true);
    expect(setFrameCap).toHaveBeenLastCalledWith(null);
    loading(false);
    advance(WARM_MS);
    expect(setFrameCap).toHaveBeenLastCalledWith(3);
    unmount();
  });
});
