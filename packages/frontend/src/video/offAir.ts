/**
 * Off-air frame cap for an output page (Settings → Video,
 * @vspark/shared/videoOutput): while the server's `video_route` lists this
 * page as off air, the page's shared frame loop renders at the route's rate
 * (0 = not at all). The page stays loaded, so OBS switches to it at once.
 */
import { useEffect } from 'react';
import { useCollection, useMesh, useMeshDoc } from '@vspark/mesh-react';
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

/** Apply the project's off-air cap to this page while it is mounted. */
export function useOffAirFrameCap(projectId: string | undefined): void {
  const peer = useMesh();
  const route = useMeshDoc(
    useCollection<VideoRouteDoc>('video_route'),
    projectId ? videoRouteId(projectId) : ''
  );
  const cap = offAirCap(route, viewerPresenceId(peer.id));
  useEffect(() => {
    setFrameCap(cap);
  }, [cap]);
  useEffect(() => () => setFrameCap(null), []);
}
