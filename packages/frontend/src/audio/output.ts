/**
 * The project audio output, page side (@vspark/shared/audioOutput).
 *
 * A viewer or audio page says what it is with a presence document and plays
 * only what the project's audio route gives it: media audio, project sounds,
 * and — in an output window — the chosen output device. The editor never publishes presence; it plays only as a local
 * monitor with audio preview on.
 *
 * The presence document lives under the page's own home, so the page decides
 * it; its server holds a cache of that home, which goes when the link to the
 * page drops — so the presence is gone with the page.
 */
import { RUNTIME } from '@vspark/shared/models';
import { putDoc } from '../mesh/docs';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useMesh, useMeshSelector } from '@fennsorenn/mesh-react';
import { useCollection } from '../mesh/useCollection';
import {
  audioRouteId,
  viewerPresenceId,
  type AudioDevice,
  type AudioRouteDoc,
  type PresencePage,
  type PresenceSource,
  type ViewerPresenceDoc,
} from '@vspark/shared/audioOutput';
import { useMediaStore, type OutputAudio } from '../store/mediaStore';

/** What this page runs in. */
export function presenceSource(): PresenceSource {
  if (new URLSearchParams(window.location.search).get('output') === 'window')
    return 'window';
  const inObs =
    typeof (window as unknown as { obsstudio?: unknown }).obsstudio !==
      'undefined' || /\bOBS\b/.test(navigator.userAgent);
  return inObs ? 'obs' : 'browser';
}

/** OBS browser source: whether OBS shows it in its program. OBS dispatches
 *  this event at every page permission level; null until it first fires. */
function useObsActive(source: PresenceSource): boolean | null {
  const [active, setActive] = useState<boolean | null>(null);
  useEffect(() => {
    if (source !== 'obs') return;
    const on = (e: Event) =>
      setActive(!!(e as CustomEvent<{ active?: boolean }>).detail?.active);
    window.addEventListener('obsSourceActiveChanged', on);
    return () => window.removeEventListener('obsSourceActiveChanged', on);
  }, [source]);
  return active;
}

/** Output window: the output devices this page can play to. */
function useOutputDevices(source: PresenceSource): AudioDevice[] {
  const [devices, setDevices] = useState<AudioDevice[]>([]);
  useEffect(() => {
    const md = navigator.mediaDevices;
    if (source !== 'window' || !md?.enumerateDevices) return;
    let live = true;
    const read = () =>
      md
        .enumerateDevices()
        .then((all) => {
          if (!live) return;
          setDevices(
            all
              .filter(
                (d) =>
                  d.kind === 'audiooutput' &&
                  d.label !== '' &&
                  d.deviceId !== 'default' &&
                  d.deviceId !== 'communications'
              )
              .map((d) => ({ id: d.deviceId, label: d.label }))
          );
        })
        .catch(() => {});
    read();
    md.addEventListener?.('devicechange', read);
    return () => {
      live = false;
      md.removeEventListener?.('devicechange', read);
    };
  }, [source]);
  return devices;
}

/** What a page may play under `route` (exported for tests). Without a route
 *  (a server that doesn't route) the page plays everything, as before. */
export function outputFor(
  route: AudioRouteDoc | undefined,
  myId: string,
  source: PresenceSource,
  devices: readonly AudioDevice[]
): OutputAudio {
  if (!route) return { media: true, cues: true, sinkId: null };
  const sinkId =
    source === 'window' && route.device
      ? (devices.find((d) => d.label === route.device)?.id ?? null)
      : null;
  return {
    media: route.media.includes(myId),
    cues: route.cues === myId,
    sinkId,
  };
}

/**
 * Publish this page's presence and follow the project's audio route. Mounted
 * by the viewer page and the audio page.
 */
export function useAudioOutput(
  projectId: string | undefined,
  page: PresencePage,
  sceneId: string | null
): void {
  const peer = useMesh();
  const source = useMemo(presenceSource, []);
  const obsActive = useObsActive(source);
  const devices = useOutputDevices(source);
  const presence = useCollection<ViewerPresenceDoc>('viewer_presence');
  // The id is `vp:<peer id>`, which places the presence under this page's
  // own home in the mesh tree (viewerPresenceHome in @vspark/shared).
  const myId = viewerPresenceId(peer.id);

  useEffect(() => {
    if (!projectId) return;
    const doc: ViewerPresenceDoc = {
      id: myId,
      projectId,
      page,
      sceneId,
      source,
      obsActive,
      ...(source === 'window' ? { devices } : {}),
    };
    // It sits at this tab's own home.
    putDoc(presence, doc, undefined, { channel: RUNTIME });
  }, [presence, myId, projectId, page, sceneId, source, obsActive, devices]);
  useEffect(
    () => () => {
      if (presence.get(myId)) presence.remove(myId, { channel: RUNTIME });
    },
    [presence, myId]
  );

  const routes = useCollection<AudioRouteDoc>('audio_route');
  const routeId = audioRouteId(projectId ?? '');
  const route = useMeshSelector(routes, routeId, (c) => c.get(routeId));
  const setOutputAudio = useMediaStore((s) => s.setOutputAudio);
  useEffect(() => {
    setOutputAudio(outputFor(route, myId, source, devices));
  }, [route, myId, source, devices, setOutputAudio]);
}

/** Is media audio audible here: on a viewer when the route gives it media, in
 *  the editor when audio preview is on. */
export function useMediaAudible(viewer: boolean): boolean {
  return useMediaStore((s) =>
    viewer ? s.outputAudio.media : s.editorAudioPreviewEnabled
  );
}

/** The output device chosen for this page (output windows only). */
export function useSinkId(): string | null {
  return useMediaStore((s) => s.outputAudio.sinkId);
}

type Sinkable = { setSinkId?: (id: string) => Promise<void> };

/** Play `target` (a media element or AudioContext) to `sinkId`; '' = the
 *  system default. No-op where the browser can't choose (no setSinkId). */
export function applySink(target: unknown, sinkId: string | null): void {
  const t = target as Sinkable | null;
  if (!t?.setSinkId) return;
  t.setSinkId(sinkId ?? '').catch(() => {
    /* device gone or not allowed: stays on the current one */
  });
}

/** Keep the element in `ref` playing to this page's output device. */
export function useElementSink(
  ref: RefObject<HTMLMediaElement | null>,
  src: unknown
): void {
  const sinkId = useSinkId();
  const applied = useRef(false);
  useEffect(() => {
    // Nothing chosen and nothing to undo: leave the element alone.
    if (sinkId === null && !applied.current) return;
    applySink(ref.current, sinkId);
    applied.current = sinkId !== null;
  }, [ref, sinkId, src]);
}
