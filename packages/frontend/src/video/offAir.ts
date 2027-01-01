/**
 * Off-air frame cap for an output page (Settings → Video,
 * @vspark/shared/videoOutput): while the server's `video_route` lists this
 * page as off air, the page's shared frame loop renders at the route's rate
 * (0 = not at all). The page stays loaded, so OBS switches to it at once.
 *
 * Only once the page has loaded, though: finishing a load takes frames (first
 * render, GPU upload, fade-in), so a page capped at 0 right after it opened
 * stayed empty until it went on air, and OBS showed nothing for ~2 s
 * (2026-12-14). While anything loads, and for {@link WARM_MS} after, the page
 * renders at full rate.
 */
import { useEffect, useRef, useState } from 'react';
import { useProgress } from '@react-three/drei';
import { useMesh, useMeshDoc } from '@fennsorenn/mesh-react';
import { useCollection } from '../mesh/useCollection';
import { viewerPresenceId } from '@vspark/shared/audioOutput';
import { videoRouteId, type VideoRouteDoc } from '@vspark/shared/videoOutput';
import { setFrameCap } from '../components/frameBudget';

/** The frame cap the route gives the page `myId`: null = none. */
export function offAirCap(
  route: VideoRouteDoc | undefined,
  myId: string
): number | null {
  return route?.offAir.includes(myId) ? route.fps : null;
}

/** Full-rate time after a load ends, ms: first renders and the 400 ms
 *  fade-in (useSceneFadeIn) finish before a cap applies. */
export const WARM_MS = 1000;
/** When nothing has started loading by then, the page counts as loaded, ms
 *  (an empty scene). A load that starts later still lifts the cap again. */
export const NOTHING_LOADING_MS = 1500;

/**
 * Has the page finished loading? False while THREE's loading manager (every
 * GLTF/VRM/FBX/texture loader here) has work in flight and for
 * {@link WARM_MS} after; false again whenever a new load starts.
 */
export function useLoadSettled(): boolean {
  const { active } = useProgress();
  const [settled, setSettled] = useState(false);
  const started = useRef(false);
  useEffect(() => {
    if (active) {
      started.current = true;
      setSettled(false);
      return;
    }
    const id = setTimeout(
      () => setSettled(true),
      started.current ? WARM_MS : NOTHING_LOADING_MS
    );
    return () => clearTimeout(id);
  }, [active]);
  return settled;
}

/** Apply the project's off-air cap to this page while it is mounted, once it
 *  has loaded ({@link useLoadSettled}). */
export function useOffAirFrameCap(projectId: string | undefined): void {
  const peer = useMesh();
  const route = useMeshDoc(
    useCollection<VideoRouteDoc>('video_route'),
    projectId ? videoRouteId(projectId) : ''
  );
  const settled = useLoadSettled();
  const cap = settled ? offAirCap(route, viewerPresenceId(peer.id)) : null;
  useEffect(() => {
    setFrameCap(cap);
  }, [cap]);
  useEffect(() => () => setFrameCap(null), []);
}
